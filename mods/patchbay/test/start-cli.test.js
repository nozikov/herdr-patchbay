import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, rename, unlink, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "patchbay-start");
const ASK_NAME = /^\d{13}-\d+-[0-9a-f]{8}$/;
const USAGE = `usage: patchbay-start --project <id> --name "<name>" [--task <key>] [--branch <name>] [--folder | --worktree] [--agent <key>] [--priority <level>] [--brief <file>] [--talk]
       patchbay-start --project <id> --name "<name>" --cancel
  Start a session in a project of your world with the brief as its first message (stdin when there is no --brief).
  Any live Patchbay session can do it while Settings → Starting sessions allows it; all sessions started in a world share its limit of working sessions (4 unless changed).
  With no free place it waits in the queue: the answer names its place, Patchbay starts it by itself and sends you a message. Do not start it again.
  --cancel  take your own waiting start out of the queue; one that has begun is not stopped
  --priority  highest, high, medium, low or lowest: who goes first in the queue (without it, that of the Jira task, else medium)
  --talk  a topic to talk over with the owner: it asks the owner itself, the answers go straight to it, and it opens in the project's folder unless --worktree is given (coordinators only)
`;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let home, asks, answers;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "pb-start-cli-"));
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

test("the ask carries the project, name, brief and choices", async () => {
  const briefFile = join(home, "brief.txt");
  await writeFile(briefFile, "Do X.\n");
  const child = run(["--project", "backend", "--name", "Build API", "--task", "ER-1", "--branch", "feat/x",
    "--folder", "--agent", "codex", "--priority", "high", "--brief", briefFile], { env: { HC_TERMINAL_ID: "t3" } });
  const seen = await respond(() => ({ ok: true, text: "started" }));
  const r = await child;
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "started\n");
  assert.equal(r.stderr, "");
  assert.equal(seen.length, 1);
  const { name, ask } = seen[0];
  assert.match(name, ASK_NAME);
  assert.equal(ask.kind, "start");
  assert.equal(ask.terminal, "t3");
  assert.equal(typeof ask.pid, "number");
  assert.equal(ask.cwd, await realpath(home));
  assert.deepEqual(ask.args, { project: "backend", name: "Build API", brief: "Do X.\n", task: "ER-1",
    branch: "feat/x", where: "folder", agent: "codex", priority: "high" });
  assert.deepEqual(await readdir(asks), []);
  assert.deepEqual(await readdir(answers), []);
});

test("the brief is read from stdin when there is no --brief", async () => {
  const child = run(["--project", "backend", "--name", "Build API"], { input: "From stdin\n" });
  const seen = await respond(() => ({ ok: true, text: "started" }));
  const r = await child;
  assert.equal(r.code, 0);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].ask.kind, "start");
  assert.deepEqual(seen[0].ask.args, { project: "backend", name: "Build API", brief: "From stdin\n",
    task: null, branch: null, where: null, agent: null });
});

test("the answer is printed and both files are gone", async () => {
  const briefFile = join(home, "brief.txt");
  await writeFile(briefFile, "Do X.");
  const text = 'Started "Build API" in project backend, folder /w/backend.';
  const child = run(["--project", "backend", "--name", "Build API", "--brief", briefFile]);
  const seen = await respond(() => ({ ok: true, text }));
  const r = await child;
  assert.equal(seen.length, 1);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, `${text}\n`);
  assert.equal(r.stderr, "");
  assert.deepEqual(await readdir(asks), []);
  assert.deepEqual(await readdir(answers), []);
});

test("usage errors ask nothing", async () => {
  const brief = join(home, "brief.txt");
  await writeFile(brief, "Do X.");
  const empty = join(home, "empty.txt");
  await writeFile(empty, "");
  const big = join(home, "big.txt");
  await writeFile(big, "x".repeat(20001));
  const cases = [
    { args: ["--name", "Build API", "--brief", brief], reason: "--project is missing" },
    { args: ["--project", "backend", "--brief", brief], reason: "--name is missing" },
    { args: ["--project", "backend", "--name"], reason: "--name needs a value" },
    { args: ["--project", "backend", "--name", "X", "--folder", "--worktree", "--brief", brief], reason: "--folder and --worktree cannot be used together" },
    { args: ["--project", "backend", "--name", "X", "--brief", empty], reason: "the brief is empty" },
    { args: ["--project", "backend", "--name", "X", "--brief", big], reason: "the brief has 20001 characters; at most 20000" },
    { args: ["--project", "backend", "--name", "X", "--priority", "urgent", "--brief", brief], reason: "--priority is one of highest, high, medium, low, lowest" },
    { args: ["--project", "backend", "--name", "X", "--bogus", "--brief", brief], reason: 'unknown argument "--bogus"' },
    { args: ["--project", "backend", "--name", "X", "--brief", join(home, "gone.txt")], reason: `cannot read the brief file ${join(home, "gone.txt")}` },
    { args: ["--project", "backend", "--name", "X"], opts: { input: "   \n" }, reason: "the brief is empty" },
  ];
  for (const { args, opts = {}, reason } of cases) {
    const r = await run(args, opts);
    assert.equal(r.code, 2);
    assert.equal(r.stderr, `patchbay-start: ${reason}\n${USAGE}`);
    assert.equal(r.stdout, "");
    assert.deepEqual(await readdir(asks).catch(() => []), []);
  }
});
