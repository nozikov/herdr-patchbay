import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { repoIndex } from "../lib/tasks.js";
import { epicMark } from "../lib/epic.js";

const { epicAddList } = await import("../ui/epic-add.js");
const { default: Patchbay } = await import("../main.js");

const NOW = new Date(2026, 10, 17, 12, 0).getTime();
const tk = tokens(true);
const tr = (k, p) => t("en", k, p);
const CHECK = "icons/check.svg";
const recorder = () => {
  const ev = [];
  const h = new Proxy({}, { get: (_o, k) => (...a) => ev.push([k, ...a.filter((x) => typeof x === "string")]) });
  return { ev, h };
};
const GH = "github:o/r#5", JR = "jira:AB-9", GH2 = "github:o/r#12";
const FOUND = [{ ref: GH, key: "o/r#5", title: "Loans", url: "u1" }, { ref: GH2, key: "o/r#12", title: "Reports", url: "u2" }];
const input = (value = "") => ({ value: () => value });
const listModel = (over = {}) => ({ open: true, items: FOUND.map((i) => ({ ...i, hue: 200 })), pinned: [GH], loading: false, error: null, bad: false,
  input: input(), focused: false, ...over });
const checksIn = (fn) => {
  reset();
  fn();
  return state.svgs.filter((s) => s.endsWith(CHECK)).length;
};

test("a pinned epic's row carries the check and a quiet title; the other row has no check; a row click picks its ref", () => {
  const { ev, h } = recorder();
  assert.equal(checksIn(() => epicAddList(listModel(), tk, tr, h)), 1);
  assert.ok(state.ids.includes(`pb-epic-add-${GH}`) && state.ids.includes(`pb-epic-add-${GH2}`) && state.ids.includes("pb-epic-add-field"));
  assert.ok(state.calls.some((c) => c[0] === "bg" && c[1] === tk.channel(200)), "the world square of the item");
  assert.equal(checksIn(() => epicAddList(listModel({ pinned: [] }), tk, tr, h)), 0);
  state.clicks[`pb-epic-add-${GH2}`]({}, { stop_propagation() {} });
  assert.deepEqual(ev, [["addPick", GH2]]);
});

test("the list says it is reading, that nothing was found, the error, and after a bad Enter that it does not look like a task", () => {
  const h = recorder().h;
  const texts = (over) => { reset(); epicAddList(listModel(over), tk, tr, h); return state.texts; };
  assert.ok(texts({ loading: true, items: [] }).includes(tr("epic.add.loading")));
  assert.ok(texts({ items: [] }).includes(tr("epic.add.none")));
  assert.ok(texts({ items: [], error: "not connected" }).includes("not connected"));
  assert.ok(!texts({}).includes(tr("epic.add.bad")));
  assert.ok(texts({ bad: true }).includes(tr("epic.add.bad")));
  assert.equal(t("ru", "epic.add.bad"), "Не похоже на задачу");
  assert.equal(t("ru", "epic.add.ph"), "ключ или ссылка");
});

test("an item's world square comes from the world of its repo or its Jira prefix, and none when the config does not know it", () => {
  const config = { worlds: [{ id: "w", name: "W", hue: 120, projects: [{ id: "p", name: "P", folder: "/r/p" }] }] };
  const index = repoIndex(config, { "/r/p": "github.com/o/r" });
  const ctx = { mrs: [], sessions: [{ id: "s", task: "AB-1", projectId: "p" }], config, index };
  assert.equal(epicMark(GH, ctx).hue, 120);
  assert.equal(epicMark("github:x/y#1", ctx).hue, null);
  assert.equal(epicMark(JR, ctx).hue, 120);
  assert.equal(epicMark("jira:ZZ-1", ctx).hue, null);
});

const dir = mkdtempSync(join(tmpdir(), "pb-epicadd-"));
after(() => rmSync(dir, { recursive: true }));
const CONFIG_FILE = join(dir, "data", "patchbay", "config.json");
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }
const pins = () => JSON.parse(readFileSync(CONFIG_FILE, "utf8")).trackers.epics ?? [];
const SNAP = { version: 1, at: NOW, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW } }, issues: [], mrs: [],
  remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: {} };

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify({ language: "en", worlds: [], trackers: { jira: { url: "https://jira.x" }, epics: [GH, JR] } }));
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.tasks.state": { boot: Date.now(), at: SNAP.at, busy: false, sources: { jira: { connected: true, error: null } } } } });
});

async function openWindow() {
  const v = new Patchbay();
  v.asked = [];
  v.tasksEpicListFn = async (config, o) => { v.asked.push([config.trackers.epics, typeof o.sleep]); return { items: FOUND, error: null }; };
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}
const draw = (v) => { reset(); v.render(); };
const click = async (id) => { state.clicks[id]({}, mkcx()); await settle(); };

test("the plus opens the list and asks for the epics once; a row click adds the epic, opens its tab and closes the list; a pinned row only opens its tab", async () => {
  const v = await openWindow();
  assert.ok(!state.ids.includes("pb-epic-add"));
  await click("pb-tasks-add");
  draw(v);
  assert.deepEqual(v.asked, [[[GH, JR], "function"]]);
  assert.ok(state.ids.includes(`pb-epic-add-${GH2}`));
  assert.equal(state.svgs.filter((s) => s.endsWith(CHECK)).length, 1, "only the pinned one carries the check");
  const refreshAt = H.shared["patchbay.tasks.refresh"].at;
  await click(`pb-epic-add-${GH2}`);
  assert.deepEqual(pins(), [GH, JR, GH2]);
  assert.deepEqual(v.config.trackers.epics, [GH, JR, GH2], "the window reads the written list at once");
  assert.ok(H.shared["patchbay.tasks.refresh"].at >= refreshAt && v.tw.askedAt != null, "a refresh is asked");
  assert.equal(v.tw.tab, GH2, "the added epic is the open tab");
  draw(v);
  assert.ok(!state.ids.includes("pb-epic-add"), "the list is closed");
  assert.ok(state.ids.includes(`pb-tasks-view-${GH2}`), "the new epic is a tab");
  await click("pb-tasks-add");
  draw(v);
  await click(`pb-epic-add-${GH}`);
  assert.deepEqual(pins(), [GH, JR, GH2], "a pinned row never unpins");
  assert.equal(v.tw.tab, GH);
  draw(v);
  assert.ok(!state.ids.includes("pb-epic-add"));
});

test("Enter with text that is not a key or link shows the bad line and writes nothing; a key is added, a pinned one stays", async () => {
  const v = await openWindow();
  await click("pb-tasks-add");
  const before = readFileSync(CONFIG_FILE, "utf8");
  v.tw.add.input.set_value("hello there");
  v.tw.add.input.fire("submit", mkcx());
  await settle();
  draw(v);
  assert.ok(state.texts.includes(tr("epic.add.bad")));
  assert.equal(readFileSync(CONFIG_FILE, "utf8"), before);
  v.tw.add.input.fire("change", mkcx());
  draw(v);
  assert.ok(!state.texts.includes(tr("epic.add.bad")), "typing again hides the bad line");
  v.tw.add.input.set_value("https://jira.x/browse/AB-77");
  v.tw.add.input.fire("submit", mkcx());
  await settle();
  assert.deepEqual(pins(), [GH, JR, "jira:AB-77"]);
  v.tw.add.input.set_value("AB-9");
  v.tw.add.input.fire("submit", mkcx());
  await settle();
  assert.deepEqual(pins(), [GH, JR, "jira:AB-77"], "Enter never unpins");
});

test("closing the tab that is open switches to the board and unpins the epic", async () => {
  const v = await openWindow();
  await click(`pb-tasks-view-${GH}`);
  assert.equal(v.tw.tab, GH);
  state.on[`pb-tasks-view-${GH}`].on_hover(true, mkcx());
  draw(v);
  await click(`pb-tasks-view-${GH}-close`);
  assert.equal(v.tw.tab, "board");
  assert.deepEqual(pins(), [JR]);
  draw(v);
  assert.ok(!state.ids.includes(`pb-tasks-view-${GH}`));
});

test("Esc closes the list and not the window; a press outside closes it; the press on the plus that closed it does not reopen it", async () => {
  const v = await openWindow();
  await click("pb-tasks-add");
  draw(v);
  state.actions.pb_tasks_find_clear({}, mkcx());
  draw(v);
  assert.ok(!state.ids.includes("pb-epic-add"));
  assert.deepEqual(H.closed, []);
  await click("pb-tasks-add");
  draw(v);
  const at = { x: 300, y: 20 };
  state.on["pb-epic-add"].on_mouse_down_out({ position: at }, mkcx());
  state.mouse["pb-tasks-add"].left({ position: at }, mkcx());
  await click("pb-tasks-add");
  draw(v);
  assert.ok(!state.ids.includes("pb-epic-add"), "the plus press only closed it");
  state.mouse["pb-tasks-add"].left({ position: { x: 300, y: 21 } }, mkcx());
  await click("pb-tasks-add");
  draw(v);
  assert.ok(state.ids.includes("pb-epic-add"), "the next press on the plus opens it");
  assert.equal(v.asked.length, 3, "each of the three openings asks the list once");
});

test("pressing the plus twice at the same point closes the list and then opens it again", async () => {
  const v = await openWindow();
  await click("pb-tasks-add");
  draw(v);
  const at = { x: 300, y: 20 };
  state.on["pb-epic-add"].on_mouse_down_out({ position: at }, mkcx());
  state.mouse["pb-tasks-add"].left({ position: at }, mkcx());
  await click("pb-tasks-add");
  draw(v);
  assert.ok(!state.ids.includes("pb-epic-add"), "the first press closes it");
  state.mouse["pb-tasks-add"].left({ position: at }, mkcx());
  await click("pb-tasks-add");
  draw(v);
  assert.ok(state.ids.includes("pb-epic-add"), "the second press at the same pixel opens it");
});

test("a config write that fails shows its error in the list and pins nothing", async () => {
  const v = await openWindow();
  await click("pb-tasks-add");
  draw(v);
  const before = readFileSync(CONFIG_FILE, "utf8");
  H.failWrites = 10;
  await click(`pb-epic-add-${GH2}`);
  draw(v);
  assert.equal(readFileSync(CONFIG_FILE, "utf8"), before);
  assert.ok(v.tw.add.error);
  assert.ok(state.texts.includes(String(v.tw.add.error)), "the error line is drawn");
  assert.ok(!state.ids.includes(`pb-tasks-view-${GH2}`));
});
