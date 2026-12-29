import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 15, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const VIEW_ACT = "patchbay.view.act", DEBUG = "patchbay.view.debug", ROWS = "patchbay.sessions";
const row = (id, tab, address, extra = {}) => ({ id, tab, address, state: "idle", view: null, agent: "claude", ...extra });

function keysCopy({ active = "main", rows = [row("s1", "t1", "a1")], config = parseConfig("{}", "/h"), over = {} } = {}) {
  H.tree = { id: "root", children: [{ id: "work-view", active, children: [{ id: "main" }, { id: "chat" }] }] };
  H.focused = { tab: "t1", terminal: "a1" };
  H.agents = [{ address: "a1", tab: "t1", app: "claude" }];
  H.shared[ROWS] = { boot: NOW, rows };
  return Object.assign(Object.create(Patchbay.prototype), { role: "keys", config, store: null, pids: {}, knownKeys: new Set(),
    keysStart: NOW, keysReady: true, views: new Map(), unsaved: new Map(), opened: new Map(), openingAt: 0, viewTab: undefined, viewAt: 0, viewDebug: null, ...over });
}
const selects = () => H.runs.filter(([name]) => name === "layout.select").map(([, args]) => args.child);

beforeEach(() => resetHost());

test("⌘J from terminal: chat shown at once, not after the sidebar's round trip; VIEW_ACT posted for the sidebar to keep; the chat's focus asked 150 ms later, once it is shown", () => {
  const v = keysCopy();
  const later = [];
  v.keysView({ timer: { after: (ms, f) => later.push([ms, f]) } });
  assert.deepEqual(H.runs, [["layout.select", { stack: "work-view", child: "chat" }]]);
  assert.deepEqual(H.shared[VIEW_ACT], { id: "s1", addr: "a1", view: "chat", at: NOW });
  assert.equal(v.viewTab, "t1");
  assert.equal(v.views.get("s1"), "chat");
  assert.deepEqual(later.map(([ms]) => ms), [150]);
  later[0][1]();
  assert.deepEqual(H.runs.at(-1), ["patchbay-chat.focus", undefined]);
});

test("⌘J from chat always goes back to terminal, agent or not, and does not ask for the focus", () => {
  const v = keysCopy({ active: "chat" });
  const later = [];
  v.keysView({ timer: { after: (ms, f) => later.push([ms, f]) } });
  assert.deepEqual(selects(), ["main"]);
  assert.equal(H.shared[VIEW_ACT].view, "terminal");
  assert.deepEqual(later, []);
  resetHost();
  const gone = keysCopy({ active: "chat", rows: [] });
  H.agents = [];
  gone.keysView({ timer: { after: (ms) => later.push(ms) } });
  assert.deepEqual(selects(), ["main"]);
  assert.deepEqual(H.notified, []);
});

test("⌘J on a tab with no agent: a toast, nothing selected", () => {
  for (const rows of [[], [row("s1", "t1", "a1", { bare: true, agent: "nosuchagent" })]]) {
    resetHost();
    const v = keysCopy({ rows });
    H.agents = [];
    const later = [];
    v.keysView({ timer: { after: (ms) => later.push(ms) } });
    assert.deepEqual(H.runs, []);
    assert.equal(H.shared[VIEW_ACT], undefined);
    assert.deepEqual(later, []);
    assert.deepEqual(H.notified, [{ title: t("en", "view.noAgent"), level: "info", timeout: 2500 }]);
  }
});

test("⌘J before the config is read: no toast for a tab with no agent, since nothing is known yet", () => {
  const v = keysCopy({ rows: [], config: null });
  H.agents = [];
  v.keysView({ timer: { after() {} } });
  assert.deepEqual(H.runs, []);
  assert.deepEqual(H.notified, []);
});

test("⌘J's own act is remembered ahead of the sidebar's rows, kept as unsaved for resendView, and never taken again by this copy", () => {
  const v = keysCopy();
  v.keysView({ timer: { after() {} } });
  assert.deepEqual(v.unsaved.get("s1"), { view: "chat", addr: "a1", at: NOW, tries: 0 });
  assert.equal(v.viewAt, NOW);
  H.runs.length = 0;
  v.viewTick();
  assert.deepEqual(selects(), []);
});

test("viewTick: the same tab still shown, with no act, changes nothing, so a switch the sidebar has not written yet is never undone", () => {
  const v = keysCopy({ over: { viewTab: "t1" } });
  v.views.set("s1", "chat");
  v.viewTick();
  assert.deepEqual(selects(), []);
});

test("viewTick: a bare session of an agent the chat does not read has no chat, so chat shown on it goes to terminal", () => {
  const v = keysCopy({ active: "chat", rows: [row("s1", "t1", "a1", { bare: true, agent: "nosuchagent" })], over: { viewTab: "t1" } });
  H.agents = [{ address: "a1", tab: "t1", app: "nosuchagent" }];
  v.viewTick();
  assert.deepEqual(selects(), ["main"]);
});

test("selectView: a layout without the work-view stack (not the patchbay layout) has nothing to select: false", () => {
  const v = keysCopy();
  H.tree = { id: "root", children: [{ id: "main" }] };
  assert.equal(v.selectView("chat"), false);
  assert.deepEqual(H.runs, []);
  H.tree = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] }] };
  assert.equal(v.selectView("chat"), true);
  assert.deepEqual(H.runs, [], "shown already");
});

test("viewTick: an act for the shown tab selects its view; for another tab only remembers it", () => {
  const rows = [row("s1", "t1", "a1"), row("s2", "t2", "a2")];
  const v = keysCopy({ rows, over: { viewTab: "t1" } });
  H.agents.push({ address: "a2", tab: "t2", app: "claude" });
  H.shared[VIEW_ACT] = { id: "s2", addr: "a2", view: "chat", at: NOW + 1 };
  v.viewTick();
  assert.equal(v.views.get("s2"), "chat", "remembered");
  assert.deepEqual(H.runs, [], "not the shown tab: nothing selected");
  H.shared[VIEW_ACT] = { id: "s1", addr: "a1", view: "chat", at: NOW + 2 };
  v.viewTick();
  assert.equal(v.views.get("s1"), "chat");
  assert.deepEqual(selects(), ["chat"]);
  v.viewTick();
  assert.deepEqual(selects(), ["chat"], "the same act is not taken again");
});

test("viewTick: another tab shown: its remembered view, else the configured default", () => {
  const chatDefault = parseConfig(JSON.stringify({ chat: { defaultView: "chat" } }), "/h");
  const v = keysCopy({ over: { viewTab: "t0" } });
  v.views.set("s1", "chat");
  v.viewTick();
  assert.deepEqual(selects(), ["chat"], "the remembered view");
  assert.equal(v.viewTab, "t1");
  resetHost();
  const d = keysCopy({ config: chatDefault, over: { viewTab: "t0" } });
  d.viewTick();
  assert.deepEqual(selects(), ["chat"], "the default");
  resetHost();
  const e = keysCopy({ active: "chat", over: { viewTab: "t0" } });
  e.viewTick();
  assert.deepEqual(selects(), ["main"], "the default terminal, from chat");
  resetHost();
  const w = keysCopy({ over: { viewTab: "t0", keysReady: false } });
  H.shared[ROWS] = null;
  w.viewTick();
  assert.deepEqual(H.runs, [], "nothing before config and store are read, when no sidebar has listed the sessions");
  assert.equal(w.viewTab, "t0");
});

test("viewTick: chat on a tab whose agent ended goes to terminal, but not while the chat restarts it", () => {
  const v = keysCopy({ active: "chat", rows: [], over: { viewTab: "t1" } });
  H.agents = [];
  H.shared["patchbay.chat.restarting"] = { tab: "t1", until: NOW + 5000 };
  v.viewTick();
  assert.deepEqual(H.runs, [], "the chat restarts its agent");
  H.shared["patchbay.chat.restarting"] = { tab: "t1", until: NOW - 1 };
  v.viewTick();
  assert.deepEqual(selects(), ["main"]);
  resetHost();
  const w = keysCopy({ active: "chat", rows: [], over: { viewTab: "t1" } });
  w.viewTick();
  assert.deepEqual(H.runs, [], "an agent is there though not in the rows, as discovery may lag behind them");
});

test("viewTick: rows are built once per tick, though the act, the shown row and the resend each need them", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1")], over: { viewTab: "t1" } });
  let calls = 0;
  v.keysRows = () => { calls++; return { rows: [row("s1", "t1", "a1")], sessions: null }; };
  v.unsaved.set("s1", { view: "terminal", addr: "a1", at: NOW - 10000, tries: 0 });
  H.shared[VIEW_ACT] = { id: "s1", addr: "a1", view: "chat", at: NOW + 1 };
  v.viewTick();
  assert.ok(calls <= 1, `${calls} calls`);
  assert.equal(calls, 1);
  assert.deepEqual(selects(), ["chat"]);
});

test("viewTick: VIEW_DEBUG only when it changed", () => {
  const v = keysCopy({ over: { viewTab: "t1" } });
  v.viewTick();
  assert.deepEqual(H.shared[DEBUG], { tab: "t1", active: "main", away: `${NOW}:1` });
  const mark = { mark: true };
  H.shared[DEBUG] = mark;
  v.viewTick();
  assert.equal(H.shared[DEBUG], mark, "unchanged: not written again");
  H.focused = { tab: "t2" };
  v.viewTick();
  assert.deepEqual(H.shared[DEBUG], { tab: "t2", active: "main", away: `${NOW}:1` });
  resetHost();
  const other = keysCopy();
  H.tree = null;
  other.viewTick();
  assert.equal(H.shared[DEBUG], undefined, "not the patchbay layout: no debug");
});


test("view: a tab focused before its session row exists is settled again when the row appears", () => {
  const v = keysCopy({ rows: [] });
  v.viewTick();
  assert.deepEqual(selects(), []);
  H.shared[ROWS].rows = [row("s1", "t1", "a1", { view: "chat", program: { coordinator: true } })];
  v.viewTick();
  assert.deepEqual(selects(), ["chat"]);
  H.tree.children[0].active = "chat";
  v.viewTick();
  assert.deepEqual(selects(), ["chat"], "settled only once");
});

test("view: a coordinator row discovered before its pending view waits for that view too", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1", { program: { coordinator: true } })] });
  v.viewTick();
  H.shared[ROWS].rows[0].view = "chat";
  v.viewTick();
  assert.deepEqual(selects(), ["chat"]);
});

test("view: delayed ordinary rows keep their current view, and a manual coordinator choice wins", () => {
  const config = parseConfig('{"chat":{"defaultView":"chat"}}', "/h");
  const ordinary = keysCopy({ rows: [], config });
  ordinary.viewTick();
  H.shared[ROWS].rows = [row("s1", "t1", "a1")];
  ordinary.viewTick();
  assert.deepEqual(selects(), [], "the ordinary late row keeps today's behavior");
  resetHost();
  const coordinator = keysCopy({ rows: [] });
  coordinator.viewTick();
  coordinator.keysView({ timer: { after() {} } });
  H.tree.children[0].active = "chat";
  coordinator.keysView({ timer: { after() {} } });
  H.tree.children[0].active = "main";
  H.shared[ROWS].rows = [row("s1", "t1", "a1", { view: "chat", program: { coordinator: true } })];
  const before = selects();
  coordinator.viewTick();
  assert.deepEqual(selects(), before, "the owner already chose terminal");
});

test("view: the late coordinator's terminal choice overrides the chat default", () => {
  const config = parseConfig('{"chat":{"defaultView":"chat"}}', "/h");
  const v = keysCopy({ rows: [], config });
  v.viewTick();
  H.tree.children[0].active = "chat";
  H.shared[ROWS].rows = [row("s1", "t1", "a1", { view: "terminal", program: { coordinator: true } })];
  v.viewTick();
  assert.deepEqual(selects(), ["main"]);
});

test("each time the chat gives way to a terminal is counted, a return to the same tab too", () => {
  const v = keysCopy({ active: "chat" });
  const show = (active) => { H.tree.children[0].active = active; v.viewTick(); return H.shared[DEBUG].away; };
  assert.deepEqual(["chat", "main", "main", "chat", "main"].map(show), [0, 1, 1, 1, 2].map((n) => `${NOW}:${n}`));
});
