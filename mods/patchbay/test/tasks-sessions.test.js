import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { sessionRows } from "../lib/jump.js";
import { sessionCards, sessionsWorlds, SESSIONS_TAB } from "../lib/parked.js";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.now();
const H1 = 3600000;
const GH = "github:o/r#5";
const WORLDS = [{ id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", folder: "/w/patrons" }] },
  { id: "home", name: "Home", hue: 120, projects: [{ id: "notes", name: "notes", folder: "/w/notes" }] }];
const TRACKED = { language: "en", worlds: WORLDS, trackers: { jira: { url: "https://jira.x" }, epics: [GH] } };
const BARE = { language: "en", worlds: WORLDS };
const SOURCES_OK = { jira: { connected: true, error: null }, gitlab: { connected: false, error: null }, github: { connected: false, error: null } };
const SNAP = { version: 1, at: NOW - 60000, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW - 60000 } },
  issues: [{ source: "jira", key: "AB-1", title: "Doing one", status: "In Progress", type: "Task", updatedAt: NOW - H1, url: "https://jira.x/i" }],
  mrs: [], remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: {} };
const PARKED = { at: NOW - 2 * H1, reason: "waiting for the backend team" };
const LIVE = [
  { id: "s1", tab: "tab1", name: "Fix the login", state: "working", projectId: "patrons", worldId: "sh", lastAt: NOW - 1000 },
  { id: "s2", tab: "tab2", name: "Ask about limits", state: "waiting", projectId: "patrons", worldId: "sh", lastAt: NOW - H1 },
  { id: "s3", tab: "tab3", name: "Parked on backend", state: "idle", projectId: "notes", worldId: "home", task: "AB-1", parked: PARKED, lastAt: NOW - 3 * H1 },
  { id: "s4", name: "Old idea", state: "sleeping", lastAt: NOW - 30 * H1 },
];
const CARDS = sessionCards(LIVE, parseConfig(JSON.stringify(BARE), "/h"), (k, p) => t("en", k, p));

const dir = mkdtempSync(join(tmpdir(), "pb-taskss-"));
after(() => rmSync(dir, { recursive: true }));
const DATA = join(dir, "data", "patchbay");
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }

function setUp({ config = TRACKED, snap = SNAP, sources = SOURCES_OK, board = { boot: Date.now(), cards: CARDS } } = {}) {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(DATA, { recursive: true });
  writeFileSync(join(DATA, "config.json"), JSON.stringify(config));
  if (snap) writeFileSync(join(DATA, "tasks.json"), JSON.stringify(snap));
  const rows = sessionRows(LIVE, [], parseConfig(JSON.stringify(config), "/h"));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.sessions": { boot: Date.now(), rows },
      ...(sources ? { "patchbay.tasks.state": { boot: Date.now(), at: NOW - 60000, busy: false, sources, badge: 0 } } : {}),
      ...(board ? { "patchbay.sessions.board": board } : {}) } });
}
beforeEach(() => setUp());

async function openWindow() {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}
function onSessions(v) {
  state.clicks["pb-tasks-view-sessions"]({}, mkcx());
  reset(); v.render();
}
const redraw = (v) => { reset(); v.render(); };
const cardIds = () => state.ids.filter((id) => id.startsWith("pb-sessions-card-"));

test("a session row carries the owner's block, and the task board card of that session carries it with its reason", async () => {
  const rows = sessionRows(LIVE, [], parseConfig(JSON.stringify(TRACKED), "/h"));
  assert.deepEqual(rows.find((r) => r.id === "s3").parked, PARKED);
  assert.ok(!("parked" in rows.find((r) => r.id === "s1")), "an unblocked row gets no parked field");
  const v = await openWindow();
  assert.deepEqual(v.tasksSessions().find((s) => s.id === "s3").parked, PARKED);
  assert.ok(state.ids.includes("pb-tasks-card-issue:AB-1"));
  assert.ok(state.texts.some((x) => x.startsWith(PARKED.reason)), "the task card shows the block's reason");
});

test("the tabs run board, sessions, then the epics; Sessions has no close mark and no rename", async () => {
  const v = await openWindow();
  assert.deepEqual(v.tasksViewTabs("en").tabs.map((x) => x.id), ["board", "sessions", GH]);
  const tab = v.tasksViewTabs("en").tabs[1];
  assert.equal(tab.label, t("en", "tasks.tab.sessions"));
  assert.ok(!tab.closable, "not closable");
  assert.ok(!state.ids.includes("pb-tasks-view-sessions-close"), "no close mark");
  assert.equal(v.tasksTabNames("sessions"), null, "nothing to rename");
  onSessions(v);
  assert.equal(v.tw.tab, "sessions", "the chosen tab stays chosen on the next render");
  redraw(v);
  assert.equal(v.tw.tab, "sessions");
  for (const k of ["working", "mine", "others", "idle"]) assert.ok(state.texts.includes(t("en", `sessions.col.${k}`)), k);
});

test("with no tracker connected and no snapshot the Sessions tab draws the stacks; the Board tab still asks to connect", async () => {
  setUp({ config: BARE, snap: null, sources: null });
  const v = await openWindow();
  assert.ok(state.texts.includes(t("en", "tasks.connect.jira")), "the board asks to connect");
  onSessions(v);
  for (const k of ["working", "mine", "others", "idle"]) assert.ok(state.texts.includes(t("en", `sessions.col.${k}`)), k);
  assert.ok(!state.texts.includes(t("en", "tasks.connect.jira")), "no connect lines on Sessions");
  assert.ok(cardIds().includes("pb-sessions-card-s3"));
  state.clicks["pb-tasks-view-board"]({}, mkcx());
  redraw(v);
  assert.ok(state.texts.includes(t("en", "tasks.connect.jira")));
});

test("a double click goes to the card's session by its id and tab and closes the window; a single click only opens its pane", async () => {
  const v = await openWindow();
  onSessions(v);
  state.clicks["pb-sessions-card-s2"]({ click_count: 1 }, mkcx());
  assert.deepEqual([H.runs, H.closed], [[], []], "a single click neither jumps nor closes");
  redraw(v);
  state.clicks["pb-sessions-card-s2"]({ click_count: 2 }, mkcx());
  assert.deepEqual(H.runs, [["tab.select", { id: "tab2" }]]);
  assert.deepEqual(H.closed, ["ov1"]);
});

test("no agent: N unfolds the inactive stack and the same line folds it back", async () => {
  const v = await openWindow();
  onSessions(v);
  assert.ok(!cardIds().includes("pb-sessions-card-s4"), "the sleeping session is folded");
  assert.ok(state.texts.includes(t("en", "sessions.more.asleep", { n: 1 })));
  state.clicks["pb-sessions-more-idle"]({}, mkcx());
  redraw(v);
  assert.ok(cardIds().includes("pb-sessions-card-s4"), "unfolded");
  assert.ok(state.texts.includes(t("en", "tasks.more.less")));
  assert.ok(!v.tw.expanded.has("idle"), "the task board's folds are its own");
  state.clicks["pb-sessions-more-idle"]({}, mkcx());
  redraw(v);
  assert.ok(!cardIds().includes("pb-sessions-card-s4"), "folded again");
});

test("a board from another boot, or a value without cards, gives an empty board instead of a crash", async () => {
  for (const board of [{ boot: Date.now() - H1, cards: CARDS }, { boot: Date.now() }, null]) {
    setUp({ board, sources: null, snap: null, config: BARE });
    H.props = { ...H.props, boot: Date.now() };
    const v = await openWindow();
    onSessions(v);
    assert.deepEqual(cardIds(), [], JSON.stringify(board));
    assert.ok(state.texts.includes(t("en", "sessions.col.working")));
  }
});

test("the world filter lists every world of the settings plus Other when a card has no world, and a pick stays", async () => {
  const v = await openWindow();
  onSessions(v);
  for (const id of ["all", "sh", "home", "other"]) assert.ok(state.ids.includes(`pb-tasks-world-${id}`), id);
  state.clicks["pb-tasks-world-home"]({}, mkcx());
  redraw(v);
  assert.deepEqual(cardIds(), ["pb-sessions-card-s3"], "only the Home world's session");
  redraw(v);
  assert.deepEqual(cardIds(), ["pb-sessions-card-s3"], "the pick survives a render");
  setUp({ board: { boot: Date.now(), cards: CARDS.filter((c) => c.worldId !== "other") } });
  const w = await openWindow();
  onSessions(w);
  assert.ok(!state.ids.includes("pb-tasks-world-other"), "no card without a world: no Other");
});

test("the Sessions tab's find field says Find a session and filters the cards; Escape clears it", async () => {
  const v = await openWindow();
  onSessions(v);
  const field = v.tasksFindField();
  assert.equal(field.placeholder, t("en", "sessions.find.ph"));
  assert.equal(v.tw.find.placeholder, t("en", "tasks.find.ph"), "the board keeps its own");
  field.set_value("backend");
  redraw(v);
  assert.deepEqual(cardIds(), ["pb-sessions-card-s3"]);
  v.tasksFindEscape(mkcx());
  assert.equal(field.value(), "");
  assert.deepEqual(H.closed, [], "the first Escape only clears");
});

test("the worlds of the Sessions tab: every world of the settings, then Other only when a card has no world", () => {
  const config = parseConfig(JSON.stringify(BARE), "/h");
  const tr = (k, p) => t("en", k, p);
  assert.deepEqual(sessionsWorlds(config, CARDS, tr), [{ id: "sh", name: "Ashdown" }, { id: "home", name: "Home" }, { id: "other", name: t("en", "sidebar.other") }]);
  assert.deepEqual(sessionsWorlds(config, CARDS.filter((c) => c.worldId !== "other"), tr).map((w) => w.id), ["sh", "home"]);
  assert.equal(SESSIONS_TAB, "sessions");
});

test("switching tabs focuses the other tab's find field; Cmd-F on Sessions focuses the Sessions field; each field keeps its own focus mark", async () => {
  const v = await openWindow();
  const asked = v.tw.sessionsFind.focusAsked;
  onSessions(v);
  assert.equal(v.tw.sessionsFind.focusAsked, asked + 1, "the tab switch focused the Sessions field");
  const board = v.tw.find.focusAsked;
  state.actions.pb_tasks_find({}, mkcx());
  assert.equal(v.tw.sessionsFind.focusAsked, asked + 2, "Cmd-F focuses the Sessions field");
  assert.equal(v.tw.find.focusAsked, board, "not the board's");
  v.tw.sessionsFind.fire("focus", mkcx());
  v.tw.find.fire("blur", mkcx());
  redraw(v);
  assert.equal(v.tasksFindModel().focused, true, "a late blur of the board field leaves the Sessions field marked");
  state.clicks["pb-tasks-view-board"]({}, mkcx());
  assert.equal(v.tw.find.focusAsked, board + 1, "back on Board: the board field is focused");
});

test("a blocked session whose task changed in the tracker snapshot after the block says so on its card; an unchanged one shows its reason", async () => {
  const v = await openWindow();
  onSessions(v);
  assert.ok(state.texts.includes(t("en", "sessions.news", { what: "AB-1" })), "AB-1 was updated an hour after the block");
  setUp({ snap: { ...SNAP, issues: SNAP.issues.map((i) => ({ ...i, updatedAt: NOW - 3 * H1 })) } });
  const quiet = await openWindow();
  onSessions(quiet);
  assert.ok(!state.texts.includes(t("en", "sessions.news", { what: "AB-1" })));
  assert.ok(state.texts.some((x) => String(x).includes(PARKED.reason)));
});
