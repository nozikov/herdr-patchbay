import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, rename, unlink, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "patchbay-report");
const ASK_NAME = /^\d{13}-\d+-[0-9a-f]{8}$/;
const USAGE = `usage: patchbay-report --done|--stuck "<text>"
  Tell the session that started you, or the coordinator of your world: --done when the work is finished, --stuck when something blocks you.
  First line: one plain sentence for the owner, in the owner's language, what works now or what is in the way; no hashes, branches or paths.
  Details below it, at most five short lines. Do not wait for an answer.
`;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let home, asks, answers;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "pb-report-cli-"));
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

test("the text goes in the ask from the argument", async () => {
  const child = run(["Done."], { env: { HC_TERMINAL_ID: "t12" } });
  const seen = await respond(() => ({ ok: true, text: "delivered" }));
  const r = await child;
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "delivered\n");
  assert.equal(r.stderr, "");
  assert.equal(seen.length, 1);
  const { name, ask } = seen[0];
  assert.match(name, ASK_NAME);
  assert.equal(ask.kind, "report");
  assert.equal(ask.terminal, "t12");
  assert.equal(typeof ask.pid, "number");
  assert.equal(ask.cwd, await realpath(home));
  assert.deepEqual(ask.args, { text: "Done." });
  assert.deepEqual(await readdir(asks), []);
  assert.deepEqual(await readdir(answers), []);
});

test("the text is read from stdin when there is no argument", async () => {
  const child = run([], { input: "line 1\nline 2\n" });
  const seen = await respond(() => ({ ok: true, text: "delivered" }));
  const r = await child;
  assert.equal(r.code, 0);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].ask.kind, "report");
  assert.deepEqual(seen[0].ask.args, { text: "line 1\nline 2\n" });
});

test("an error answer goes to stderr with exit 1", async () => {
  const error = "No live coordinator in world \"Eastley\"; nothing was delivered.";
  const child = run(["Done."]);
  const seen = await respond(() => ({ ok: false, error }));
  const r = await child;
  assert.equal(seen.length, 1);
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, `patchbay-report: ${error}\n`);
  assert.deepEqual(await readdir(asks), []);
  assert.deepEqual(await readdir(answers), []);
});

test("usage errors ask nothing", async () => {
  const cases = [
    { args: ["a", "b"], reason: "give the text as one quoted argument" },
    { args: [""], reason: "the text is empty" },
    { args: ["x".repeat(2001)], reason: "the text has 2001 characters; at most 2000" },
    { args: ["--done", "--stuck", "a"], reason: "give one of --done and --stuck" },
    { args: ["--finished", "a"], reason: "unknown option --finished" },
    { args: ["--done"], opts: { input: "" }, reason: "the text is empty" },
    { args: [], opts: { input: "   \n" }, reason: "the text is empty" },
  ];
  for (const { args, opts = {}, reason } of cases) {
    const r = await run(args, opts);
    assert.equal(r.code, 2);
    assert.equal(r.stderr, `patchbay-report: ${reason}\n${USAGE}`);
    assert.equal(r.stdout, "");
    assert.deepEqual(await readdir(asks).catch(() => []), []);
  }
});

test("--done and --stuck go in the ask, before the text or after it, also with the text on stdin", async () => {
  const cases = [[["--done", "It works"], "done"], [["No emulator", "--stuck"], "stuck"], [["--done"], "done", "It works\nPR open\n"]];
  for (const [args, state, input] of cases) {
    const child = run(args, { input });
    const seen = await respond(() => ({ ok: true, text: "delivered" }));
    assert.equal((await child).code, 0);
    assert.deepEqual(seen[0].ask.args, { text: input ?? args.find((a) => !a.startsWith("--")), state });
  }
});

test("a text that begins with dashes is still a text", async () => {
  const child = run(["-- done, all green"]);
  const seen = await respond(() => ({ ok: true, text: "delivered" }));
  await child;
  assert.deepEqual(seen[0].ask.args, { text: "-- done, all green" });
});
