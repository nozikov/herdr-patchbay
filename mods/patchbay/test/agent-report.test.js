import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { STALE_MS } from "../lib/jump.js";
import { CLEAN_HOLD_MS } from "../lib/clean-slate.js";
import { reportText, coordinatorFor, reportTarget, BUNDLE_MAX, REPORT_KEEP_MS, REPORT_RETRY_MS } from "../lib/coordinator-report.js";
const { REPORTS_MISSED, REPORTS_UNSEEN, REPORTS_WAITING, SESSIONS_BOARD } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] },
  { id: "sh", name: "Ashdown", projects: [{ id: "other", folder: "/w/other" }] },
] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const OTHER = { ...COORD, id: "c2", worldId: "sh", coordinates: "sh", address: "t4", lastAt: 100 };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend" };
const PARENT = { id: "p1", name: "Parent", worldId: "fw", projectId: "backend", address: "t7", dir: "/w/backend" };
const CHILD = { id: "s2", name: "Child", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend", startedFrom: "p1" };
const SENT = { code: 0, stdout: '{"started":true}', stderr: "" };
const BLOCKED = { code: 9, stdout: "", stderr: "blocked" };
const QUEUED = 'Your report will reach the coordinator of "Eastley" within ten minutes; you do not need to wait.';
const board = (sessions) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG) }; };
const flush = () => new Promise((resolve) => setImmediate(resolve));
let v, tasks, sleeps, timers;

function taskCx() {
  return {
    spawn(f) { tasks.push(Promise.resolve().then(() => f(taskCx()))); },
    sleep(ms) { return new Promise((resolve) => { sleeps.push({ ms, resolve }); }); },
  };
}

async function answer(over = {}) {
  const result = v.agentAnswer({ kind: "report", terminal: "t12", cwd: "/w/backend", args: { text: "Done." }, ...over }, taskCx());
  await flush();
  for (const sleep of sleeps) sleep.resolve();
  return result;
}

async function tick() {
  v.reportsTick(taskCx());
  await flush();
}

beforeEach(() => {
  tasks = []; sleeps = []; timers = [];
  resetHost({ terminals: [{ address: "t12", state: "live" }, { address: "t3", state: "live" }], hcResult: SENT });
  board([COORD, OTHER, API]);
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ spawn() {}, timer: { every(ms, f) { timers.push({ ms, f }); } } });
  v.queue = emptyQueue();
});

test("a report goes only to its own world's coordinator", async () => {
  assert.deepEqual(await answer(), { ok: true, text: 'Delivered to the coordinator of "Eastley".' });
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / API] Done."]]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report goes to the parent that started the session", async () => {
  board([COORD, PARENT, CHILD]);
  const result = await answer();
  assert.equal(result.text, `Delivered to the session "${PARENT.name}".`);
  assert.deepEqual(H.hcs, [["send", "t7", "--json", "--", "[backend / Child] Done."]]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report falls back to the coordinator when the parent is closed", async () => {
  board([COORD, PARENT, CHILD]);
  H.shared[SESSIONS_BOARD].cards = H.shared[SESSIONS_BOARD].cards.map((c) => (c.id === "p1" ? { ...c, closed: true } : c));
  const result = await answer();
  assert.equal(result.ok, true);
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / Child] Done."]]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report with a gone parent and no coordinator says nothing was delivered", async () => {
  board([OTHER, CHILD]);
  assert.deepEqual(await answer(), { ok: false, error: 'No live coordinator in world "Eastley"; nothing was delivered.' });
  assert.deepEqual(H.hcs, []);
});

test("a blocked report to the parent is retried to the parent", async () => {
  H.hcResult = BLOCKED;
  board([COORD, PARENT, CHILD]);
  const result = await answer();
  assert.equal(result.ok, true);
  assert.deepEqual(H.hcs, [["send", "t7", "--json", "--", "[backend / Child] Done."]]);
  assert.equal(v.reportsWaiting.length, 1);
  H.hcResult = SENT;
  await tick();
  assert.deepEqual(H.hcs[1], ["send", "t7", "--json", "--", "[backend / Child] Done."]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a waiting report finds the parent when it goes live", async () => {
  H.hcResult = BLOCKED;
  board([COORD, CHILD]);
  const result = await answer();
  assert.equal(result.ok, true);
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / Child] Done."]]);
  assert.equal(v.reportsWaiting.length, 1);
  board([COORD, PARENT, CHILD]);
  H.hcResult = SENT;
  await tick();
  assert.deepEqual(H.hcs[1], ["send", "t7", "--json", "--", "[backend / Child] Done."]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report that went in without starting a turn is delivered once", async () => {
  H.hcResult = { code: 0, stdout: '{"started":false}', stderr: "" };
  assert.deepEqual(await answer(), { ok: true, text: 'Delivered to the coordinator of "Eastley".' });
  assert.deepEqual(v.reportsWaiting, []);
  await tick();
  assert.equal(H.hcs.length, 1);
});

test("a project without a name is named by its id", async () => {
  v.config = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "fw", name: "Eastley", projects: [{ id: "backend", folder: "/w/backend" }] },
  ] }), "/h");
  assert.equal((await answer()).ok, true);
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / API] Done."]]);
});

test("a coordinator does not report to itself", async () => {
  assert.deepEqual(await answer({ terminal: "t3" }), { ok: false, error: "This is a coordinator; tell the owner instead." });
  assert.deepEqual(H.hcs, []);
});

test("a report with no live coordinator says nothing was delivered", async () => {
  board([OTHER, API]);
  assert.deepEqual(await answer(), { ok: false, error: 'No live coordinator in world "Eastley"; nothing was delivered.' });
  assert.deepEqual(H.hcs, []);
});

test("a report keeps all its lines, without the empty ones", () => {
  assert.equal(reportText(API, " \n one \n\n two\nthree\nfour\nfive\nsix\nseven\neight ", "backend"),
    "[backend / API] one\ntwo\nthree\nfour\nfive\nsix\nseven\neight");
  assert.equal(reportText(API, "Done.", null), "[no project / API] Done.");
});

test("a report to a blocked coordinator waits and is sent when it is free", async () => {
  H.hcResult = BLOCKED;
  assert.deepEqual(await answer(), { ok: true, text: QUEUED });
  assert.equal(v.reportsWaiting.length, 1);
  H.hcResult = SENT;
  await tick();
  assert.equal(H.hcs.length, 2);
  assert.deepEqual(H.hcs[1], ["send", "t3", "--json", "--", "[backend / API] Done."]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report waits at most ten minutes", async (t) => {
  const now = Date.now(), logs = [];
  H.hcResult = BLOCKED;
  t.mock.method(Date, "now", () => now);
  await answer();
  t.mock.method(console, "log", (...args) => { if (/expired/.test(args[0])) logs.push(args); });
  t.mock.method(Date, "now", () => now + REPORT_KEEP_MS + 1);
  await tick();
  await tick();
  assert.deepEqual(v.reportsWaiting, []);
  assert.equal(H.hcs.length, 1);
  assert.equal(logs.length, 1);
});

test("a send held by the owner's draft is answered as queued and never doubled", async () => {
  let release;
  H.hcResult = () => new Promise((resolve) => { release = resolve; });
  assert.deepEqual(await answer(), { ok: true, text: QUEUED });
  assert.equal(sleeps[0].ms, 2000);
  assert.equal(v.reportsWaiting.length, 1);
  await tick();
  await tick();
  assert.equal(H.hcs.length, 1);
  release(SENT);
  await Promise.all(tasks);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a plain shell cannot report", async () => {
  for (const cwd of ["/w/backend", "/h/.herdr/coordinators/fw", "/elsewhere"]) {
    assert.deepEqual(await answer({ terminal: null, cwd }),
      { ok: false, error: "Only a Patchbay session can report, and this terminal is not one." });
  }
  assert.deepEqual(H.hcs, []);
});

test("the waiting report finds the coordinator again", async () => {
  H.hcResult = BLOCKED;
  await answer();
  board([OTHER, API]);
  await tick();
  assert.equal(H.hcs.length, 1);
  board([{ ...COORD, address: "remote/t9" }, OTHER, API]);
  H.hcResult = SENT;
  await tick();
  assert.deepEqual(H.hcs[1], ["send", "remote/t9", "--json", "--", "[backend / API] Done."]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("the most recently active live coordinator receives reports", async () => {
  board([COORD, { ...COORD, id: "new", address: "t8", lastAt: 20 }, API]);
  await answer();
  assert.equal(H.hcs[0][1], "t8");
  const cards = [
    { ...COORD, since: 10 },
    { ...COORD, id: "program", coordinates: null, program: { coordinator: true }, since: 20 },
    { ...COORD, id: "closed", closed: true, since: 30 },
    { ...OTHER, since: 40 },
  ];
  assert.equal(coordinatorFor(cards, "fw").id, "program");
});

test("reportTarget prefers the live parent and falls back to the coordinator", () => {
  const parent = { id: "p1", name: "Parent", address: "t7", worldId: "fw" };
  const child = { id: "s2", startedFrom: "p1" };
  assert.equal(reportTarget([COORD, parent, child], child, "fw").id, "p1");
  assert.equal(reportTarget([COORD, { ...parent, closed: true }, child], child, "fw").id, "c1");
  assert.equal(reportTarget([COORD, { ...parent, address: null }, child], child, "fw").id, "c1");
  assert.equal(reportTarget([COORD, child], { ...child, startedFrom: null }, "fw").id, "c1");
  assert.equal(reportTarget([OTHER, child], child, "fw"), null);
});

test("reports wait for a fresh session board", async () => {
  H.shared[SESSIONS_BOARD].boot = v.keysStart - STALE_MS - 1;
  assert.deepEqual(await answer(), { ok: false, error: "Patchbay has not listed the sessions yet; try again in a few seconds." });
  assert.deepEqual(H.hcs, []);
});

test("failed sends stay queued for a retry", async () => {
  const results = [{ code: 1, stdout: "", stderr: "failure" },
    () => { throw new Error("unreachable"); }];
  for (const result of results) {
    H.hcResult = result;
    assert.deepEqual(await answer(), { ok: true, text: QUEUED });
    assert.equal(v.reportsWaiting.length, 1);
    H.hcResult = SENT;
    await tick();
    assert.deepEqual(v.reportsWaiting, []);
  }
});

test("the retry timer spawns only while reports wait and keeps their order", async () => {
  const timer = timers.find((x) => x.ms === REPORT_RETRY_MS);
  assert.ok(timer);
  v.areReportsRead = true;
  v.ownerAsks = { version: 1, worlds: {} };
  timer.f(taskCx());
  assert.equal(tasks.length, 0);
  v.areReportsRead = false;
  H.hcResult = BLOCKED;
  await answer({ args: { text: "First" } });
  await answer({ args: { text: "Second" } });
  assert.equal(H.hcs.length, 1);
  H.hcResult = SENT;
  timer.f(taskCx());
  await flush();
  assert.deepEqual(H.hcs.slice(1).map((args) => args[4]), ["[backend / API] First\n\n[backend / API] Second"]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("one coordinator gets one report at a time", async (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(console, "log", () => {});
  let release;
  H.hcResult = (args) => args[1] === "t3" ? new Promise((resolve) => { release = resolve; }) : SENT;
  assert.deepEqual(await answer({ args: { text: "First" } }), { ok: true, text: QUEUED });
  t.mock.method(Date, "now", () => now + 1000);
  assert.deepEqual(await answer({ args: { text: "Second" } }), { ok: true, text: QUEUED });
  await tick();
  assert.deepEqual(H.hcs.map((args) => args[4]), ["[backend / API] First"]);
  const otherWorker = { ...API, id: "other-worker", worldId: "sh", projectId: "other", address: "t20" };
  H.terminals.push({ address: "t20", state: "live" });
  board([COORD, OTHER, API, otherWorker]);
  assert.deepEqual(await answer({ terminal: "t20" }), { ok: true, text: 'Delivered to the coordinator of "Ashdown".' });
  assert.equal(H.hcs[1][1], "t4");
  t.mock.method(Date, "now", () => now + REPORT_KEEP_MS + 1);
  await tick();
  assert.equal(v.reportsWaiting.length, 2);
  assert.equal(H.hcs.length, 2);
  release(SENT);
  await flush();
  assert.equal(v.reportsWaiting.length, 1);
  H.hcResult = SENT;
  await tick();
  assert.deepEqual(H.hcs[2], ["send", "t3", "--json", "--", "[backend / API] Second"]);
  assert.deepEqual(v.reportsWaiting, []);
});

const slate = (over = {}) => ({ id: "c1", address: "t3", worldId: "fw", until: Date.now() + 60000, ...over });
const slates = (...list) => { H.shared[SESSIONS_BOARD].slates = list; };
const STARTED_BY_COORD = { ...API, startedFrom: "c1" };

const HELD = 'The coordinator of "Eastley" is starting a new conversation or a new version of its program; your report will reach it right after that, you do not need to wait.';

test("a report that came as a clean slate began outlives the longest one", async (t) => {
  const start = Date.now();
  let now = start;
  t.mock.method(Date, "now", () => now);
  board([COORD, STARTED_BY_COORD]);
  const held = slate({ until: start + CLEAN_HOLD_MS });
  slates(held);
  await answer();
  for (; now < start + CLEAN_HOLD_MS; now += REPORT_RETRY_MS) await tick();
  assert.equal(H.hcs.length, 0);
  assert.equal(v.reportsWaiting.length, 1);
  H.hcResult = BLOCKED;
  now += REPORT_KEEP_MS - 60000;
  await tick();
  H.hcResult = SENT;
  await tick();
  assert.equal(H.hcs.length, 2);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a held report does not keep one for another session waiting", async () => {
  board([COORD, PARENT, CHILD, { ...STARTED_BY_COORD, address: "t13" }]);
  H.terminals.push({ address: "t13", state: "live" });
  slates(slate());
  await answer({ terminal: "t13" });
  await answer();
  await tick();
  assert.deepEqual(H.hcs.map((args) => args[1]), ["t7"]);
  assert.equal(v.reportsWaiting.length, 1);
});

test("a report waits while the coordinator moves to a new version, also while no process of it runs, and goes to the same conversation", async () => {
  const MOVING = { phase: "update", to: "2.1.358" };
  board([STARTED_BY_COORD]);
  slates(slate(MOVING));
  await answer();
  await tick();
  assert.deepEqual(H.hcs, []);
  board([COORD, STARTED_BY_COORD]);
  await tick();
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / API] Done."]]);
});

test("a report to an ordinary session that moves to a new version waits for it", async () => {
  board([COORD, CHILD]);
  slates(slate({ id: "p1", address: "t7", worldId: null, phase: "update", to: "2.1.358" }));
  await answer();
  await tick();
  assert.deepEqual(H.hcs, []);
  board([COORD, PARENT, CHILD]);
  await tick();
  assert.deepEqual(H.hcs.map((args) => args[1]), ["t7"]);
});

test("a report during a clean slate waits and goes to the new conversation", async () => {
  board([COORD, STARTED_BY_COORD]);
  slates(slate());
  assert.deepEqual(await answer(), { ok: true, text: HELD });
  await tick();
  assert.deepEqual(H.hcs, []);
  board([{ ...COORD, id: "c1-new" }, { ...API, startedFrom: "c1-new" }]);
  await tick();
  assert.deepEqual(H.hcs, [["send", "t3", "--json", "--", "[backend / API] Done."]]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a report in the gap between the old conversation and the new one is neither refused nor given to another coordinator", async () => {
  board([STARTED_BY_COORD]);
  slates(slate());
  assert.deepEqual(await answer(), { ok: true, text: HELD });
  board([{ ...COORD, id: "second", address: "t8" }, STARTED_BY_COORD]);
  slates(slate());
  await tick();
  assert.deepEqual(H.hcs, []);
  assert.equal(v.reportsWaiting.length, 1);
});

test("a clean slate holds no report meant for another session or world, and none past its time", async () => {
  board([COORD, OTHER, PARENT, CHILD]);
  slates(slate(), slate({ id: "c2", address: "t4", worldId: "sh" }));
  await answer();
  assert.equal(H.hcs[0][1], "t7");
  board([COORD, STARTED_BY_COORD]);
  slates(slate({ until: Date.now() - 1 }));
  await answer();
  assert.equal(H.hcs[1][1], "t3");
});

test("a parent Herdr has no state for: a report waits while it works or asks, as Herdr would not refuse to type into its dialog, and goes once it is free", async () => {
  for (const busy of [{ state: "working" }, { state: "waiting", waitingFor: "ask" }, { state: "waiting", waitingFor: "permission" }]) {
    board([COORD, PARENT, CHILD]);
    const cards = H.shared[SESSIONS_BOARD].cards;
    const now = (over) => { H.shared[SESSIONS_BOARD].cards = cards.map((c) => (c.id === "p1" ? { ...c, state: "idle", waitingFor: null, ...over } : c)); };
    H.terminals.push({ address: "t7", state: "live", reported: false, status: null });
    H.hcs = [];
    now(busy);
    await answer();
    await tick();
    assert.deepEqual(H.hcs, [], JSON.stringify(busy));
    now({ state: "waiting", waitingFor: "subagent" });
    await tick();
    assert.equal(H.hcs.length, 1);
  }
});

test("a report is not typed into a question that stands in the place of the box, even when the agent looks at rest; it goes once the box is back", async () => {
  board([{ ...COORD, program: { key: "claude" } }, API]);
  H.agents = [{ address: "t3", status: "idle" }];
  let screen = "Resume this conversation?\n\n❯ Resume\n  Start a new conversation\n\nenter to confirm";
  H.hcResult = (args) => (args[0] === "read" ? { code: 0, stdout: screen, stderr: "" } : SENT);
  const sent = () => H.hcs.filter(([verb]) => verb === "send").length;
  await answer();
  await tick();
  assert.deepEqual([sent(), v.reportsWaiting.length], [0, 1]);
  const rule = "─".repeat(20);
  screen = ["done", rule, "❯ ", rule, "  ? for shortcuts"].join("\n");
  await tick();
  await flush();
  assert.deepEqual([sent(), v.reportsWaiting.length], [1, 0]);
});

const BOX = ["done", "─".repeat(20), "❯ ", "─".repeat(20), "  ? for shortcuts"].join("\n");
const sentNow = () => H.hcs.filter(([verb]) => verb === "send").map((args) => args.at(-1));
const titlesNow = () => H.notified.map((n) => n.title);

function boxHidden(c) {
  c.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const desk = { screen: "Showing detailed transcript · ctrl+o to toggle" };
  desk.board = () => board([{ ...COORD, program: { key: "claude" } }, API]);
  desk.board();
  H.agents = [{ address: "t3", status: "idle" }];
  H.hcResult = (args) => (args[0] === "read" ? { code: 0, stdout: desk.screen, stderr: "" } : SENT);
  desk.wait = async (ms) => { for (let gone = 0; gone < ms; gone += REPORT_RETRY_MS) { c.mock.timers.tick(REPORT_RETRY_MS); desk.board(); await tick(); await flush(); } };
  return desk;
}

test("a report waits for as long as the box of its live coordinator is not seen, the owner is told once, and it goes once when the box is back", async (c) => {
  const desk = boxHidden(c);
  await answer();
  await desk.wait(REPORT_KEEP_MS - 60000);
  assert.deepEqual([sentNow(), titlesNow(), v.reportsWaiting.length], [[], [], 1]);
  await desk.wait(3 * REPORT_KEEP_MS);
  assert.deepEqual([sentNow(), titlesNow(), v.reportsWaiting.length, H.shared[REPORTS_MISSED]], [[], ["Coordinator of “Eastley”: reports wait"], 1, undefined]);
  desk.screen = BOX;
  await desk.wait(20000);
  assert.deepEqual([sentNow(), v.reportsWaiting, H.shared[REPORTS_UNSEEN]], [["[backend / API] Done."], [], {}]);
});

for (const [name, asleep] of [["15 minutes", 900000], ["8 hours", 8 * 3600000]]) {
  test(`a report waiting for a hidden box outlives a computer asleep for ${name}, and goes once when the box is back`, async (c) => {
    const desk = boxHidden(c);
    for (let i = 0; i < BUNDLE_MAX + 2; i++) await answer({ args: { text: `Done ${i}.` } });
    await desk.wait(30000);
    c.mock.timers.tick(asleep);
    await desk.wait(20000);
    assert.deepEqual([sentNow(), v.reportsWaiting.length, H.shared[REPORTS_MISSED]], [[], BUNDLE_MAX + 2, undefined]);
    c.mock.timers.tick(asleep);
    desk.screen = BOX;
    await desk.wait(30000);
    assert.deepEqual([sentNow().join("\n").match(/Done \d+\./g).length, v.reportsWaiting, H.shared[REPORTS_MISSED]], [BUNDLE_MAX + 2, [], undefined]);
  });
}

test("a report refused over a draft in a box that is seen still goes to missed after ten minutes", async (c) => {
  const desk = boxHidden(c);
  H.hcResult = (args) => (args[0] === "read" ? { code: 0, stdout: BOX, stderr: "" } : BLOCKED);
  await answer();
  await desk.wait(REPORT_KEEP_MS + 30000);
  assert.deepEqual([v.reportsWaiting, H.shared[REPORTS_MISSED].length], [[], 1]);
});

test("the owner is told again when a later report waits for a hidden box after the first ones went away unsent", async (c) => {
  const desk = boxHidden(c);
  await answer();
  await desk.wait(REPORT_KEEP_MS + 30000);
  v.reportsWaiting = [];
  await desk.wait(20000);
  assert.deepEqual([titlesNow().length, H.shared[REPORTS_UNSEEN]], [1, {}]);
  await answer();
  await desk.wait(REPORT_KEEP_MS + 30000);
  assert.equal(titlesNow().length, 2);
});

test("more reports than go at once all wait for the box", async (c) => {
  const desk = boxHidden(c);
  for (let i = 0; i < BUNDLE_MAX + 2; i++) await answer({ args: { text: `Done ${i}.` } });
  await desk.wait(2 * REPORT_KEEP_MS);
  assert.equal(v.reportsWaiting.length, BUNDLE_MAX + 2);
});

test("a reload of the mod neither burns the time without a box nor tells the owner again", async (c) => {
  const desk = boxHidden(c);
  await answer();
  await desk.wait(REPORT_KEEP_MS / 2);
  v.initReports();
  await desk.wait(REPORT_KEEP_MS / 2 + 10000);
  assert.equal(titlesNow().length, 1);
  v.initReports();
  await desk.wait(2 * REPORT_KEEP_MS);
  assert.deepEqual([titlesNow().length, v.reportsWaiting.length], [1, 1]);
});

test("a reload while the box is looked at: the report was not typed, so it is not marked as sent again", async (c) => {
  const desk = boxHidden(c);
  let looks = 0;
  H.hcResult = (args) => {
    if (args[0] !== "read") return SENT;
    looks += 1;
    return new Promise(() => {});
  };
  await answer();
  assert.deepEqual([looks, H.shared[REPORTS_WAITING].map((entry) => entry.out)], [1, [undefined]]);
  H.hcResult = (args) => (args[0] === "read" ? { code: 0, stdout: BOX, stderr: "" } : SENT);
  v.initReports();
  await desk.wait(20000);
  assert.deepEqual(sentNow(), ["[backend / API] Done."]);
});

test("a report for a coordinator that is gone is still listed as missed after ten minutes", async (c) => {
  const desk = boxHidden(c);
  await answer();
  desk.board = () => board([API]);
  await desk.wait(2 * REPORT_KEEP_MS);
  assert.deepEqual([v.reportsWaiting, H.shared[REPORTS_MISSED].length], [[], 1]);
});
