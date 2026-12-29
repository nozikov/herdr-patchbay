import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, InputState, VirtualListScrollHandle, clickCx } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { TABS } from "../lib/find.js";

const { findView, KEY_CONTEXT, FIND_TAB_NEXT, FIND_TAB_PREV, FIND_ESCAPE } = await import("../ui/find.js");
const { findHeight, FIND_WIDTH } = await import("../roles/shared.js");
const tk = tokens(true);
const LANG = "ru";

const session = { id: "s1", kind: "sessions", title: "Fix login", state: "waiting", glyph: null, meta: "patrons", hue: 305, where: "~/w/patrons" };
const history = { id: "h1", kind: "history", title: "Old talk", meta: "вчера · patrons", hue: null, where: "patrons · вчера" };
const file = { id: "/w/patrons/src/App.java", kind: "files", title: "App.java", dir: "src/main", meta: "patrons", hue: 305, where: "~/w/patrons/src/main/App.java" };
const ROWS = [session, history, file];

function draw(items = ROWS, over = {}, handlers = {}) {
  reset();
  const ui = { tab: "all", wide: false, input: InputState.new({}), scroll: VirtualListScrollHandle.new(), current: items[0]?.id ?? null,
    selected: items[0] ?? null, empty: t(LANG, "find.empty"), placeholder: t(LANG, "find.placeholder"), ...over };
  const calls = [];
  const quiet = (k) => k === "seen";
  const h = new Proxy(handlers, { get: (o, k) => o[k] ?? (quiet(k) ? () => {} : (...a) => calls.push([k, ...a])) });
  findView(items, ui, tk, LANG, h);
  return calls;
}

const rowSlices = () => {
  const starts = state.calls.flatMap((c, i) => (c[0] === "id" && String(c[1]).startsWith("pb-find-row-") ? [i] : []));
  return starts.map((at, k) => ({ id: state.calls[at][1].slice("pb-find-row-".length), calls: state.calls.slice(at, starts[k + 1] ?? state.calls.length) }));
};

test("the root, the field, the virtual list and the footer carry their ids, and the window's key context is set", () => {
  draw();
  for (const id of ["pb-find", "pb-find-q", "pb-find-where"]) assert.ok(state.ids.includes(id), id);
  assert.ok(state.itemClicks["pb-find-list"], "the rows are a virtual list");
  assert.ok(state.calls.some((c) => c[0] === "key_context" && c[1] === KEY_CONTEXT));
  assert.equal(KEY_CONTEXT, "pb_find");
});

test("every tab is drawn in order with its label", () => {
  draw();
  assert.deepEqual(TABS.map((id) => state.ids.includes(`pb-find-tabs-${id}`)), TABS.map(() => true));
  const labels = TABS.map((id) => t(LANG, `find.tab.${id}`));
  assert.deepEqual(labels.map((l) => state.texts.indexOf(l)), [...labels.map((l) => state.texts.indexOf(l))].sort((a, b) => a - b));
  assert.ok(labels.every((l) => state.texts.includes(l)));
});

test("the «Вне git» toggle is there on «Всё» and «Файлы» and not on the other tabs", () => {
  for (const tab of TABS) {
    draw(ROWS, { tab });
    const shown = ["all", "files"].includes(tab);
    assert.equal(state.ids.includes("pb-find-wide"), shown, tab);
    assert.equal(state.texts.includes(t(LANG, "find.wide")), shown, tab);
  }
});

test("flipping the toggle hands the new value to wide", () => {
  const seen = [];
  draw(ROWS, { wide: false }, { wide: (on) => seen.push(on) });
  state.clicks["pb-find-wide-toggle"]({}, clickCx());
  assert.deepEqual(seen, [true]);
});

test("the selected row is the only one on the selection colour", () => {
  draw(ROWS, { current: history.id, selected: history });
  const rows = rowSlices();
  assert.deepEqual(rows.map((r) => r.id), ROWS.map((r) => r.id));
  const onSel = rows.filter((r) => r.calls.some((c) => c[0] === "bg" && c[1] === tk.color.sel)).map((r) => r.id);
  assert.deepEqual(onSel, [history.id]);
});

test("a file row shows its name and its folder; a session row its signal and project", () => {
  draw();
  assert.ok(state.texts.includes("App.java") && state.texts.includes("src/main"));
  assert.ok(state.svgs.includes("mods/patchbay/icons/file.svg"));
  assert.ok(state.texts.includes("Fix login") && state.texts.includes("patrons"));
});

test("with no rows the given empty text shows, e.g. the no-project line on «Файлы»", () => {
  draw([], { tab: "files", current: null, selected: null, empty: t(LANG, "find.noProject") });
  assert.ok(state.texts.includes(t(LANG, "find.noProject")));
  assert.ok(!rowSlices().length);
  assert.ok(state.ids.includes("pb-find-list"));
});

test("no shortcut badge in the header: the only key drawn is the footer's ↵", () => {
  draw();
  assert.ok(!state.texts.some((x) => x.includes("⌘")));
  assert.ok(state.texts.includes("↵") && state.texts.includes(t(LANG, "find.open")));
});

test("the footer shows the selected row's place, and a note replaces it", () => {
  draw(ROWS, { current: file.id, selected: file });
  assert.ok(state.texts.includes(file.where));
  draw(ROWS, { current: file.id, selected: file, note: "no Files panel" });
  assert.ok(state.texts.includes("no Files panel") && !state.texts.includes(file.where));
});

test("clicking a row picks that row; a tab click hands its id", () => {
  const picked = [], tabs = [];
  draw(ROWS, {}, { pick: (r) => picked.push(r.id), tab: (id) => tabs.push(id) });
  state.itemClicks["pb-find-list"](file.id, clickCx());
  state.clicks["pb-find-tabs-files"]({}, clickCx());
  assert.deepEqual(picked, [file.id]);
  assert.deepEqual(tabs, ["files"]);
});

test("↑ and ↓ move, Enter picks the selected row; Escape and other keys pass (Esc comes only as the escape action)", () => {
  const calls = draw(ROWS, { current: history.id, selected: history });
  const [down] = state.keyDown;
  for (const key of ["down", "up", "enter", "escape", "a"]) {
    const cx = clickCx();
    down({ key }, cx);
    assert.equal(cx.stopped, ["escape", "a"].includes(key) ? 0 : 1, key);
  }
  assert.deepEqual(calls.map(([k, a]) => [k, k === "pick" ? a.id : a]), [["move", 1], ["move", -1], ["pick", history.id]]);
});

test("a click on a row that is no longer in the list does nothing", () => {
  const calls = draw();
  state.itemClicks["pb-find-list"]("gone", clickCx());
  assert.deepEqual(calls, []);
});

test("Enter with nothing selected picks nothing", () => {
  const calls = draw([], { current: null, selected: null });
  state.keyDown[0]({ key: "enter" }, clickCx());
  assert.deepEqual(calls, []);
});

test("the tab actions step to the next and previous tab, wrapping; the escape action closes", () => {
  const tabs = [];
  const calls = draw(ROWS, { tab: "all" }, { tab: (id) => tabs.push(id) });
  state.actions[FIND_TAB_NEXT]({}, clickCx());
  state.actions[FIND_TAB_PREV]({}, clickCx());
  state.actions[FIND_ESCAPE]({}, clickCx());
  assert.deepEqual(tabs, ["sessions", "settings"]);
  assert.deepEqual(calls.map(([k]) => k), ["close"]);
});

test("the window is 640 wide and as tall as the head, the field block, twelve rows, the footer and the frame", () => {
  assert.equal(FIND_WIDTH, 640);
  for (const density of ["normal", "compact"]) {
    const { size } = tokens(true, density);
    assert.equal(findHeight(size), size.head + 8 + 28 + 4 + 1 + 12 * size.row + 8 + size.row + 2, density);
  }
  assert.equal(findHeight(tokens(true).size), 477);
});

test("the list reports the end of the rows it drew, and its box listens to the wheel", () => {
  const seen = [];
  draw(ROWS, {}, { seen: (end) => seen.push(end) });
  assert.deepEqual(seen, [ROWS.length]);
  assert.ok(state.calls.some((c) => c[0] === "on_scroll_wheel"));
});
