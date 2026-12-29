import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { tasksHead } = await import("../ui/tasks-head.js");
const { tasksView } = await import("../ui/tasks.js");
const { default: Patchbay } = await import("../main.js");

const NOW = new Date(2026, 10, 11, 12, 0).getTime();
const tk = tokens(true);
const cx = { stop_propagation() {}, notify() {} };
const OK = { jira: { connected: true, error: null }, gitlab: { connected: true, error: null }, github: { connected: false, error: null } };
const BOARD = { since: null, summary: {}, searching: false, columns: [] };
const BOARD_TAB = { id: "board", label: "Board" };
const EPIC_TAB = { id: "github:o/r#5", label: "Loans", count: "1/3", closable: true };
const recorder = () => {
  const ev = [];
  const rec = (name) => (...a) => ev.push([name, ...a.filter((x) => typeof x !== "object" || x === null)]);
  const h = new Proxy({}, { get: (_o, k) => rec(k) });
  return { ev, h };
};
const model = (over = {}) => ({ lang: "en", now: NOW, board: BOARD, state: { sources: OK, busy: false, at: NOW }, updated: NOW - 60000, busy: false,
  tabs: [BOARD_TAB, EPIC_TAB], tab: "board", tabOver: null, find: { input: { value: () => "" }, query: "", focused: false },
  bar: { kind: "board", since: "Since yesterday", worlds: [{ id: "sh", name: "Ashdown" }], world: null }, ...over });
const lineHeights = () => state.calls.filter((c) => c[0] === "h").map((c) => c[1]);
const tr = (k, p) => t("en", k, p);

test("the head is two lines: the tabs line of board.head, the bar of size.head under it", () => {
  reset();
  tasksHead(model(), tk, tr, recorder().h);
  const hs = lineHeights();
  assert.equal(hs[0], tk.board.head);
  assert.ok(hs.includes(tk.size.head));
  assert.ok(hs.indexOf(tk.size.head) > 0);
  for (const id of ["pb-tasks-view-board", "pb-tasks-view-github:o/r#5", "pb-tasks-add", "pb-tasks-refresh", "pb-tasks-x"]) assert.ok(state.ids.includes(id), id);
  assert.ok(state.texts.includes(t("en", "tasks.updated", { time: "11:59" })));
  assert.ok(state.texts.includes("1/3"));
  assert.ok(state.ids.indexOf("pb-tasks-add") < state.ids.indexOf("pb-tasks-refresh"), "the plus follows the tabs, the status and refresh are at the right");
});

test("the board bar keeps the find field first, then the since line and the worlds", () => {
  reset();
  tasksHead(model(), tk, tr, recorder().h);
  const at = (id) => state.ids.indexOf(id);
  assert.ok(at("pb-tasks-find") >= 0 && at("pb-tasks-find") < at("pb-tasks-since") && at("pb-tasks-since") < at("pb-tasks-world-all"));
  assert.ok(state.texts.includes("Since yesterday"));
  assert.ok(state.ids.includes("pb-tasks-world-sh"));
});

test("a tab click picks the tab; the close mark of a closable tab under the pointer calls closeTab and not tab; the plus calls add", () => {
  const { ev, h } = recorder();
  reset();
  tasksHead(model({ tabOver: EPIC_TAB.id }), tk, tr, h);
  state.clicks[`pb-tasks-view-${EPIC_TAB.id}-close`]({}, cx);
  assert.deepEqual(ev, [["closeTab", EPIC_TAB.id]]);
  state.clicks["pb-tasks-view-board"]({}, cx);
  state.clicks["pb-tasks-add"]({}, cx);
  state.on[`pb-tasks-view-${EPIC_TAB.id}`].on_hover(false, cx);
  assert.deepEqual(ev.slice(1), [["tab", "board"], ["add"], ["tabOver", EPIC_TAB.id, false]]);
  assert.equal(state.on["pb-tasks-view-board"], undefined, "the board tab has no close mark to show");
});

test("the epic bar: world square, key, title, done of all and the browser icon", () => {
  const { ev, h } = recorder();
  reset();
  tasksHead(model({ tab: EPIC_TAB.id, bar: { kind: "epic", hue: 200, key: "o/r#5", title: "Loans rework", done: 1, all: 3, url: "https://x" } }), tk, tr, h);
  for (const s of ["o/r#5", "Loans rework", t("en", "epic.doneOf", { done: 1, all: 3 })]) assert.ok(state.texts.includes(s), s);
  assert.ok(state.ids.includes("pb-tasks-find"));
  assert.ok(state.calls.some((c) => c[0] === "bg" && c[1] === tk.channel(200)));
  state.clicks["pb-tasks-epic-url"]({}, cx);
  assert.deepEqual(ev, [["epicUrl"]]);
  reset();
  tasksHead(model({ tab: EPIC_TAB.id, bar: { kind: "epic", hue: null, key: "AB-9", title: "", done: null, all: null, url: null } }), tk, tr, h);
  assert.ok(state.texts.includes("AB-9"));
  assert.ok(!state.ids.includes("pb-tasks-epic-url"));
  assert.ok(!state.texts.some((s) => s.includes(" of ")), "no count before the first read");
});

test("with no pinned epics the tabs are only Board and the plus", () => {
  reset();
  const { tabs, ...rest } = model();
  assert.ok(tabs);
  tasksView({ ...rest, worlds: [] }, tk, (k, p) => t("ru", k, p), recorder().h);
  assert.deepEqual(state.ids.filter((id) => id.startsWith("pb-tasks-view-")), ["pb-tasks-view-board"]);
  assert.ok(state.texts.includes(t("ru", "tasks.tab.board")));
  assert.equal(t("ru", "tasks.tab.board"), "Доска");
  assert.ok(state.ids.includes("pb-tasks-add"));
  assert.equal(t("ru", "epic.doneOf", { done: 2, all: 5 }), "готово 2 из 5");
  assert.equal(t("en", "epic.doneOf", { done: 2, all: 5 }), "2 of 5 done");
});

test("under an epic tab not read yet the body is the epic's reading line, not the board columns", () => {
  reset();
  tasksView(model({ tab: EPIC_TAB.id, board: { ...BOARD, columns: [{ id: "todo", cards: [], count: 0, more: {} }] },
    bar: { kind: "epic", hue: null, key: "o/r#5", title: "", done: null, all: null, url: null } }), tk, tr, recorder().h);
  assert.ok(state.texts.includes(t("en", "epic.loading")));
  assert.ok(!state.texts.includes(t("en", "tasks.loading")));
  assert.ok(!state.ids.includes("pb-tasks-col-todo"));
});

const dir = mkdtempSync(join(tmpdir(), "pb-taskshead-"));
after(() => rmSync(dir, { recursive: true }));
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }
const GH = "github:o/r#5", JR = "jira:AB-9";
const EPIC = { ref: GH, source: "github", key: "o/r#5", title: "[Q4] Epic: Loans rework (phase 2)", url: "https://github.com/o/r/issues/5", at: NOW, error: null,
  items: [{ key: "o/r#6", repo: "o/r", title: "a", url: "u", done: true, deps: [] }, { key: "o/r#7", repo: "o/r", title: "b", url: "u", done: false, deps: [] },
    { key: "o/r#8", repo: "o/r", title: "c", url: "u", done: false, deps: [] }] };
const config = (epics) => ({ language: "en", worlds: [], trackers: { jira: { url: "https://jira.x" }, epics } });
const writeConfig = (epics) => writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify(config(epics)));
const SNAP = { version: 1, at: NOW, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW } }, issues: [{ source: "jira", key: "AB-1", title: "T",
  status: "In Progress", type: "Task", updatedAt: NOW, url: "u" }], mrs: [], remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] },
  epics: { [GH]: EPIC } };

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeConfig([GH, JR]);
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.tasks.state": { boot: Date.now(), at: SNAP.at, busy: false, sources: { jira: { connected: true, error: null } } } } });
});
async function openWindow() {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}

test("the window opens on Board; pinned epics are tabs named short with done/all, one not read yet by its key; a tab click switches the view", async () => {
  const v = await openWindow();
  assert.equal(v.tw.tab, "board");
  assert.deepEqual(state.ids.filter((id) => id.startsWith("pb-tasks-view-") && !id.endsWith("-close")),
    ["pb-tasks-view-board", "pb-tasks-view-sessions", `pb-tasks-view-${GH}`, `pb-tasks-view-${JR}`]);
  for (const s of ["Board", "Loans rework", "1/3", "AB-9"]) assert.ok(state.texts.includes(s), s);
  state.clicks[`pb-tasks-view-${GH}`]({}, mkcx());
  assert.equal(v.tw.tab, GH);
  reset(); v.render();
  assert.ok(state.texts.includes(t("en", "epic.doneOf", { done: 1, all: 3 })));
  assert.ok(state.texts.includes("Loans rework (phase 2)"));
  assert.ok(state.ids.includes("pb-epic-left") && !state.texts.includes(t("en", "tasks.loading")), "the epic view replaces the reading line");
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  state.clicks["pb-tasks-epic-url"]({}, mkcx());
  await settle();
  assert.deepEqual(H.execs.at(-1), ["open", [EPIC.url]]);
  state.on[`pb-tasks-view-${GH}`].on_hover(true, mkcx());
  reset(); v.render();
  assert.ok(state.ids.includes(`pb-tasks-view-${GH}-close`), "the hovered epic tab shows its close mark");
});

test("an open epic that is no longer pinned falls back to Board", async () => {
  const v = await openWindow();
  state.clicks[`pb-tasks-view-${GH}`]({}, mkcx());
  v.config = { ...v.config, trackers: { ...v.config.trackers, epics: [JR] } };
  reset(); v.render();
  assert.equal(v.tw.tab, "board");
  assert.ok(!state.ids.includes(`pb-tasks-view-${GH}`));
});
