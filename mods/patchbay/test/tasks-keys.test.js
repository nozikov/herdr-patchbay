import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.now();
const GH = "github:o/r#5";
const CONFIG_JSON = { language: "en", worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", folder: "/w/patrons" }] }],
  trackers: { jira: { url: "https://jira.x" }, epics: [GH] } };
const CONFIG = parseConfig(JSON.stringify(CONFIG_JSON), "/h");
const SNAP = { version: 1, at: NOW - 60000, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW - 60000 } },
  issues: [], mrs: [], remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: {} };
const SHOW = "patchbay.tasks.show";

const dir = mkdtempSync(join(tmpdir(), "pb-taskskeys-"));
after(() => rmSync(dir, { recursive: true }));
const DATA = join(dir, "data", "patchbay");
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }

function setUp(props = {}) {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(DATA, { recursive: true });
  writeFileSync(join(DATA, "config.json"), JSON.stringify(CONFIG_JSON));
  writeFileSync(join(DATA, "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1", opened: NOW - 100, ...props },
    shared: { "patchbay.sessions": { boot: Date.now(), rows: [] },
      "patchbay.tasks.state": { boot: Date.now(), at: NOW - 60000, busy: false, sources: { jira: { connected: true, error: null } }, badge: 0 } } });
}
beforeEach(() => setUp());

async function openWindow() {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}
const keysCopy = () => Object.assign(Object.create(Patchbay.prototype), { tasksId: null, config: CONFIG, tasksOpenAt: 0 });
const press = (v, tab, at = Date.now()) => { H.shared[SHOW] = { tab, at }; v.tasksShowTick(mkcx()); };

test("the Tasks window closed: ⌘⇧K opens it on the board, ⌘⇧J on Sessions", () => {
  const k = keysCopy();
  k.openTasks("board");
  assert.equal(H.opened[0].props.tab, "board");
  assert.equal(typeof H.opened[0].props.opened, "number");
  const j = keysCopy();
  j.openTasks("sessions");
  assert.equal(H.opened[1].props.tab, "sessions");
  assert.deepEqual(H.closed, []);
});

const TAB = "patchbay.tasks.tab";
const openKeys = (tab) => { const k = keysCopy(); k.openTasks(tab); H.shared[TAB] = { id: "ov1", tab, at: Date.now() }; return k; };

test("open, the window says it shows another tab: the key asks it to switch and neither closes nor opens", () => {
  const k = openKeys("board");
  const before = Date.now();
  k.openTasks("sessions");
  assert.equal(H.opened.length, 1);
  assert.deepEqual(H.closed, []);
  assert.equal(H.shared[SHOW].tab, "sessions");
  assert.ok(H.shared[SHOW].at >= before);
  assert.equal(k.tasksId, "ov1");
});

test("open, the window says it shows the key's own tab: the keys copy closes it at once and forgets it; the next press opens on the key's tab", () => {
  const k = openKeys("sessions");
  k.openTasks("sessions");
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(k.tasksId, null);
  assert.equal(H.shared[SHOW], undefined, "no switch asked");
  k.openTasks("board");
  assert.equal(H.opened.length, 2);
  assert.equal(H.opened[1].props.tab, "board", "not the tab it was last on");
});

test("open, nothing published for this window (starting, gone, or a previous window's value): either key closes it as before, and the next press opens", () => {
  for (const shown of [undefined, { id: "ov0", tab: "board", at: Date.now() }]) {
    resetHost();
    const k = keysCopy();
    k.openTasks("board");
    H.shared[TAB] = shown;
    k.openTasks("sessions");
    assert.deepEqual(H.closed, ["ov1"], JSON.stringify(shown));
    assert.equal(H.shared[SHOW], undefined);
    k.openTasks("sessions");
    assert.equal(H.opened.at(-1).props.tab, "sessions");
    assert.equal(H.opened.length, 2);
  }
});

test("a stale open state (the window gone without a word): a switch the window never answered is not asked twice; that press closes and clears, the next opens", () => {
  const k = openKeys("board");
  H.shared[TAB].at = Date.now() - 1000;
  k.openTasks("sessions");
  assert.deepEqual(H.closed, [], "first: a switch is asked");
  k.openTasks("sessions");
  assert.deepEqual(H.closed, ["ov1"], "unanswered: closed and cleared");
  assert.equal(k.tasksId, null);
  k.openTasks("sessions");
  assert.equal(H.opened.length, 2, "the next press opens");
  assert.equal(H.opened[1].props.tab, "sessions");
  const r = keysCopy();
  r.tasksId = "ov9";
  r.tasksOpenAt = 0;
  H.shared["patchbay.tasks.request"] = { at: Date.now() };
  r.tasksRequestTick();
  assert.equal(H.opened.length, 2, "the column's button keeps its old rule: nothing while open");
});

test("opened by ⌘⇧J the window shows Sessions with its find field focused; with no tab, or an unknown one, it shows the board", async () => {
  setUp({ tab: "sessions" });
  const v = await openWindow();
  assert.equal(v.tw.tab, "sessions");
  assert.ok(v.tw.sessionsFind.focusAsked > 0, "the Sessions field");
  assert.equal(v.tw.find.focusAsked, 0, "not the board's");
  for (const tab of [undefined, GH, "nonsense"]) {
    setUp({ tab });
    const w = await openWindow();
    assert.equal(w.tw.tab, "board", String(tab));
    assert.ok(w.tw.find.focusAsked > 0);
  }
});

test("open on the board, ⌘⇧J: Sessions is shown through the tab click's path, the window stays, the Sessions field is focused; once only", async () => {
  const v = await openWindow();
  const asked = v.tw.sessionsFind.focusAsked;
  press(v, "sessions");
  assert.equal(v.tw.tab, "sessions");
  assert.deepEqual(H.closed, []);
  assert.equal(v.tw.sessionsFind.focusAsked, asked + 1);
  v.tw.tab = "board";
  v.tasksShowTick(mkcx());
  assert.equal(v.tw.tab, "board", "the same stamp is applied once");
});

test("open on Sessions, ⌘⇧K shows the board; ⌘⇧J, the key of the shown tab, closes the window", async () => {
  setUp({ tab: "sessions" });
  const v = await openWindow();
  const board = v.tw.find.focusAsked;
  press(v, "board");
  assert.equal(v.tw.tab, "board");
  assert.equal(v.tw.find.focusAsked, board + 1);
  assert.deepEqual(H.closed, []);
  press(v, "sessions", Date.now() + 1);
  assert.equal(v.tw.tab, "sessions");
  press(v, "sessions", Date.now() + 2);
  assert.equal(v.tw.tab, "sessions", "a request for the shown tab does nothing: the keys copy closes the window");
  assert.deepEqual(H.closed, []);
});

test("the window publishes its tab with its overlay id: on opening, on a tab click and on a key switch", async () => {
  setUp({ tab: "sessions" });
  const v = await openWindow();
  assert.deepEqual({ ...H.shared[TAB], at: 0 }, { id: "ov1", tab: "sessions", at: 0 });
  state.clicks["pb-tasks-view-board"]({}, mkcx());
  assert.equal(H.shared[TAB].tab, "board", "a click");
  press(v, "sessions");
  assert.equal(H.shared[TAB].tab, "sessions", "a key switch");
});

test("from a keys-copy press to the switched tab through the window's own tick", async () => {
  const ticks = [];
  const v = new Patchbay();
  v.init({}, { ...mkcx(), timer: { every: (_ms, f) => ticks.push(f), after() {} } });
  await settle();
  const k = keysCopy();
  k.tasksId = "ov1";
  k.openTasks("sessions");
  assert.equal(H.shared[SHOW].tab, "sessions");
  for (const f of ticks) f(mkcx());
  await settle();
  assert.equal(v.tw.tab, "sessions");
  assert.equal(H.shared[TAB].tab, "sessions");
  assert.deepEqual(H.closed, []);
});

test("open on an epic tab, either key shows its own tab and keeps the window", async () => {
  for (const tab of ["board", "sessions"]) {
    setUp();
    const v = await openWindow();
    v.tasksTabHandlers().tab(GH, mkcx());
    assert.equal(v.tw.tab, GH);
    press(v, tab);
    assert.equal(v.tw.tab, tab);
    assert.deepEqual(H.closed, [], tab);
  }
});

test("a show request from before the window opened, or older than LATE, or naming no known tab, is not acted on", async () => {
  H.shared[SHOW] = { tab: "sessions", at: NOW - 200 };
  const v = await openWindow();
  v.tasksShowTick(mkcx());
  assert.equal(v.tw.tab, "board", "from before the opening");
  press(v, "sessions", Date.now() - 2500);
  assert.equal(v.tw.tab, "board", "too old");
  press(v, "nonsense", Date.now() + 1);
  assert.equal(v.tw.tab, "board");
  assert.deepEqual(H.closed, []);
});

test("a render writes no shared value: the tab is published by the handler that changes it, and an epic gone from the settings falls back to the board, published by the next tick", async () => {
  const ticks = [];
  const v = new Patchbay();
  v.init({}, { ...mkcx(), timer: { every: (_ms, f) => ticks.push(f), after() {} } });
  await settle();
  v.tasksTabHandlers().tab(GH, mkcx());
  assert.equal(H.shared[TAB].tab, GH, "the click published it");
  const writes = () => H.events.filter((e) => e[0] === "shared").length;
  const before = writes();
  reset(); v.render();
  assert.equal(writes(), before, "nothing written by the render");
  v.config.trackers.epics = [];
  reset(); v.render();
  assert.equal(v.tw.tab, "board");
  assert.equal(writes(), before, "the fallback is not published from render");
  assert.equal(H.shared[TAB].tab, GH);
  for (const f of ticks) f(mkcx());
  await settle();
  assert.equal(H.shared[TAB].tab, "board", "the tick published it");
});

test("adding or showing an epic and closing the shown epic tab publish the tab at once", async () => {
  const v = await openWindow();
  await v.tasksAddShow(GH, mkcx());
  assert.equal(H.shared[TAB].tab, GH);
  v.tasksAddHandlers().closeTab(GH, mkcx());
  assert.equal(H.shared[TAB].tab, "board");
  await settle();
});

test("a Tasks request from Search everywhere carries a card: the window opens with it, and an open window is opened again at it", () => {
  const r = keysCopy();
  H.shared["patchbay.tasks.request"] = { at: Date.now(), card: "issue:AB-2040", key: "AB-2040" };
  r.tasksRequestTick();
  assert.equal(H.opened[0].props.card, "issue:AB-2040");
  assert.equal(H.opened[0].props.tab, "board");
  H.shared["patchbay.tasks.request"] = { at: Date.now() + 1, card: "issue:AB-1" };
  r.tasksRequestTick();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.opened[1].props.card, "issue:AB-1");
});
