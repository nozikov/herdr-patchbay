import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "patchbay-ask");
const ASK_NAME = /^\d{13}-\d+-[0-9a-f]{8}$/;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let home, asks, answers;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "pb-ask-cli-"));
  asks = join(home, "data", "patchbay", "agent-asks");
  answers = join(home, "data", "patchbay", "agent-answers");
});
afterEach(async () => { await rm(home, { recursive: true, force: true }); });

const run = (args, { input, env = {} } = {}) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd: home, env: { PATH: process.env.PATH, HERDR_APP_HOME: home, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "", stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code, stdout, stderr }));
  child.stdin.end(input ?? "");
});

const askFiles = async () => (await readdir(asks).catch(() => []))
  .filter((file) => file.endsWith(".json") && ASK_NAME.test(file.slice(0, -5)));

async function respond(answerOf) {
  const seen = [], deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    for (const file of await askFiles()) {
      const name = file.slice(0, -5);
      const ask = JSON.parse(await readFile(join(asks, file), "utf8"));
      await unlink(join(asks, file));
      seen.push({ name, ask });
      const target = join(answers, `${name}.json`);
      await writeFile(`${target}.tmp`, JSON.stringify(answerOf(ask)));
      await rename(`${target}.tmp`, target);
    }
    if (seen.length) return seen;
    await sleep(20);
  }
  return seen;
}

const sent = async (args) => {
  const done = run(args);
  const [{ ask }] = await respond(() => ({ ok: true, text: "done" }));
  assert.deepEqual(await done, { code: 0, stdout: "done\n", stderr: "" });
  return ask;
};

test("a question goes with its explanation, ready answers in order and the session", async () => {
  const ask = await sent(["Publish?", "--why", "Ready.", "--option", "Yes", "--option", "-", "--session", "t9"]);
  assert.equal(ask.kind, "question");
  assert.deepEqual(ask.args, { action: "put", text: "Publish?", why: "Ready.", options: ["Yes", "-"], session: "t9" });
});

test("a change names only what changes, and --done takes the question off", async () => {
  assert.deepEqual((await sent(["--change", "q2", "Publish today?"])).args, { action: "change", id: "q2", text: "Publish today?", why: null, options: null, session: null });
  assert.deepEqual((await sent(["--done", "q2"])).args, { action: "done", id: "q2" });
});

test("a call that says nothing clear is refused before Patchbay is asked", async () => {
  for (const args of [[], ["  "], ["a", "b"], ["--done"], ["--done", "q1", "x"], ["Q?", "--force"], ["Q?", "--why", "a", "--why", "b"]]) {
    const r = await run(args);
    assert.equal(r.code, 2, args.join(" "));
    assert.match(r.stderr, /usage: patchbay-ask/);
  }
  assert.deepEqual(await askFiles(), []);
});

test("--direct goes along with the session; without it nothing is said about it", async () => {
  assert.equal((await sent(["Port?", "--session", "t9", "--direct"])).args.direct, true);
  assert.equal("direct" in (await sent(["Port?", "--session", "t9"])).args, false);
});
