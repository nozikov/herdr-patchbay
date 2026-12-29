import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../bin/patchbay-close", import.meta.url).pathname;
let home;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), "pb-close-cli-")); });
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

test("close sends the quoted reference as a close ask and waits two minutes by default, longer than removing a big worktree takes", async () => {
  const child = run(["Child session"]);
  const ask = await respond({ ok: true, text: 'Closed "Child session".' });
  const result = await child;
  assert.deepEqual(result, { code: 0, stdout: 'Closed "Child session".\n', stderr: "" });
  assert.equal(ask.kind, "close");
  assert.equal(ask.terminal, "t1");
  assert.deepEqual(ask.args, { session: "Child session" });
  assert.equal(ask.until - ask.at, 120000);
  assert.deepEqual(await readdir(join(home, "data", "patchbay", "agent-answers")), []);
});

test("a refused close prints the reason and exits with one", async () => {
  const child = run(["t2"]);
  await respond({ ok: false, error: "only its starter can close it" });
  assert.deepEqual(await child, { code: 1, stdout: "", stderr: "patchbay-close: only its starter can close it\n" });
});

test("missing, empty or multiple references ask nothing", async () => {
  for (const args of [[], ["  "], ["one", "two"]]) {
    const result = await run(args);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /usage: patchbay-close <session>/);
    assert.deepEqual(await readdir(join(home, "data")).catch(() => []), []);
  }
});

test("an unanswered close times out and removes the ask", async () => {
  const result = await run(["t2"], { PATCHBAY_ASK_WAIT_MS: "10" });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Patchbay did not answer/);
  assert.deepEqual(await readdir(join(home, "data", "patchbay", "agent-asks")), []);
});
