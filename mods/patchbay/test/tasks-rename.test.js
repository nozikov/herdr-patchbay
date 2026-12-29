import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");

const NOW = new Date(2026, 10, 17, 12, 0).getTime();
const dir = mkdtempSync(join(tmpdir(), "pb-tabrename-"));
after(() => rmSync(dir, { recursive: true }));
const CONFIG_FILE = join(dir, "data", "patchbay", "config.json");
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }
const GH = "github:o/r#5", JR = "jira:AB-9";
const TAB = `pb-tasks-view-${GH}`;
const AUTO = "Loans rework";
const EPIC = { ref: GH, source: "github", key: "o/r#5", title: "[Q4] Epic: Loans rework (phase 2)", url: "https://github.com/o/r/issues/5", at: NOW, error: null,
  items: [{ key: "o/r#6", repo: "o/r", title: "a", url: "u", done: true, deps: [] }, { key: "o/r#7", repo: "o/r", title: "b", url: "u", done: false, deps: [] }] };
const SNAP = { version: 1, at: NOW, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW } }, issues: [], mrs: [],
  remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: { [GH]: EPIC } };
const trackers = () => JSON.parse(readFileSync(CONFIG_FILE, "utf8")).trackers;
const writeConfig = (extra = {}) => writeFileSync(CONFIG_FILE, JSON.stringify({ language: "en", worlds: [],
  trackers: { jira: { url: "https://jira.x" }, epics: [GH, JR], ...extra } }));

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeConfig();
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.tasks.state": { boot: Date.now(), at: SNAP.at, busy: false, sources: { jira: { connected: true, error: null } } } } });
});

async function openWindow() {
  const v = new Patchbay();
  v.tasksEpicListFn = async () => ({ items: [], error: null });
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}
const draw = (v) => { reset(); v.render(); };
const press = async (v, id, count) => { state.clicks[id]({ click_count: count }, mkcx()); await settle(); draw(v); };
const doubleClick = async (v, id) => { await press(v, id, 1); await press(v, id, 2); };
const enter = async (v, text) => { v.tw.rename.state.set_value(text); v.tw.rename.state.fire("submit", mkcx()); await settle(); draw(v); };
const esc = (v) => { state.actions.pb_tasks_find_clear({}, mkcx()); draw(v); };

test("a single click only switches the tab; the double click turns the open tab's name into a field with the name selected and focused, without count or close mark", async () => {
  const v = await openWindow();
  await press(v, TAB, 1);
  assert.equal(v.tw.tab, GH);
  assert.equal(v.tw.rename, null, "a single click does not start a rename");
  assert.ok(state.texts.includes(AUTO));
  await press(v, TAB, 2);
  const ed = v.tw.rename;
  assert.equal(ed.ref, GH);
  assert.equal(ed.state.value(), AUTO);
  assert.deepEqual(ed.state.selected, { start: 0, end: AUTO.length });
  assert.ok(ed.state.focusAsked > 0);
  assert.ok(!state.texts.includes(AUTO) && !state.texts.includes("1/2"), "the name and the count give way to the field");
  assert.ok(!state.ids.includes(`${TAB}-close`));
  assert.ok(state.texts.includes("Loans rework (phase 2)"), "the second line keeps the tracker's title");
});

test("a double click on Board starts no rename", async () => {
  const v = await openWindow();
  await doubleClick(v, "pb-tasks-view-board");
  assert.equal(v.tw.rename, null);
});

test("Enter saves a trimmed own name that only the tab shows; an empty name or the automatic one removes it", async () => {
  const v = await openWindow();
  await doubleClick(v, TAB);
  await enter(v, "  Holds  ");
  assert.equal(v.tw.rename, null);
  assert.deepEqual(trackers().epicNames, { [GH]: "Holds" });
  assert.deepEqual(trackers().epics, [GH, JR]);
  assert.ok(state.texts.includes("Holds") && state.texts.includes("1/2"), "the own name with the count");
  assert.ok(state.texts.includes("Loans rework (phase 2)") && !state.texts.includes(AUTO), "the head's title is still the tracker's");
  await press(v, TAB, 2);
  assert.equal(v.tw.rename.state.value(), "Holds", "the field starts with the own name");
  await enter(v, "   ");
  assert.equal(trackers().epicNames?.[GH], undefined);
  assert.ok(state.texts.includes(AUTO));
  await press(v, TAB, 2);
  await enter(v, AUTO);
  assert.equal(trackers().epicNames?.[GH], undefined, "the automatic name is no own name");
});

test("Esc cancels the rename first and leaves the window and the open list; the next Esc closes the list", async () => {
  const v = await openWindow();
  const before = readFileSync(CONFIG_FILE, "utf8");
  state.clicks["pb-tasks-add"]({}, mkcx());
  await settle();
  await doubleClick(v, TAB);
  v.tw.rename.state.set_value("Other");
  esc(v);
  assert.equal(v.tw.rename, null);
  assert.ok(state.ids.includes("pb-epic-add"), "the list stays open");
  assert.deepEqual(H.closed, []);
  assert.ok(state.texts.includes(AUTO));
  esc(v);
  assert.ok(!state.ids.includes("pb-epic-add"));
  assert.deepEqual(H.closed, []);
  await settle();
  assert.equal(readFileSync(CONFIG_FILE, "utf8"), before);
});

test("leaving the field cancels; a blur before the field got the keyboard does not", async () => {
  const v = await openWindow();
  const before = readFileSync(CONFIG_FILE, "utf8");
  await doubleClick(v, TAB);
  const ed = v.tw.rename;
  ed.state.set_value("Other");
  ed.state.fire("blur", mkcx());
  assert.equal(v.tw.rename, ed);
  ed.state.fire("focus", mkcx());
  ed.state.fire("blur", mkcx());
  await settle();
  assert.equal(v.tw.rename, null);
  draw(v);
  assert.ok(state.texts.includes(AUTO));
  assert.equal(readFileSync(CONFIG_FILE, "utf8"), before);
});

test("an own name shows on the tab from the config; removing the epic by its close mark removes its name too", async () => {
  writeConfig({ epicNames: { [GH]: "Holds", [JR]: "Jira one" } });
  const v = await openWindow();
  assert.ok(state.texts.includes("Holds") && state.texts.includes("Jira one"), "an epic not read yet shows its own name too");
  state.on[TAB].on_hover(true, mkcx());
  draw(v);
  state.clicks[`${TAB}-close`]({}, mkcx());
  await settle();
  assert.deepEqual(trackers().epics, [JR]);
  assert.deepEqual(trackers().epicNames, { [JR]: "Jira one" });
});
