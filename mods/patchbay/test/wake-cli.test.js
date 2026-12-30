import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../bin/patchbay-wake", import.meta.url).pathname;
let home;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), "pb-wake-cli-")); });
afterEach(async () => { await rm(home, { recursive: true, force: true }); });

function run(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: home,
      env: { PATH: process.env.PATH, HERDR_APP_HOME: home, HC_TERMINAL_ID: "t1", ...env } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (data) => { stdout += data; });
    child.stderr.on("data", (data) => { stderr += data; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end();
  });
}

async function respond(answer) {
  const asks = join(home, "data", "patchbay", "agent-asks");
  const answers = join(home, "data", "patchbay", "agent-answers");
  for (let i = 0; i < 100; i++) {
    const file = (await readdir(asks).catch(() => [])).find((name) => name.endsWith(".json"));
    if (file) {
      const ask = JSON.parse(await readFile(join(asks, file), "utf8"));
      await unlink(join(asks, file));
      await writeFile(join(answers, file), JSON.stringify(answer));
      return ask;
    }
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  return null;
}

test("the reference and the message go as one wake ask that may wait almost two minutes", async () => {
  const child = run(["Child session", "Go on"]);
  const ask = await respond({ ok: true, text: 'Woke "Child session" (t5); the message is delivered.' });
  assert.deepEqual(await child, { code: 0, stdout: 'Woke "Child session" (t5); the message is delivered.\n', stderr: "" });
  assert.deepEqual([ask.kind, ask.args, ask.until - ask.at], ["wake", { session: "Child session", text: "Go on" }, 115000]);
});

test("--brief gives the message from a file; without a message there is no text", async () => {
  await writeFile(join(home, "b.md"), "From the file");
  const child = run(["s1", "--brief", "b.md"]);
  assert.deepEqual((await respond({ ok: true, text: "x" })).args, { session: "s1", text: "From the file" });
  await child;
  const bare = run(["s1"]);
  assert.deepEqual((await respond({ ok: true, text: "x" })).args, { session: "s1" });
  await bare;
});

test("wrong arguments ask nothing", async () => {
  for (const args of [[], [" "], ["a", "b", "c"], ["a", ""], ["--now", "a"], ["a", "b", "--brief", "f"], ["a", "--brief"], ["a", "--brief", "missing.md"], ["a", "x".repeat(20001)]]) {
    const result = await run(args);
    assert.equal(result.code, 2, args.join(" ").slice(0, 40));
    assert.match(result.stderr, /usage: patchbay-wake <name or id>/);
  }
  assert.deepEqual(await readdir(join(home, "data")).catch(() => []), []);
});
