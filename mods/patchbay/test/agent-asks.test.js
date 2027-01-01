import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import fsPromises, { mkdtemp, rm, writeFile, readFile, readdir, access, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { emptySnapshot } from "../lib/tasks-store.js";
import { STALE_MS } from "../lib/jump.js";
const { ROWS, SESSIONS_BOARD } = await import("../roles/shared.js");

const { default: Patchbay } = await import("../main.js");
const { ASK_POLL_WATCHED_MS } = await import("../roles/agent-asks.js");
const { asksDir, answersDir, makeAskFolders, askNames, readAsk, takeAsk, writeAnswer, ANSWER_KEEP_MS } = await import("../io/agent-asks.js");
const execFileP = promisify(execFile);
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] },
  { id: "sh", name: "Ashdown", projects: [{ id: "patrons", name: "patrons", folder: "/w/patrons" }] },
] }), "/h");
let dir;
const nameOf = (n = 1, at = Date.now()) => `${at}-123-${n.toString(16).padStart(8, "0")}`;
const made = () => Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now(), ownerAsks: { version: 1, worlds: {} }, queue: emptyQueue() });
const exists = async (path) => { try { await access(path); return true; } catch { return false; } };
const answerOf = async (name) => JSON.parse(await readFile(join(answersDir(), `${name}.json`), "utf8"));
const putAsk = async (name, over = {}) => writeFile(join(asksDir(), `${name}.json`), JSON.stringify({
  kind: "state", terminal: "t3", cwd: "/w/backend", pid: 123, args: { project: null, tasks: false },
  at: Date.now(), until: Date.now() + 5000, ...over,
}));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pb-agent-asks-"));
  resetHost({ appHome: dir, terminals: [{ address: "t3", state: "live" }] });
  H.exec = async (command, args) => {
    try { return { code: 0, ...await execFileP(command, args, { encoding: "utf8" }) }; }
    catch (e) { return { code: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "" }; }
  };
  const sessions = [{ id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", projectId: null,
    address: "t3", state: "working", lastAt: Date.now(), dir: "/h/.herdr/coordinators/fw" },
  { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", state: "working", lastAt: Date.now() }];
  H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ version: 1, records: {} }, sessions, CFG) };
  H.shared[ROWS] = { boot: Date.now(), rows: [] };
});
afterEach(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); });

async function ready() {
  await makeAskFolders();
  H.execs.length = 0;
  return made();
}

function recordingCx() {
  const every = [], spawned = [];
  const cx = { timer: { every(ms, f) { every.push([ms, f]); }, after() {} }, spawn(f) { spawned.push(f); },
    sleep: () => new Promise(() => {}) };
  return { cx, every, spawned };
}

test("an ask is answered once and its file removed", async () => {
  const v = await ready(), name = nameOf();
  await putAsk(name);
  await v.answerAgentAsks();
  const answer = await answerOf(name);
  assert.equal(answer.ok, true);
  assert.ok(answer.text.startsWith('World "Eastley" (id fw). You are its coordinator.'));
  assert.ok(answer.text.includes('- t12 "API"'));
  assert.equal(await exists(join(asksDir(), `${name}.json`)), false);
  assert.equal(H.execs[0][0], "mv");
  assert.ok(H.execs[0][1][0].endsWith(".json.tmp"));
  const calls = H.execs.length;
  await v.answerAgentAsks();
  assert.equal(H.execs.length, calls);
  assert.deepEqual(await answerOf(name), answer);
});

test("an ask past its time is dropped without an answer", async () => {
  const v = await ready();
  for (const [n, until] of [[1, Date.now() - 1], [2, "later"], [3, null]]) await putAsk(nameOf(n), { until });
  await v.answerAgentAsks();
  assert.deepEqual(await readdir(asksDir()), []);
  assert.deepEqual(await readdir(answersDir()), []);
});

test("a broken ask file is dropped and the next one is answered", async () => {
  const v = await ready(), at = Date.now(), first = nameOf(1, at), next = nameOf(2, at);
  await writeFile(join(asksDir(), `${first}.json`), "not json");
  await putAsk(next);
  await v.answerAgentAsks();
  assert.deepEqual(await readdir(asksDir()), []);
  assert.equal((await answerOf(next)).ok, true);
  assert.equal(await exists(join(answersDir(), `${first}.json`)), false);
});

test("a file that is not an ask is left alone", async () => {
  const v = await ready(), name = nameOf();
  const files = ["notes.json", `${name}.json.tmp`, "123-1-00000001.json", "1234567890123-1-ABCDEF01.json"];
  for (const file of files) await writeFile(join(asksDir(), file), "keep");
  await v.answerAgentAsks();
  assert.deepEqual((await readdir(asksDir())).sort(), files.sort());
  assert.deepEqual(await readdir(answersDir()), []);
});

test("answers nobody collected are removed after two minutes", async () => {
  const v = await ready(), at = Date.now();
  const old = `${nameOf(1, at - 121000)}.json`, recent = `${nameOf(2, at - 10000)}.json`;
  for (const file of [old, recent, "notes.json"]) await writeFile(join(answersDir(), file), "{}");
  await v.answerAgentAsks();
  assert.deepEqual((await readdir(answersDir())).sort(), [recent, "notes.json"].sort());
});

test("before the sidebar lists the sessions the answer says so", async () => {
  const v = await ready(), fresh = H.shared[SESSIONS_BOARD];
  for (const board of [undefined, { boot: v.keysStart }, { ...fresh, boot: v.keysStart - STALE_MS - 1 }]) {
    H.shared[SESSIONS_BOARD] = board;
    assert.deepEqual(await v.stateAnswer({}), { ok: false,
      error: "Patchbay has not listed the sessions yet; try again in a few seconds." });
  }
  H.shared[SESSIONS_BOARD] = fresh;
  v.config = null;
  assert.equal((await v.stateAnswer({})).ok, false);
});

test("an unknown kind gets an error answer", async () => {
  const v = await ready(), name = nameOf();
  await putAsk(name, { kind: "unrecognised" });
  await v.answerAgentAsks();
  assert.deepEqual(await answerOf(name), { ok: false, error: 'Unknown ask "unrecognised".' });
});

test("the keys copy answers asks from its start", async () => {
  const v = made(), { cx, every, spawned } = recordingCx();
  await mkdir(asksDir(), { recursive: true });
  await writeFile(join(dir, "data/patchbay/config.json"), JSON.stringify(CFG));
  const pending = nameOf(10);
  await putAsk(pending, { kind: "pending" });
  v.initKeys(cx);
  const waiting = [];
  H.watchFolder = (path) => { waiting.push(path); return new Promise(() => {}); };
  const running = spawned.map((f) => f(cx));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("agent ask watcher did not start")), 3000);
    const check = () => {
      if (waiting.includes(asksDir())) { clearTimeout(timer); resolve(); }
      else setImmediate(check);
    };
    check();
  });
  assert.equal(await exists(asksDir()), true);
  assert.equal(await exists(answersDir()), true);
  assert.deepEqual(await answerOf(pending), { ok: false, error: 'Unknown ask "pending".' });
  await running.at(-2);
  const name = nameOf();
  await putAsk(name);
  const poll = every.find(([ms]) => ms === ASK_POLL_WATCHED_MS);
  assert.ok(poll);
  const work = [];
  poll[1]({ spawn: (f) => work.push(f()) });
  await Promise.all(work);
  assert.equal((await answerOf(name)).ok, true);
  assert.ok(running.length > 0);
});

test("only validated names reach ask and answer paths", async () => {
  await ready();
  for (const name of ["../escape", "1234567890123-1-00000001/../escape", null, "x"]) {
    assert.equal(await readAsk(name), null);
    assert.equal(await takeAsk(name), false);
    assert.equal(await writeAnswer(name, { ok: true, text: "x" }), false);
  }
  assert.deepEqual(H.execs, []);
  const at = Date.now(), names = [nameOf(2, at), nameOf(1, at)];
  for (const name of names) await putAsk(name);
  assert.deepEqual(await askNames(), names.sort());
});

test("a handler failure becomes a one-line error and does not stop the next ask", async () => {
  const v = await ready(), at = Date.now(), first = nameOf(1, at), next = nameOf(2, at);
  const stateAnswer = v.stateAnswer;
  v.stateAnswer = (ask) => {
    if (ask.args?.project === "broken") throw new Error("failed\nwhile reading");
    return stateAnswer.call(v, ask);
  };
  await putAsk(first, { args: { project: "broken" } });
  await putAsk(next);
  await v.answerAgentAsks();
  assert.deepEqual(await answerOf(first), { ok: false, error: "Patchbay could not answer: failed while reading" });
  assert.equal((await answerOf(next)).ok, true);
});

test("overlapping calls wait for one run and request another pass", async () => {
  const v = await ready(), first = nameOf(1), next = nameOf(2);
  await putAsk(first);
  const original = v.stateAnswer;
  let resume, started;
  const entered = new Promise((resolve) => { started = resolve; });
  const paused = new Promise((resolve) => { resume = resolve; });
  v.stateAnswer = async (ask) => { started(); await paused; return original.call(v, ask); };
  const run = v.answerAgentAsks();
  await entered;
  await putAsk(next);
  assert.equal(v.answerAgentAsks(), null);
  assert.equal(v.agentAsksAgain, true);
  resume();
  await run;
  assert.equal((await answerOf(first)).ok, true);
  assert.equal((await answerOf(next)).ok, true);
  assert.deepEqual(await readdir(asksDir()), []);
});

test("while a run is going the timer spawns nothing", async () => {
  const v = await ready();
  const { cx, every } = recordingCx();
  v.initAgentAsks(cx);
  const poll = every.find(([ms]) => ms === ASK_POLL_WATCHED_MS);
  assert.ok(poll);
  const original = v.stateAnswer;
  let release;
  const paused = new Promise((resolve) => { release = resolve; });
  v.stateAnswer = async (ask) => { await paused; return original.call(v, ask); };
  await putAsk(nameOf(1));
  const run = v.answerAgentAsks();
  await new Promise((resolve) => setImmediate(resolve));
  const spawned = [];
  try {
    for (let i = 0; i < 5; i++) poll[1]({ spawn: (f) => spawned.push(f()) });
    assert.equal(spawned.length, 0);
  } finally {
    release();
    await run;
  }
});

test("a run started by the timer uses the cx of its own task", async () => {
  const v = await ready(), { cx, every } = recordingCx(), work = [], usesAfterReturn = [];
  v.config = { ...CFG, defaultAgent: "claude" };
  H.programs = [{ key: "claude", run: ["claude"], installed: true }];
  H.terminals.push({ address: "t12", state: "live" });
  const originalExec = H.exec;
  H.exec = (command, args) => command === "git" ? { code: 0, stdout: "main\n", stderr: "" } : originalExec(command, args);
  H.onRun = () => {
    H.spaces = [{ id: "sp1", tabs: [{ id: "new" }] }];
    H.terminals.push({ address: "tnew", state: "live", labels: { "herdr.tab": "new", "herdr.space": "sp1" } });
  };
  H.hcResult = { code: 0, stdout: '{"started":true}', stderr: "" };
  const taskCx = {
    spawn(f) { work.push(Promise.resolve().then(() => f(taskCx))); },
    async sleep() {},
  };
  v.initAgentAsks(cx);
  v.queue = emptyQueue(); v.queueStart -= 15000;
  const poll = every.find(([ms]) => ms === ASK_POLL_WATCHED_MS)[1];
  for (const [index, kind] of ["start", "report"].entries()) {
    const name = nameOf(index + 1);
    const args = kind === "start" ? { project: "backend", name: "Build API", brief: "Do X.", where: "folder" } : { text: "Done." };
    await putAsk(name, { kind, args, terminal: kind === "start" ? "t3" : "t12", until: Date.now() + 90000 });
    let live = true;
    const guard = (method) => {
      if (!live) { usesAfterReturn.push(method); throw new Error(`timer cx used by ${method} after return`); }
    };
    poll({
      spawn(f) { guard("spawn"); taskCx.spawn(f); },
      sleep(ms) { guard("sleep"); return taskCx.sleep(ms); },
    });
    live = false;
    for (let i = 0; i < work.length; i++) await work[i];
    assert.deepEqual(usesAfterReturn, []);
    assert.equal((await answerOf(name)).ok, true);
  }
  assert.equal(H.runs.length, 1);
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / API] Done."]]);
});

test("a run stuck for half a minute no longer blocks new asks", async (t) => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now });
  const log = t.mock.method(console, "log", () => {});
  const v = await ready(), first = nameOf(1);
  let releaseFirst, releaseThird, firstStarted, thirdStarted;
  const firstEntered = new Promise((resolve) => { firstStarted = resolve; });
  const thirdEntered = new Promise((resolve) => { thirdStarted = resolve; });
  const firstWait = new Promise((resolve) => { releaseFirst = resolve; });
  const thirdWait = new Promise((resolve) => { releaseThird = resolve; });
  const original = v.stateAnswer;
  v.stateAnswer = async (ask) => {
    if (ask.pid === 1) { firstStarted(); await firstWait; }
    if (ask.pid === 3) { thirdStarted(); await thirdWait; }
    return original.call(v, ask);
  };
  await putAsk(first, { pid: 1 });
  const oldRun = v.answerAgentAsks();
  await firstEntered;
  t.mock.timers.tick(31000);
  const second = nameOf(2), third = nameOf(3);
  await putAsk(second, { pid: 2 });
  await putAsk(third, { pid: 3 });
  const newRun = v.answerAgentAsks();
  try {
    assert.notEqual(newRun, oldRun);
    await thirdEntered;
    assert.equal((await answerOf(second)).ok, true);
    releaseFirst();
    await oldRun;
    assert.equal(v.agentAsksRun, newRun);
    assert.equal(log.mock.callCount(), 1);
    assert.match(log.mock.calls[0].arguments[0], /abandoned after 31 s/);
  } finally {
    releaseFirst();
    releaseThird();
    await Promise.allSettled([oldRun, newRun]);
  }
  assert.equal(v.agentAsksRun, null);
});

test("every state ask reads the current tracker and ideas files", async () => {
  const v = await ready(), ask = { terminal: "t3", cwd: "/w/backend", args: {} };
  assert.ok((await v.stateAnswer(ask)).text.includes("Patchbay has no tracker data yet"));
  const snap = { ...emptySnapshot(), at: Date.now() };
  await writeFile(join(dir, "data/patchbay/tasks.json"), JSON.stringify(snap));
  await writeFile(join(dir, "data/patchbay/ideas.json"), JSON.stringify({ version: 1, ideas: [
    { id: "i1", projectId: "backend", title: "First idea", at: 1 },
    { id: "i2", projectId: "patrons", title: "Other world", at: 2 },
  ] }));
  const answer = await v.stateAnswer(ask);
  assert.equal(answer.ok, true);
  assert.ok(answer.text.includes("First idea"));
  assert.equal(answer.text.includes("Other world"), false);
  assert.equal(answer.text.includes("Patchbay has no tracker data yet"), false);
  await writeFile(join(dir, "data/patchbay/ideas.json"), JSON.stringify({ version: 1, ideas: [] }));
  assert.equal((await v.stateAnswer(ask)).text.includes("First idea"), false);
});

test("an answer is kept longer than any command waits", () => {
  const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "bin");
  const waits = ["patchbay-state", "patchbay-start", "patchbay-report"].map((name) => {
    const text = readFileSync(join(bin, name), "utf8");
    const match = text.match(/DEFAULT_WAIT_MS = (\d+)/);
    assert.ok(match, `${name} has a DEFAULT_WAIT_MS`);
    return Number(match[1]);
  });
  assert.ok(ANSWER_KEEP_MS > Math.max(...waits));
});

test("two windows that see the same ask at once: one answers it, though Herdr's own removal tells neither that the file was gone", async (run) => {
  const one = await ready(), two = made(), name = nameOf(), { unlink } = fsPromises;
  let taken = 0;
  for (const view of [one, two]) view.agentAnswer = async () => { taken++; return { ok: true, text: "" }; };
  run.mock.method(fsPromises, "unlink", (path) => unlink(path).catch(() => {}));
  syncBuiltinESMExports();
  run.after(() => { run.mock.restoreAll(); syncBuiltinESMExports(); });
  await putAsk(name);
  await Promise.all([one.answerAgentAsks(), two.answerAgentAsks()]);
  assert.equal(taken, 1);
});
