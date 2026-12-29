import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, reset, state, clickCx } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { FIND_CLOSED, FIND_FLIP, FIND_SHOW, FIND_SEEN, FIND_MEMORY, SETTINGS_REQ, TAB_SELECT, CMD_TICK } = await import("../roles/shared.js");
const { KEY_CONTEXT, FIND_TAB_NEXT, FIND_TAB_PREV, FIND_ESCAPE } = await import("../ui/find.js");
const { t } = await import("../lib/i18n.js");

const ROWS = [
  { id: "s1", name: "Fix login", state: "waiting", glyph: null, tab: "tb1", project: "patrons", world: "Ashdown", hue: 305, task: "AB-7" },
  { id: "s2", name: "Fines report", state: "idle", glyph: null, tab: "tb2", project: "fines", world: "Ashdown", hue: 305, task: null, cwd: "/w/fines" },
];
const SCOPE = { projectId: "patrons", name: "patrons", hue: 305, folders: [{ dir: "/w/patrons", label: "patrons" }] };

function mkcx() {
  const cx = { ticks: [], afters: [], bound: [], notified: 0, stopped: 0,
    timer: { every: (ms, f) => cx.ticks.push([ms, f]), after: (ms, f) => cx.afters.push([ms, f]) },
    bind_keys: (list) => cx.bound.push(...list), notify() { cx.notified++; }, stop_propagation() { cx.stopped++; }, spawn: (f) => f(cx) };
  return cx;
}

function open(over = {}) {
  H.props = { role: "find", rows: ROWS, scope: null, lang: "ru", dark: true, overlay: "ovF", ...over };
  const cx = mkcx();
  const v = new Patchbay();
  v.init({}, cx);
  return { v, cx };
}

const tick = (cx) => cx.ticks.filter(([ms]) => ms === CMD_TICK).forEach(([, f]) => f(cx));
const type = (v, text) => { v.fd.input.set_value(text); v.fd.input.fire("change", mkcx()); };
const shown = (v) => { reset(); v.render(); return v.findItems().map((r) => r.id); };

beforeEach(() => resetHost());

test("tab, shift-tab and escape are bound once in the window and in its text fields", () => {
  const { cx } = open();
  const contexts = [KEY_CONTEXT, `${KEY_CONTEXT} > Input`, `${KEY_CONTEXT} > TextArea`, `${KEY_CONTEXT} > Textarea`];
  for (const [keystroke, action] of [["tab", FIND_TAB_NEXT], ["shift-tab", FIND_TAB_PREV], ["escape", FIND_ESCAPE]]) {
    assert.deepEqual(cx.bound.filter((b) => b.keystroke === keystroke).map((b) => [b.action, b.context]), contexts.map((c) => [action, c]), keystroke);
  }
  assert.equal(KEY_CONTEXT, "pb_find");
  assert.equal(open().cx.bound.length, 0);
});

test("the window opens on «Всё» with the general placeholder and the live sessions first", () => {
  const { v } = open();
  assert.equal(v.fd.tab, "all");
  assert.equal(v.fd.wide, false);
  assert.equal(v.fd.input.placeholder, t("ru", "find.placeholder"));
  assert.deepEqual(shown(v), ["s1", "s2"]);
});

test("a session row carries its name, project, hue, state, and its folder or else its project as the place", () => {
  const { v } = open();
  const [a, b] = v.fd.byKind.sessions;
  assert.deepEqual([a.kind, a.title, a.meta, a.hue, a.state, a.where, a.tab], ["sessions", "Fix login", "patrons", 305, "waiting", "patrons", "tb1"]);
  assert.equal(b.where, "/w/fines");
  type(v, "ab-7");
  assert.deepEqual(shown(v), ["s1"]);
});

test("Tab from «Настройки» lands on «Всё», ⇧Tab from «Всё» on «Настройки»", () => {
  const { v, cx } = open({ tab: "settings" });
  shown(v);
  state.actions[FIND_TAB_NEXT]({}, cx);
  assert.equal(v.fd.tab, "all");
  shown(v);
  state.actions[FIND_TAB_PREV]({}, cx);
  assert.equal(v.fd.tab, "settings");
  shown(v);
  state.actions[FIND_ESCAPE]({}, cx);
  assert.deepEqual(H.closed, ["ovF"]);
});

test("Enter on a session selects its tab and closes once, however many ways Enter and Esc arrive", () => {
  const { v, cx } = open();
  v.fd.input.fire("submit");
  v.findPick(v.findItems()[0], cx);
  v.findClose();
  assert.deepEqual(H.events, [["run", TAB_SELECT], ["close", "ovF"]]);
  assert.deepEqual(H.runs, [[TAB_SELECT, { id: "tb1" }]]);
});

test("a session without a tab and a missing row open nothing and the window stays", () => {
  const { v, cx } = open();
  v.findPick({ ...v.fd.byKind.sessions[0], tab: null }, cx);
  v.findPick(null, cx);
  assert.deepEqual(H.events.filter(([k]) => k !== "shared"), []);
});

test("Enter on «Плотность» asks Settings for its section and row, then closes", () => {
  const { v } = open({ tab: "settings" });
  type(v, "плотность");
  assert.deepEqual(shown(v), ["settings.general.density"]);
  v.fd.input.fire("submit");
  const req = H.shared[SETTINGS_REQ];
  assert.deepEqual({ section: req.section, row: req.row }, { section: "general", row: "settings.general.density" });
  assert.equal(typeof req.at, "number");
  assert.deepEqual(H.closed, ["ovF"]);
});

test("the second window remembers the tab and «Вне git» of the first; an asked tab wins over the memory", () => {
  const { v, cx } = open({ scope: SCOPE });
  v.findTab("files", cx);
  v.findWide(true, cx);
  assert.deepEqual(H.shared[FIND_MEMORY], { tab: "files", wide: true });
  v.findClose();
  const second = open({ scope: SCOPE }).v;
  assert.deepEqual([second.fd.tab, second.fd.wide], ["files", true]);
  assert.equal(second.fd.input.placeholder, t("ru", "find.filesPlaceholder", { scope: "patrons" }));
  assert.equal(open({ tab: "sessions" }).v.fd.tab, "sessions");
});

test("switching to «Файлы» with a scope remakes the field with the files placeholder, keeping the text and the keyboard", () => {
  const { v, cx } = open({ scope: SCOPE });
  type(v, "app");
  const before = v.fd.input;
  v.findTab("files", cx);
  const after = v.fd.input;
  assert.notEqual(after, before);
  assert.equal(before.released, 1);
  assert.equal(after.value(), "app");
  assert.ok(after.focusAsked > 0);
  assert.equal(after.placeholder, t("ru", "find.filesPlaceholder", { scope: "patrons" }));
  v.findTab("sessions", cx);
  assert.equal(v.fd.input.placeholder, t("ru", "find.placeholder"));
  v.findTab("all", cx);
  assert.equal(v.fd.input.released, 0);
});

test("«Файлы» without a project keeps the general placeholder and says to open a project session", () => {
  const { v, cx } = open();
  const before = v.fd.input;
  v.findTab("files", cx);
  assert.equal(v.fd.input, before);
  assert.equal(v.findEmpty(), t("ru", "find.noProject"));
  v.findTab("settings", cx);
  assert.equal(v.findEmpty(), t("ru", "find.empty"));
});

test("a FIND_FLIP newer than the opening flips «Вне git» once; an older one does nothing", () => {
  H.shared[FIND_FLIP] = { at: Date.now() - 1000 };
  const { v, cx } = open();
  tick(cx);
  assert.equal(v.fd.wide, false);
  H.shared[FIND_FLIP] = { at: Date.now() + 1 };
  tick(cx);
  tick(cx);
  assert.equal(v.fd.wide, true);
  assert.deepEqual(H.shared[FIND_MEMORY], { tab: "all", wide: true });
});

test("⌘⇧F again on a tab without «Вне git» switches to «Файлы» and leaves «Вне git» as it was", () => {
  const { v, cx } = open({ tab: "sessions", scope: SCOPE });
  H.shared[FIND_FLIP] = { at: Date.now() + 1 };
  tick(cx);
  assert.deepEqual([v.fd.tab, v.fd.wide], ["files", false]);
  H.shared[FIND_FLIP] = { at: Date.now() + 2 };
  tick(cx);
  assert.deepEqual([v.fd.tab, v.fd.wide], ["files", true]);
});

test("the field's × clears the text, the selection and the scroll", () => {
  const { v, cx } = open();
  const scrolled = [];
  v.fd.scroll = { scroll_to_item: (...a) => scrolled.push(a), release() {} };
  type(v, "fines");
  shown(v);
  v.findMove(1, cx);
  scrolled.length = 0;
  reset();
  v.render();
  const asked = v.fd.input.focusAsked;
  state.clicks["pb-find-q-clear"]({}, clickCx());
  assert.equal(v.fd.input.value(), "");
  assert.ok(v.fd.input.focusAsked > asked, "the keyboard goes back to the field");
  assert.equal(v.fd.sel, null);
  assert.deepEqual(scrolled.at(-1), [0, "top"]);
  assert.deepEqual(shown(v), ["s1", "s2"]);
});

test("a newer FIND_SHOW switches the tab", () => {
  const { v, cx } = open();
  H.shared[FIND_SHOW] = { at: Date.now() + 1, tab: "sessions" };
  tick(cx);
  assert.equal(v.fd.tab, "sessions");
  v.findTab("all", cx);
  tick(cx);
  assert.equal(v.fd.tab, "all");
});

test("each flip and show it takes is answered with FIND_SEEN {its overlay id, the ask's at}, so the keys copy knows the window is still there", () => {
  const { cx } = open();
  const at = Date.now() + 1;
  H.shared[FIND_FLIP] = { at };
  tick(cx);
  assert.deepEqual(H.shared[FIND_SEEN], { id: "ovF", at });
  H.shared[FIND_SHOW] = { at: at + 1, tab: "files" };
  tick(cx);
  assert.deepEqual(H.shared[FIND_SEEN], { id: "ovF", at: at + 1 });
});

test("the field asks for the keyboard at once and again on the next turn (a timer of 0)", () => {
  const { v, cx } = open();
  const asked = v.fd.input.focusAsked;
  assert.ok(asked >= 1);
  const zero = cx.afters.filter(([ms]) => ms === 0);
  assert.equal(zero.length, 1);
  zero[0][1](cx);
  assert.equal(v.fd.input.focusAsked, asked + 1);
});

test("typing drops the selection back to the first row and scrolls the list to the top", () => {
  const { v, cx } = open();
  const scrolled = [];
  v.fd.scroll = { scroll_to_item: (...a) => scrolled.push(a), release() {} };
  shown(v);
  v.findMove(1, cx);
  assert.equal(v.findCurrent().id, "s2");
  type(v, "");
  assert.equal(v.fd.sel, null);
  assert.equal(v.findCurrent().id, "s1");
  assert.deepEqual(scrolled.at(-1), [0, "top"]);
});

test("moving the selection stays inside the list and scrolls to the row; an empty list moves nothing", () => {
  const { v, cx } = open();
  const scrolled = [];
  v.fd.scroll = { scroll_to_item: (...a) => scrolled.push(a), release() {} };
  v.findTab("sessions", cx);
  v.findMove(-1, cx);
  assert.equal(v.fd.sel, "s1");
  v.findMove(5, cx);
  assert.equal(v.fd.sel, "s2");
  assert.deepEqual(scrolled.at(-1), [1]);
  type(v, "nothing like it at all");
  v.findMove(1, cx);
  assert.equal(v.fd.sel, null);
});

test("a session row's place shortens the home folder to ~", () => {
  H.home = "/Users/me";
  const { v } = open({ rows: [{ id: "s", name: "x", tab: "t", state: "idle", dir: "/Users/me/w/p" }] });
  assert.equal(v.fd.byKind.sessions[0].where, "~/w/p");
});

test("closing publishes FIND_CLOSED with the overlay id and releases the field", () => {
  const { v } = open();
  const input = v.fd.input;
  v.close();
  assert.deepEqual(H.shared[FIND_CLOSED], { id: "ovF" });
  assert.equal(input.released, 1);
  assert.equal(v.fd.closed, true);
});

test("↓ moves the selection and Enter opens the selected session", () => {
  const { v, cx } = open();
  shown(v);
  v.findMove(1, cx);
  v.fd.input.fire("submit");
  assert.deepEqual(H.runs, [[TAB_SELECT, { id: "tb2" }]]);
});
