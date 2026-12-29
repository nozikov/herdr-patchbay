import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");
const { since } = await import("../roles/keys.js");
const { newRequest } = await import("../roles/keys-open.js");

const NOW = Date.UTC(2026, 10, 15, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const ROWS = "patchbay.sessions", CMD = "patchbay.cmd", SIGNAL = "patchbay.config", WIDTH = "patchbay.window.width";
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: [
  { id: "w", name: "W", hue: 1, projects: [{ id: "p", name: "P", folder: "/w/p" }, { id: "q", name: "Q", folder: "/w/q" }] }] }), "/h");
const CLAUDE = [{ key: "claude", run: ["claude"], installed: true }];
const made = (fields = {}) => Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: CFG, store: null, pids: {},
  knownKeys: new Set(["claude"]), keysStart: NOW, published: {}, ...fields });
const row = (id, tab, address, extra = {}) => ({ id, tab, address, state: "idle", projectId: "p", view: null, cwd: "/w/p", agent: "claude", ...extra });
const flush = () => new Promise((r) => setImmediate(r));

function recordingCx() {
  const every = [], spawned = [];
  const cx = { timer: { every(ms, f) { every.push([ms, f]); return { cancel() {} }; }, after() { return { cancel() {} }; } },
    spawn(f) { spawned.push(f); }, bind_keys() {}, focus_handle: () => ({ focus() {} }), notify() {}, sleep: () => new Promise(() => {}) };
  return { cx, every, spawned };
}

beforeEach(() => resetHost());

test("since: a key never posted, or one without a stamp, was asked at 0", () => {
  assert.equal(since("patchbay.nothing"), 0);
  H.shared.k = { x: 1 };
  assert.equal(since("k"), 0);
  H.shared.k = { at: 5 };
  assert.equal(since("k"), 5);
});

test("⌘] with the sidebar's fresh rows is handed to the sidebar (CMD next), since only the sidebar holds the store and marks the session seen", () => {
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1", "t1", { state: "blocked" })] };
  const v = made();
  v.keysNext();
  assert.deepEqual(H.shared[CMD], { name: "next", at: NOW });
  assert.deepEqual(H.runs, []);
});

test("⌘] while ROWS is stale (no sidebar this run) is done here from Herdr's live data: the waiting tab is selected, nothing is handed over and the store is not changed", () => {
  H.shared[ROWS] = { boot: NOW - 60000, rows: [] };
  H.terminals = [{ address: "t1", state: "live", parent: null, labels: { "revive.session": "s1", "herdr.tab": "tb1", "herdr.space": "sp1" },
    program: { key: "claude", agent: true }, foreground: { argv: ["claude"], pid: 1, cwd: "/w/p" } }];
  H.agents = [{ address: "t1", tab: "tb1", status: "blocked", app: "claude" }];
  H.spaces = [{ id: "sp1", tabs: [{ id: "tb1" }] }];
  const store = { version: 1, records: {} };
  const v = made({ store });
  v.keysNext();
  assert.equal(H.shared[CMD], undefined);
  assert.deepEqual(H.runs, [["tab.select", { id: "tb1" }]]);
  assert.deepEqual(store, { version: 1, records: {} });
});

test("⌘] before the config is read does nothing", () => {
  H.shared[ROWS] = { boot: NOW, rows: [] };
  made({ config: null }).keysNext();
  assert.deepEqual([H.shared[CMD], H.runs], [undefined, []]);
});

test("shownRow: null before the config is read and on a plain shell tab; else the shown tab's session row", () => {
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1", "t1")] };
  assert.equal(made({ config: null }).shownRow({ tab: "tb1" }), null);
  assert.equal(made().shownRow({ tab: "shell-tab" }), null);
  assert.equal(made().shownRow({ tab: "tb1" }).id, "s1");
});

test("what was asked of the keys copy before it started is old news: every request's mark starts at its stamp, so no window opens until a newer one", () => {
  const before = NOW - 100;
  for (const key of ["patchbay.new.request", "patchbay.tasks.start", "patchbay.settings.request", "patchbay.ideas.request",
    "patchbay.tasks.request", "patchbay.ideas.act", "patchbay.ideas.done", "patchbay.view.act", "patchbay.history.request"]) H.shared[key] = { at: before };
  H.shared["patchbay.new.request"] = { projectId: "p", at: before };
  H.shared["patchbay.side.acts"] = { acts: [{ act: "close", tab: "t1", at: before }] };
  const v = made();
  v.initKeys(recordingCx().cx);
  assert.deepEqual([v.newReqAt, v.tasksStartAt, v.settingsReqAt, v.ideasReqAt, v.tasksOpenAt, v.ideasActAt, v.ideaDoneAt, v.viewAt, v.sideActsAt, v.historyReqAt],
    Array(10).fill(before));
  v.config = CFG;
  newRequest(v);
  v.tasksStartTick();
  v.settingsRequestTick();
  v.ideasRequestTick();
  v.tasksRequestTick();
  v.historyRequestTick();
  assert.deepEqual(H.opened, []);
  H.shared["patchbay.new.request"] = { projectId: "p", at: NOW };
  newRequest(v);
  assert.deepEqual(H.opened.map((o) => [o.props.role, o.props.projectId]), [["new", "p"]]);
});

test("a window width published before this run is not acted on until something changes (narrowDue), so a restart does not shrink the sidebar again", () => {
  H.tree = { id: "root", children: [{ id: "sidebar", size: { px: 288 } }, { id: "tabs-row" }] };
  H.shared[WIDTH] = { width: 900, at: NOW - 100 };
  const v = made();
  v.initKeys(recordingCx().cx);
  v.narrowTick();
  assert.deepEqual(H.runs, []);
  H.shared[WIDTH] = { width: 900, at: NOW };
  v.narrowTick();
  assert.equal(H.runs[0][0], "layout.resize");
});

test("the command loop runs each herdr-app command's method; an unknown one is left alone", async () => {
  const { cx, spawned } = recordingCx();
  const v = made();
  v.initKeys(cx);
  const asked = [];
  for (const name of ["keysNext", "keysNew", "openIdeas"]) v[name] = () => asked.push(name);
  v.openFind = (tab) => asked.push(["openFind", tab]);
  v.openTasks = (tab) => asked.push(["openTasks", tab]);
  v.openHistory = (query, projectId) => asked.push(["openHistory", query, projectId]);
  v.openSettings = (section) => asked.push(["openSettings", section]);
  v.newNow = (c) => asked.push(["newNow", c === loopCx]);
  v.keysView = (c) => asked.push(["keysView", c === loopCx]);
  v.side = (c) => asked.push(["side", c === loopCx]);
  H.commands = ["find", "jump", "next", "new", "new-now", "view", "settings", "tasks", "sessions", "side", "ideas", "history", "nonsense"];
  const loopCx = { sleep: async () => {}, spawn: (f) => f(loopCx) };
  spawned.at(-1)(loopCx);
  await flush();
  assert.deepEqual(asked, [["openFind", null], ["openFind", "sessions"], "keysNext", "keysNew", ["newNow", true], ["keysView", true], ["openSettings", null], ["openTasks", "board"], ["openTasks", "sessions"], ["side", true], "openIdeas", ["openHistory", null, null]]);
  assert.deepEqual(H.commands, []);
});

test("the command loop ends once cx.sleep throws (this build replaced by a reload): the command it holds is not acted on and no other is taken", { timeout: 5000 }, async () => {
  const { cx, spawned } = recordingCx();
  const v = made();
  v.initKeys(cx);
  let jumped = 0;
  v.openFind = () => { jumped++; };
  H.commands = ["jump", "jump"];
  const ended = spawned.at(-1)({ sleep: async () => { throw new Error("replaced"); } });
  await assert.rejects(ended, /replaced/);
  assert.equal(jumped, 0);
  assert.deepEqual(H.commands, ["jump"]);
});

test("the keys copy reads config, store and pids at start, keysReady once that read is done, and again every SAFETY while no sidebar lists the sessions", async () => {
  const { cx, every, spawned } = recordingCx();
  const v = made({ config: null });
  v.initKeys(cx);
  assert.equal(v.keysReady, false);
  await spawned.at(-2)(cx);
  assert.equal(v.keysReady, true);
  assert.ok(v.config);
  assert.ok(v.store);
  const again = [];
  for (const [ms, f] of every) if (ms === 30000) f({ spawn: (g) => again.push(g) });
  assert.ok(again.length >= 1);
  v.keysReady = false;
  v.config = null;
  for (const g of again) await g(cx);
  assert.equal(v.keysReady, true);
  assert.ok(v.config);
});

test("⌘T: the default agent in a new tab in its project's own space (placeTab); the agents are asked of this computer", async () => {
  H.programs = CLAUDE;
  H.focused = { space: "sp0", tab: "tb1", terminal: "t1", cwd: "/w/p" };
  H.spaces = [{ id: "sp0", name: "misc", tabs: [] }, { id: "sp1", name: "p", tabs: [] }];
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1", "t1")] };
  const c = { spawn: (f) => f() };
  await made().newNow(c);
  assert.deepEqual(H.agentsAsked, [undefined]);
  assert.deepEqual(H.runs, [["tab.new", { space: "sp1", folder: "/w/p", argv: ["claude"] }]]);
});

test("⌘T on a space of another machine: the agents are asked of that machine and the tab stays where the focus is, since placeTab's spaces are this computer's", async () => {
  H.programs = CLAUDE;
  H.focused = { space: "sp2", tab: "tb2", terminal: "t2", cwd: "/w/q" };
  H.spaces = [{ id: "sp2", name: "remote", machine: "box", tabs: [] }];
  const c = { spawn: (f) => f() };
  await made().newNow(c);
  assert.deepEqual(H.agentsAsked, [{ on: "box" }]);
  assert.deepEqual(H.runs, [["tab.new", { space: "sp2", folder: "/w/q", argv: ["claude"] }]]);
});

test("⌘T: the agents not known (knownAgents failed) gives an error toast and no tab; no default agent installed, a warning naming it", async () => {
  const c = { spawn: (f) => f() };
  const log = mock.method(console, "log", () => {});
  H.agentsFail = new Error("down");
  await made().newNow(c);
  assert.deepEqual(H.notified.map((n) => n.level), ["error"]);
  H.agentsFail = null;
  H.programs = [];
  await made().newNow(c);
  assert.deepEqual(H.notified.map((n) => n.level), ["error", "warning"]);
  assert.deepEqual(H.runs, []);
  log.mock.restore();
});

test("⌘N: New session with the shown session's project chosen, else the focused folder's project", () => {
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1", "t1", { projectId: "q" })] };
  const v = made();
  const asked = [];
  v.openNew = (projectId) => asked.push(projectId);
  H.focused = { tab: "tb1", terminal: "t1", cwd: "/w/p" };
  v.keysNew();
  H.focused = { tab: "shell", cwd: "/w/p/src" };
  v.keysNew();
  H.focused = { tab: "shell", cwd: "/elsewhere" };
  v.keysNew();
  assert.deepEqual(asked, ["q", "p", null]);
});

test("the history key opens the window with the focused session's project, else the focused folder's, else none", async () => {
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1", "t1", { projectId: "q" })] };
  const { cx, spawned } = recordingCx();
  const v = made();
  v.initKeys(cx);
  v.config = CFG;
  const asked = [];
  v.openHistory = (query, projectId) => asked.push([query, projectId]);
  const loopCx = { sleep: async () => {}, spawn: (f) => f(loopCx) };
  H.focused = { tab: "tb1", terminal: "t1", cwd: "/w/p" };
  H.commands = ["history"];
  spawned.at(-1)(loopCx);
  await flush();
  H.focused = { tab: "shell", cwd: "/w/p/src" };
  assert.equal(v.focusedProjectId(), "p");
  H.focused = { tab: "shell", cwd: "/elsewhere" };
  assert.equal(v.focusedProjectId(), null);
  assert.deepEqual(asked, [[null, "q"]]);
});

test("followConfig: a CONFIG_SIGNAL posted before this copy started is not read again (the first read covers it); each newer one is read once", () => {
  H.shared[SIGNAL] = { at: NOW - 100 };
  const { cx, every } = recordingCx();
  const v = made();
  const spawned = [];
  const tickCx = { spawn: (f) => spawned.push(f) };
  v.followConfig(cx);
  const tick = every.at(-1)[1];
  tick(tickCx);
  assert.equal(spawned.length, 0);
  H.shared[SIGNAL] = { at: NOW };
  tick(tickCx);
  tick(tickCx);
  assert.equal(spawned.length, 1);
});

test("followConfig: reads can overlap (the signal and the safety pass), so a read overtaken by a later one is dropped; after(cx) runs once each read is done", async () => {
  const v = made({ config: "kept" });
  let done = 0;
  const read = v.followConfig(recordingCx().cx, () => { done++; });
  const reading = read({});
  v.configGen++;
  await reading;
  assert.equal(v.config, "kept");
  assert.equal(done, 1);
  await read({});
  assert.notEqual(v.config, "kept");
  assert.equal(done, 2);
});

test("share: a value is given to setShared only when its JSON changed, so readers are not woken by an equal value", () => {
  const v = made();
  v.share("k", { a: 1 });
  v.share("k", { a: 1 });
  v.share("k", { a: 2 });
  assert.deepEqual(H.events.filter(([e]) => e === "shared"), [["shared", "k"], ["shared", "k"]]);
});

test("openNew: again while it is open only closes it; with a prefill (a board card) an open one is replaced by one filled with it", () => {
  const v = made({ newId: null });
  v.openNew("p");
  v.openNew("p");
  assert.deepEqual([H.opened.length, H.closed, v.newId], [1, ["ov1"], null]);
  v.openNew("p");
  v.openNew("q", { projectId: "q", name: "card" });
  assert.deepEqual(H.closed, ["ov1", "ov2"]);
  assert.deepEqual(H.opened.map((o) => o.props.prefill?.name ?? null), [null, null, "card"]);
  assert.equal(v.newId, "ov3");
});

test("a project's + comes through NEW_REQ, taken once and only when not older than LATE; a world's «New project here» (create) opens on a new project in that world", () => {
  const v = made({ newId: null, newReqAt: 0 });
  H.shared["patchbay.new.request"] = { projectId: null, worldId: "w", create: true, at: NOW };
  newRequest(v);
  newRequest(v);
  assert.deepEqual(H.opened.map((o) => [o.props.projectId, o.props.create]), [[null, { worldId: "w" }]]);
  const late = made({ newId: null, newReqAt: 0 });
  H.shared["patchbay.new.request"] = { projectId: "p", at: NOW - 2001 };
  newRequest(late);
  assert.equal(H.opened.length, 1);
  assert.equal(late.newReqAt, NOW - 2001);
});

test("with the sidebar's rows published the keys copy leaves the pids to it and reads the store, kept for the last project of a world, once in five minutes; config.json still every SAFETY", async () => {
  const { cx, every, spawned } = recordingCx();
  const v = made({ config: null });
  H.terminals = [{ address: "t1", state: "live", parent: null, program: { key: "claude", name: "claude", agent: true }, foreground: { argv: ["claude"], pid: 77, cwd: "/w/p" }, labels: {} }];
  v.initKeys(cx);
  H.shared[ROWS] = { boot: NOW, rows: [] };
  const safety = async () => {
    const again = [];
    for (const [ms, f] of every) if (ms === 30000) f({ spawn: (g) => again.push(g) });
    for (const g of again) await g(cx);
  };
  await spawned.at(-2)(cx);
  const storeAtStart = v.store;
  assert.ok(storeAtStart);
  v.pids = "left alone";
  v.config = null;
  await safety();
  assert.ok(v.config, "config.json is read");
  assert.equal(v.store, storeAtStart, "the store is not read again so soon");
  assert.equal(v.pids, "left alone");
  mock.timers.setTime(NOW + 300000);
  H.shared[ROWS] = { boot: NOW + 300000, rows: [] };
  await safety();
  assert.notEqual(v.store, storeAtStart, "five minutes on");
  assert.equal(v.pids, "left alone");
  mock.timers.setTime(NOW);
});

test("the agents people can start are asked of Herdr once for a run of the app, as each ask is a login shell; a failed ask is not kept; a changed config.json asks again", async () => {
  const { programsOfThisRun, askProgramsAgain } = await import("../io.js");
  askProgramsAgain();
  H.programs = CLAUDE;
  const v = made({ knownKeys: new Set() });
  H.agentsFail = new Error("no shell");
  await v.loadKnown();
  assert.deepEqual([...v.knownKeys], [], "the list it had stays");
  H.agentsFail = null;
  await v.loadKnown();
  await v.loadKnown();
  assert.deepEqual([...v.knownKeys], ["claude"]);
  assert.equal(H.agentsAsked.length, 2, "the failed ask and one more");
  assert.equal(await programsOfThisRun(), CLAUDE);
  v.configAt = 0;
  v.configRead = async () => { await v.loadKnown(); };
  H.shared[SIGNAL] = { at: NOW };
  const spawned = [];
  v.configTick({ spawn: (f) => spawned.push(f) });
  await spawned[0]();
  assert.equal(H.agentsAsked.length, 3);
});
