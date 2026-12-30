import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { FIRST, FIRST_MAX } from "../lib/first-message.js";
import { REPORT_TAIL, START_OFF_ERROR } from "../lib/coordinator-texts.js";
import { STALE_MS } from "../lib/jump.js";
import { matchPending } from "../lib/new-session.js";
const { PENDING, SESSIONS_BOARD } = await import("../roles/shared.js");
const { asksDir, answersDir, makeAskFolders } = await import("../io/agent-asks.js");
const { default: Patchbay } = await import("../main.js");

const execFileP = promisify(execFile);
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: [
  { id: "fw", name: "Eastley", projects: [
    { id: "backend", name: "Backend Service", folder: "/w/backend", type: "code-work" },
    { id: "product", name: "Product", folder: "/w/product", type: "code-product" },
  ] },
  { id: "sh", name: "Ashdown", projects: [{ id: "other", folder: "/w/other" }] },
] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", projectId: null,
  address: "t3", state: "working", dir: "/h/.herdr/coordinators/fw" };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", state: "working" };
const nameOf = (n = 1, at = Date.now()) => `${at}-123-${n.toString(16).padStart(8, "0")}`;
const answerOf = async (name) => JSON.parse(await readFile(join(answersDir(), `${name}.json`), "utf8"));
const board = (sessions) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG) }; };
const working = (n) => Array.from({ length: n }, (_, i) => ({ ...API, id: `busy${i}`, name: `Busy ${i}`,
  address: `t${20 + i}`, startedBy: "fw" }));
let dir, v, tasks, sleeps, gitResult, showTerminal;

function taskCx() {
  return { spawn(f) { tasks.push(Promise.resolve().then(() => f(taskCx()))); },
    async sleep(ms) { sleeps.push(ms); } };
}

async function drain() {
  for (let i = 0; i < tasks.length; i++) await tasks[i];
}

async function putAsk(name, over = {}) {
  const ask = { kind: "start", terminal: "t3", pid: 123, cwd: COORD.dir,
    at: Date.now(), until: Date.now() + 90000,
    args: { project: "backend", name: "Build API", brief: "Do X.", task: null, branch: null, where: null, agent: null }, ...over };
  await writeFile(join(asksDir(), `${name}.json`), JSON.stringify(ask));
}

async function runAsk(over = {}) {
  const name = nameOf();
  await putAsk(name, over);
  await v.answerAgentAsks(taskCx());
  await drain();
  return answerOf(name);
}

const named = (name) => ({ args: { project: "backend", name, brief: `Do ${name}.` } });

function assertNothingOpened() {
  assert.deepEqual(H.runs, []);
  assert.equal(H.shared[PENDING], undefined);
  assert.equal(H.shared[FIRST], undefined);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pb-agent-start-"));
  tasks = []; sleeps = []; gitResult = { code: 0, stdout: "main\n", stderr: "" }; showTerminal = true;
  resetHost({ appHome: dir, home: "/h", programs: [{ key: "claude", run: ["claude"], installed: true }],
    terminals: [{ address: "t3", pid: 30, foreground: { pid: 40 }, state: "live" },
      { address: "t12", pid: 50, state: "live" }],
    spaces: [{ id: "sp1", name: "backend", tabs: [{ id: "old" }] }] });
  H.exec = async (command, args) => {
    if (command === "chmod") return { code: 0, stdout: "", stderr: "" };
    if (command === "mv") return { code: 0, ...await execFileP(command, args, { encoding: "utf8" }) };
    if (command === "ps") return { code: 0, stdout: "123 100\n100 40\n40 30\n30 1\n", stderr: "" };
    if (command === "git") return typeof gitResult === "function" ? gitResult(args) : gitResult;
    throw new Error(`Unexpected command ${command}`);
  };
  H.onRun = (command, args) => {
    const tab = `new${H.runs.length}`;
    const space = command === "space.new" ? `space${H.runs.length}` : args.space;
    const opened = { id: tab, name: args.tab ?? args.name, named: true };
    if (command === "space.new") H.spaces.push({ id: space, name: args.name, tabs: [opened] });
    else H.spaces.find((s) => s.id === space).tabs.push(opened);
    if (showTerminal) {
      H.terminals.push({ address: `tnew${H.runs.length}`, state: "live", labels: { "herdr.tab": tab, "herdr.space": space } });
    }
  };
  board([COORD, API]);
  await makeAskFolders();
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue(); v.queueStart -= 15000;
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

test("a coordinator's start opens a tab and queues its brief", async () => {
  const answer = await runAsk();
  assert.deepEqual(H.runs, [["tab.new", { folder: "/w/backend", argv: ["claude", "--permission-mode", "manual", "--name", "Build API"],
    name: "Build API", focus: false, space: "sp1" }]]);
  assert.equal(H.shared[PENDING].length, 1);
  assert.equal(H.shared[PENDING][0].startedBy, "fw");
  assert.equal(H.shared[PENDING][0].startedFrom, "c1");
  assert.equal(H.shared[PENDING][0].name, "Build API");
  assert.equal(H.shared[PENDING][0].projectId, "backend");
  assert.equal(H.shared[FIRST][0].text, `Do X.${REPORT_TAIL.replace("{world}", "Eastley")}`);
  assert.equal(H.shared[FIRST][0].startedBy, "fw");
  assert.equal(H.shared[FIRST][0].name, "Build API");
  assert.equal(answer.ok, true);
  assert.equal(answer.text, 'Started "Build API" in project backend, folder /w/backend. Terminal tnew1; it gets your brief as its first message.');
  assert.deepEqual(v.queue.items.map((x) => [x.phase, x.tab, x.ask]), [["opened", "new1", null]]);
});

test("the new tab does not take focus and its pending entry carries the mark", async () => {
  H.spaces = [];
  const answer = await runAsk();
  assert.equal(answer.ok, true);
  assert.equal(H.runs[0][0], "space.new");
  assert.equal(H.runs[0][1].focus, false);
  assert.equal(H.runs[0][1].tab, "Build API");
  assert.equal(H.shared[PENDING][0].startedBy, "fw");
});

test("an ordinary session starts a child and records its parent", async () => {
  assert.equal((await runAsk({ terminal: "t12" })).ok, true);
  assert.equal(H.shared[PENDING][0].startedBy, "fw");
  assert.equal(H.shared[PENDING][0].startedFrom, "s1");
  assert.match(H.shared[FIRST][0].text, /started by the session "API" in the world "Eastley"/);
  assert.match(H.shared[FIRST][0].text, /patchbay-report/);
  assert.equal(H.runs[0][1].focus, false);
});

test("start: starting off refuses with the settings' reason and reserves nothing", async () => {
  v.config = { ...CFG, sessionStarts: { ...CFG.sessionStarts, on: false } };
  const answer = await runAsk();
  assert.deepEqual(answer, { ok: false, error: START_OFF_ERROR });
  assert.deepEqual(v.queue.items, []);
  assertNothingOpened();
});

test("start: the limit comes from the settings", async () => {
  const at = Date.now(), low = nameOf(1, at), high = nameOf(2, at);
  board([COORD, ...working(2)]);
  v.config = { ...CFG, sessionStarts: { ...CFG.sessionStarts, limit: 2 } };
  await putAsk(low);
  await v.answerAgentAsks(taskCx());
  await drain();
  const queued = await answerOf(low);
  assert.equal(queued.ok, true);
  assert.match(queued.text, /^"Build API" is 1st in the queue, importance medium: 2 sessions of this world are at work/);
  assertNothingOpened();
  v.queue = emptyQueue();

  board([COORD, ...working(4)]);
  v.config = { ...CFG, sessionStarts: { ...CFG.sessionStarts, limit: 6 } };
  await putAsk(high);
  await v.answerAgentAsks(taskCx());
  await drain();
  assert.equal((await answerOf(high)).ok, true);
});

test("the fifth start waits in the queue and nothing opens", async () => {
  board([COORD, ...working(4)]);
  const answer = await runAsk();
  assert.equal(answer.ok, true);
  assert.match(answer.text, /1st in the queue.*Do not start it again/);
  assertNothingOpened();
});

test("a product project gets a worktree", async () => {
  const answer = await runAsk({ args: { project: "product", name: "Build API", brief: "Do X." } });
  assert.equal(answer.ok, true);
  assert.ok(H.execs.some(([cmd, args]) => cmd === "git" && JSON.stringify(args) === JSON.stringify([
    "-C", "/w/product", "worktree", "add", "--no-track", "-b", "build-api", "/h/.herdr/worktrees/product/build-api", "origin/main",
  ])));
  assert.equal(H.runs[0][1].folder, "/h/.herdr/worktrees/product/build-api");
  assert.match(answer.text, /worktree \/h\/\.herdr\/worktrees\/product\/build-api on branch build-api/);
});

test("a failed worktree removes its reservation and opens nothing", async () => {
  gitResult = (args) => args.includes("worktree") ? { code: 1, stdout: "", stderr: "disk full" }
    : { code: 0, stdout: "main\n", stderr: "" };
  assert.deepEqual(await runAsk({ args: { project: "product", name: "Build API", brief: "Do X." } }),
    { ok: false, error: "Cannot make the worktree: disk full" });
  assertNothingOpened();
  assert.deepEqual(v.queue.items, []);
});

test("an ask is executed once", async () => {
  const name = nameOf();
  await putAsk(name);
  const run = v.answerAgentAsks(taskCx());
  assert.equal(v.answerAgentAsks(taskCx()), null);
  await run;
  await drain();
  const answer = await answerOf(name);
  await v.answerAgentAsks(taskCx());
  assert.equal(H.runs.length, 1);
  assert.deepEqual(await answerOf(name), answer);
  assert.deepEqual(await readdir(asksDir()), []);
  assert.equal(H.execs.filter(([cmd, args]) => cmd === "mv" && args[1].includes("agent-answers")).length, 1);
});

test("a start does not hold up the next ask", async () => {
  gitResult = () => new Promise(() => {});
  const at = Date.now(), start = nameOf(1, at), state = nameOf(2, at);
  await putAsk(start);
  await putAsk(state, { kind: "state", args: {} });
  await v.answerAgentAsks(taskCx());
  assert.equal((await answerOf(state)).ok, true);
  assert.deepEqual(await readdir(answersDir()), [`${state}.json`]);
  assert.deepEqual(v.queueClaims().map((x) => x.name), ["Build API"]);
});

test("two quick starts with three working: the second waits", async () => {
  board([COORD, ...working(3)]);
  const at = Date.now(), first = nameOf(1, at), second = nameOf(2, at);
  await putAsk(first);
  await putAsk(second, named("Second"));
  await v.answerAgentAsks(taskCx());
  await drain();
  assert.match((await answerOf(first)).text, /^Started/);
  assert.match((await answerOf(second)).text, /^"Second" is 1st in the queue/);
  assert.equal(H.runs.length, 1);
});

test("different parents share working children and in-flight claims in one world", async () => {
  board([COORD, API, { ...working(1)[0], startedFrom: "c1" }]);
  v.config = { ...CFG, sessionStarts: { ...CFG.sessionStarts, limit: 2 } };
  const at = Date.now(), first = nameOf(1, at), second = nameOf(2, at), third = nameOf(3, at);
  await putAsk(first, { terminal: "t12" });
  await putAsk(second, named("Second"));
  await putAsk(third, { terminal: "t12", ...named("Third") });
  await v.answerAgentAsks(taskCx());
  await drain();
  assert.equal((await answerOf(first)).ok, true);
  assert.match((await answerOf(second)).text, /^"Second" is 1st in the queue/);
  assert.match((await answerOf(third)).text, /^"Third" is 2nd in the queue/);
  assert.equal(H.runs.length, 1);
});

test("an ask without a terminal id is matched by its process", async () => {
  const at = Date.now(), start = nameOf(1, at), state = nameOf(2, at);
  await putAsk(start, { terminal: null, cwd: "/unrelated" });
  await putAsk(state, { kind: "state", terminal: "gone", cwd: "/unrelated", args: {} });
  await v.answerAgentAsks(taskCx());
  await drain();
  assert.equal((await answerOf(start)).ok, true);
  assert.match((await answerOf(state)).text, /- t3 "Coordinator" \(you\)/);
  assert.ok(H.execs.some(([cmd, args]) => cmd === "ps" && JSON.stringify(args) === '["-A","-o","pid=,ppid="]'));
});

test("a coordinator's session whose brief cannot be delivered is not copied to the clipboard", () => {
  const copied = [];
  H.shared[FIRST] = [{ at: Date.now() - FIRST_MAX, text: "Private brief", startedBy: "fw", name: "Build API", tab: "old" }];
  v.config = { ...CFG, language: "en" };
  v.deliverFirst({ write_to_clipboard: (text) => copied.push(text) });
  assert.deepEqual(copied, []);
  assert.deepEqual(H.shared[FIRST].map((entry) => [entry.text, Boolean(entry.heldAt)]), [["Private brief", true]]);
  assert.equal(H.notified.length, 1);
  assert.match(H.notified[0].title, /Build API.*has not taken its task yet/);
  assert.doesNotMatch(H.notified[0].body, /Private/);
});

test("without the new terminal in five seconds the answer still names the session", async () => {
  showTerminal = false;
  const answer = await runAsk();
  assert.equal(answer.ok, true);
  assert.match(answer.text, /^Started "Build API".*Its terminal is not known yet; patchbay-state will show it\.$/);
  assert.deepEqual(sleeps, Array(20).fill(250));
});

test("a project name resolves to the project's id before planning", async () => {
  const answer = await runAsk({ args: { project: "bAcKeNd SeRvIcE", name: "Build API", brief: "Do X." } });
  assert.equal(answer.ok, true);
  assert.equal(H.shared[PENDING][0].projectId, "backend");
  assert.equal(H.runs[0][1].folder, "/w/backend");
});

test("invalid start inputs and a stale board open nothing", async () => {
  for (const [args, error] of [
    [{ project: "backend", name: " ", brief: "X" }, "A session needs a name."],
    [{ project: "backend", name: "X", brief: " " }, "The brief is empty."],
    [{ project: "other", name: "X", brief: "X" }, 'No project "other" in world "Eastley". Its projects: backend, product.'],
  ]) {
    const answer = await runAsk({ args });
    assert.deepEqual(answer, { ok: false, error });
  }
  H.shared[SESSIONS_BOARD].boot = v.keysStart - STALE_MS - 1;
  assert.match((await runAsk()).error, /has not listed the sessions yet/);
  assertNothingOpened();
});

test("a planning failure releases the reservation and answers in English", async () => {
  v.config = { ...CFG, language: "ru" };
  H.programs = [];
  const answer = await runAsk();
  assert.equal(answer.ok, false);
  assert.match(answer.error, /^Cannot start: /);
  assert.doesNotMatch(answer.error, /[а-яА-Я]/);
  assertNothingOpened();
  assert.deepEqual(v.queue.items, []);
});

test("a start that outlives its ask still opens, once, and the asker is told by a message instead", async (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const name = nameOf();
  await putAsk(name, { until: now + 100 });
  await v.answerAgentAsks(taskCx());
  t.mock.method(Date, "now", () => now + 200);
  await drain();
  await assert.rejects(answerOf(name));
  assert.equal(H.runs.length, 1);
  assert.match(v.reportsWaiting.map((x) => x.text).join(), /"Build API" left the queue and is started at tnew1/);
});

test("an error after the tab is open still answers the started session", async () => {
  H.terminals.find = () => { throw new Error("boom"); };
  const answer = await runAsk();
  assert.equal(answer.ok, true);
  assert.match(answer.text, /^Started "Build API".*Its terminal is not known yet; patchbay-state will show it\.$/);
  assert.equal(H.shared[PENDING].length, 1);
  assert.equal(v.queueClaims().length, 1);
});

test("two starts in one millisecond get their own first messages", async (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const at = now, first = nameOf(1, at), second = nameOf(2, at);
  await putAsk(first);
  await putAsk(second, named("Second"));
  await v.answerAgentAsks(taskCx());
  await drain();
  assert.equal((await answerOf(first)).ok, true);
  assert.equal((await answerOf(second)).ok, true);
  assert.equal(H.shared[FIRST].length, 2);
  assert.notEqual(H.shared[FIRST][0].at, H.shared[FIRST][1].at);
  assert.equal(H.shared[PENDING].length, 2);
  assert.notEqual(H.shared[PENDING][0].at, H.shared[PENDING][1].at);
});

test("a child started in a project with no space yet is still claimed: Herdr shows the new space only after run returns", async () => {
  H.spaces = [{ id: "sp1", name: "backend", tabs: [{ id: "old" }] }];
  H.onRun = () => {};
  const answer = await runAsk({ args: { project: "product", name: "Review", brief: "Do Y.", task: null, branch: null, where: null, agent: null } });
  assert.equal(answer.ok, true);
  assert.equal(H.runs[0][0], "space.new");
  H.spaces.push({ id: "sp9", name: "product", tabs: [{ id: "tb9", name: "Review", named: true }] });
  const child = { id: "u9", tab: "tb9", space: "sp9", cwd: "/h/.herdr/worktrees/product/review", address: "t9" };
  const elder = { id: "u1", tab: "old", space: "sp1", cwd: "/h/.herdr/worktrees/product/review", address: "t1" };
  const { claims } = matchPending(H.shared[PENDING], [elder, child], H.spaces, Date.now());
  assert.deepEqual(claims.map((c) => [c.sessionId, c.entry.startedFrom, c.entry.name]), [["u9", "c1", "Review"]]);
});

function lateTabs() {
  const queued = [];
  const show = () => {
    for (const { tab, space, name, cwd } of queued.splice(0)) {
      H.spaces.find((s) => s.id === space).tabs.push({ id: tab, name, named: true });
      H.terminals.push({ address: `a-${tab}`, state: "live", cwd, labels: { "herdr.tab": tab, "herdr.space": space } });
    }
  };
  H.onRun = (command, args) => {
    show();
    queued.push({ tab: `n${H.runs.length}`, space: args.space, name: args.name, cwd: args.folder });
  };
  return show;
}

const burstAsk = (agent, name) => ({ args: { project: "backend", name, brief: `Brief ${name}.`, task: "416",
  branch: null, where: "folder", agent } });

test("three starts in a row into one folder: each tab gets its own name, parent and brief though Herdr shows a tab only after the next run", async () => {
  H.programs = ["codex", "antigravity", "claude"].map((key) => ({ key, run: [key], installed: true }));
  const show = lateTabs();
  const names = [nameOf(1), nameOf(2), nameOf(3)];
  const asks = [["codex", "Astra"], ["antigravity", "Anti"], ["claude", "Clau"]];
  for (const [i, [agent, name]] of asks.entries()) await putAsk(names[i], burstAsk(agent, name));
  await v.answerAgentAsks(taskCx());
  await drain();
  show();
  const answers = await Promise.all(names.map(answerOf));
  assert.deepEqual(answers.map((a) => a.ok), [true, true, true]);
  for (const [i, answer] of answers.entries()) {
    assert.doesNotMatch(answer.text, new RegExp(`Terminal a-n${i}\\b`));
    const known = answer.text.match(/Terminal (a-n\d)/)?.[1];
    if (known) assert.equal(known, `a-n${i + 1}`);
  }
  const live = [3, 1, 2].map((n) => ({ id: `u${n}`, tab: `n${n}`, space: "sp1", cwd: "/w/backend", address: `a-n${n}` }));
  const { claims } = matchPending(H.shared[PENDING], live, H.spaces, Date.now());
  const byTab = Object.fromEntries(claims.map((c) => [live.find((x) => x.id === c.sessionId).tab, [c.entry.name, c.entry.startedFrom, c.entry.task]]));
  assert.deepEqual(byTab, { n1: ["Astra", "c1", "416"], n2: ["Anti", "c1", "416"], n3: ["Clau", "c1", "416"] });
  const { firstTarget } = await import("../lib/first-message.js");
  const taken = new Set();
  const briefs = Object.fromEntries(H.shared[FIRST].map((e) => [e.text.split(".")[0], firstTarget(e, H.terminals, H.spaces, taken)?.address]));
  assert.deepEqual(briefs, { "Brief Astra": "a-n1", "Brief Anti": "a-n2", "Brief Clau": "a-n3" });
});

const HELD = { ...API, id: "held", name: "Shelf tour", address: "t40", state: "idle", task: "#512", parked: { at: 5, reason: "Думаем" } };
const startArgs = (over) => ({ args: { project: "backend", name: "Build API", brief: "Do X.", task: null, branch: null, where: null, agent: null, ...over } });

test("a start on a task the owner blocked opens nothing and says whose block it is and why", async () => {
  for (const over of [{ task: "#512" }, { task: "512" }, { branch: "512-shelf-tour", where: "worktree" }, { name: "512 Shelf tour", where: "worktree" }]) {
    board([COORD, HELD]);
    v.startsInFlight = [];
    const answer = await runAsk(startArgs(over));
    assert.equal(answer.ok, false, JSON.stringify(over));
    assert.match(answer.error, /blocked the session "Shelf tour" \(t40\) on this task: Думаем\./);
    assert.equal(v.startsInFlight.length, 0);
    assertNothingOpened();
  }
});

test("a block on another task, another project's or none does not stop a start", async () => {
  for (const other of [{ task: "#485" }, { projectId: "product" }, { parked: null }]) {
    board([COORD, { ...HELD, ...other }]);
    assert.equal((await runAsk(startArgs({ task: "#512" }))).ok, true, JSON.stringify(other));
  }
});
