import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { state, reset, H, resetHost, TextareaState, ScrollHandle } from "./stubs/ui.mjs";
import { t, formatAge } from "../lib/i18n.js";
import { ideaRows, ideaGroups, newActs, ideaChildIndex } from "../lib/ideas.js";
import { registerFileHooks, resetTimers, data, inbox, dir, NOW, MIN, CONFIG, IDEAS, tk, cx, mkcx, tick, settle, popup } from "./ideas-window-kit.mjs";

const { ideasView } = await import("../ui/ideas.js");

registerFileHooks();

const WORK = { id: "s1", tab: "t1", state: "waiting", glyph: null, line: "Commit to main?" };
const EVENTS = ["select", "go", "start", "issue", "remove", "edit", "save", "cancel", "move", "close"];
function draw(over = {}, ui = {}, sessionInWorkByIdeaId = {}) {
  reset();
  const ev = [];
  const rows = ideaRows(IDEAS, CONFIG, sessionInWorkByIdeaId);
  const value = ui.value ?? "";
  const input = { value: () => value };
  const rec = (name) => (x, ...rest) => ev.push([name, typeof x === "object" && x ? x.id : x, ...rest.filter((r) => typeof r !== "object")]);
  const h = Object.fromEntries(EVENTS.map((n) => [n, rec(n)]));
  h.close = () => ev.push(["close"]);
  const rowWithCurrentIdOrTheFirst = ui.currentId ? rows.find((r) => r.id === ui.currentId) : rows[0] ?? null;
  ideasView({ lang: "en", now: NOW, rows, ...over }, { input, scroll: {}, current: rowWithCurrentIdOrTheFirst, editing: false, note: {}, ...ui }, tk, (k, p) => t("en", k, p), h);
  return ev;
}
const press = (ui, ...strokes) => {
  const ev = draw({}, ui, ui.work ?? {});
  for (const [key, keystroke] of strokes) state.keyDown.at(-1)({ key, keystroke }, cx);
  return ev;
};

test("ideaRows: project name and world hue, the body as stored, newest first", () => {
  const rows = ideaRows([IDEAS[1], IDEAS[0], { ...IDEAS[1], id: "i3", projectId: "gone" }], CONFIG);
  assert.deepEqual(rows.map((r) => r.id), ["i2", "i1", "i3"]);
  assert.deepEqual(rows[0], { id: "i2", title: "Cache the board", body: "Keep the last\nsnapshot  in memory", projectId: "patrons",
    project: "patrons", hue: 305, at: NOW - 5 * MIN, byCoordinator: false, work: null });
  assert.equal(rows[2].projectId, null, "a project no longer in the config is none");
  assert.equal(rows[2].hue, null);
  assert.equal(rows[1].body, "", "no body: an empty string");
  assert.equal(ideaRows([{ ...IDEAS[0], body: "x".repeat(5000) }], CONFIG)[0].body.length, 5000, "never cut");
  assert.equal(ideaRows([{ ...IDEAS[0], body: undefined }], CONFIG)[0].body, "");
});

test("ideaChildIndex: the list's child of a row, group heads counted", () => {
  const r = (id, work) => ({ id, work: work ? { state: "working" } : null });
  assert.equal(ideaChildIndex({ rest: [], work: [r("a", 1)] }, 0), 1, "only In work: its head, then the row");
  assert.equal(ideaChildIndex({ rest: [r("a")], work: [] }, 0), 1, "only Ideas");
  const both = { rest: [r("a"), r("b")], work: [r("c", 1)] };
  assert.equal(ideaChildIndex(both, 0), 1);
  assert.equal(ideaChildIndex(both, 1), 2);
  assert.equal(ideaChildIndex(both, 2), 4, "the first work row: past the second head, rest.length + 2");
});

test("newActs: the popup's latest act and its earlier ones, newer than the last taken, oldest first", () => {
  const v = { id: "c", action: "delete", at: 30, earlier: [{ id: "a", action: "delete", at: 10 }, { id: "b", action: "start", at: 20 }, { id: 5, action: "x", at: 25 }] };
  assert.deepEqual(newActs(v, 0).map((a) => a.id), ["a", "b", "c"]);
  assert.deepEqual(newActs(v, 10).map((a) => a.id), ["b", "c"]);
  assert.deepEqual(newActs(v, 30), []);
  assert.deepEqual(newActs(null, 0), []);
  assert.deepEqual(newActs({ id: "a", action: "bogus", at: 5 }, 0), []);
});

test("two groups: Ideas, and In work only when an idea is in work", () => {
  draw();
  assert.ok(state.texts.includes(t("en", "ideas.rest")));
  assert.ok(!state.texts.includes(t("en", "ideas.work")), "no idea in work: no head");
  draw({}, {}, { i1: WORK });
  assert.ok(state.texts.includes(t("en", "ideas.rest")) && state.texts.includes(t("en", "ideas.work")));
  assert.ok(state.ids.includes("pb-ideas-list") && state.ids.includes("pb-ideas"));
  assert.ok(state.calls.some(([m, v]) => m === "max_h" && v === 12 * tk.size.row2 + 2 * 4), "the list is at most 12 lines high");
});

test("the selected plain idea: title in full, Start, Issue, Delete, a quiet Add a description", () => {
  draw();
  for (const id of ["pb-idea-i2", "pb-idea-start", "pb-idea-issue", "pb-idea-del", "pb-idea-body"]) assert.ok(state.ids.includes(id), id);
  assert.ok(!state.ids.includes("pb-idea-go"));
  assert.ok(state.texts.includes("Cache the board") && state.texts.includes("Keep the last\nsnapshot  in memory"), "the description is shown in full");
  assert.ok(state.clicks["pb-idea-issue"], "a project: Issue is on");
  draw({}, { currentId: "i1" });
  assert.ok(state.texts.includes(t("en", "ideas.describe")), "no description: the quiet line");
  assert.ok(!state.clicks["pb-idea-issue"], "no project: Issue is off");
  assert.ok(state.ids.includes("pb-idea-i2"), "the other idea is a line");
});

test("the selected idea in work: Go and Start again, its state and what the session says; no description: no Add a description, there is nothing to add to", () => {
  draw({}, { currentId: "i1" }, { i1: WORK });
  for (const id of ["pb-idea-go", "pb-idea-again", "pb-idea-del"]) assert.ok(state.ids.includes(id), id);
  assert.ok(!state.ids.includes("pb-idea-start") && !state.ids.includes("pb-idea-issue"));
  assert.ok(state.texts.includes(t("en", "ideas.note.waiting")) && state.texts.includes("Commit to main?"));
  assert.ok(!state.texts.includes(t("en", "ideas.describe")), "in work with no description: nothing to add");
  draw({}, { currentId: "i1" }, { i1: { ...WORK, state: "seen", line: null } });
  assert.ok(state.texts.includes(t("en", "ideas.note.free")), "a seen session is free");
});

test("an unselected idea shows its age, or its state word when in work", () => {
  draw();
  assert.ok(state.texts.includes(formatAge("en", 90 * MIN)));
  draw({}, { currentId: "i2" }, { i1: { ...WORK, state: "working" } });
  assert.ok(state.texts.includes(t("en", "ideas.note.working")));
  assert.ok(!state.texts.includes(formatAge("en", 90 * MIN)));
});

test("editing: Save and Cancel instead of the card's buttons", () => {
  draw({}, { editing: true });
  assert.ok(state.ids.includes("pb-idea-save") && state.ids.includes("pb-idea-cancel"));
  assert.ok(!state.ids.includes("pb-idea-start") && !state.ids.includes("pb-idea-del") && !state.ids.includes("pb-idea-body"));
});

test("clicks give the events", () => {
  let ev = draw();
  for (const id of ["pb-idea-start", "pb-idea-issue", "pb-idea-del", "pb-idea-body", "pb-idea-i1"]) state.clicks[id]({}, cx);
  assert.deepEqual(ev, [["start", "i2"], ["issue", "i2"], ["remove", "i2"], ["edit", "i2"], ["select", "i1"]]);
  ev = draw({}, { currentId: "i1" }, { i1: WORK });
  for (const id of ["pb-idea-go", "pb-idea-again"]) state.clicks[id]({}, cx);
  assert.deepEqual(ev, [["go", "i1"], ["start", "i1"]]);
  ev = draw({}, { editing: true });
  for (const id of ["pb-idea-save", "pb-idea-cancel"]) state.clicks[id]({}, cx);
  assert.deepEqual(ev, [["save", "i2"], ["cancel", undefined]]);
});

test("the keys in the input give the events; with text typed ⌘⌫ and ⌘Enter are the input's own; while editing only Esc is the window's", () => {
  let ev = press({}, ["down", "down"], ["up", "up"], ["tab", "tab"], ["enter", "cmd-enter"], ["backspace", "cmd-backspace"], ["escape", "escape"]);
  assert.deepEqual(ev, [["move", 1], ["move", -1], ["edit", "i2"], ["issue", "i2"], ["remove", "i2"], ["close"]]);
  ev = press({ currentId: "i1", work: { i1: WORK } }, ["enter", "cmd-enter"], ["backspace", "cmd-backspace"]);
  assert.deepEqual(ev, [["remove", "i1"]], "⌘Enter on an idea in work: nothing");
  ev = press({ value: "draft" }, ["backspace", "cmd-backspace"], ["enter", "cmd-enter"]);
  assert.deepEqual(ev, [], "with text typed ⌘⌫ and ⌘Enter are the input's own");
  ev = press({ editing: true }, ["escape", "escape"], ["enter", "cmd-enter"], ["down", "down"], ["tab", "tab"], ["backspace", "cmd-backspace"]);
  assert.deepEqual(ev, [["cancel", undefined]], "editing: Esc cancels, the rest (Enter saves by the field's submit) is the field's");
});

test("the bottom line names the keys of the selected idea: plain, in work, editing; none without ideas", () => {
  const W = { id: "s1", tab: "t1", state: "waiting", glyph: null, line: null };
  const rows = ideaRows(IDEAS, CONFIG, { i1: W });
  const view = (current, over = {}) => { reset(); ideasView({ lang: "en", now: NOW, rows }, { input: { value: () => "" }, scroll: {}, current, editing: false, note: null, ...over },
    tk, (k, p) => t("en", k, p), new Proxy({}, { get: () => () => {} })); return state.texts; };
  const plain = rows.find((r) => !r.work), inWork = rows.find((r) => r.work);
  assert.ok(view(plain).includes(t("en", "ideas.hint.idea")));
  assert.ok(view(inWork).includes(t("en", "ideas.hint.work")) && !state.texts.includes(t("en", "ideas.hint.idea")));
  assert.ok(view(plain, { editing: true, note: TextareaState.new({}) }).includes(t("en", "ideas.hint.edit")));
  reset(); ideasView({ lang: "en", now: NOW, rows: [] }, { input: { value: () => "" }, scroll: {}, current: null, editing: false, note: null }, tk, (k, p) => t("en", k, p), {});
  assert.ok(!state.texts.some((x) => x.startsWith("Enter —")));
});

test("empty: the quiet line, no group heads, no keys line", () => {
  draw({ rows: [] }, { current: null });
  assert.ok(state.texts.includes(t("en", "ideas.empty")));
  assert.ok(!state.texts.includes(t("en", "ideas.rest")) && !state.ids.includes("pb-ideas-list"));
  assert.ok(!state.texts.includes("Enter — start · ⌘Enter — issue · ⌘⌫ — delete"));
});

test("the list is a plain scroll area, not a virtual list: every line has a click of its own, which Herdr refuses in a virtual list's item renderer; ideas are few, so every line is built", () => {
  const ev = draw({}, { currentId: "i2" });
  assert.ok(state.calls.some(([m]) => m === "overflow_y_scrollbar") && state.calls.some(([m]) => m === "track_scroll"));
  assert.ok(state.ids.includes("pb-ideas-list"));
  state.clicks["pb-idea-i1"]({}, { stop_propagation() {} });
  assert.deepEqual(ev, [["select", "i1"]]);
});

test("the view has no hover state any more", () => {
  draw();
  assert.ok(!state.calls.some(([m]) => m === "on_hover"));
});

test("the popup lists ideas.json; Enter with text drops an inbox request and clears the input; once the keys copy files it, the popup reads the file again", async () => {
  const v = await popup();
  assert.ok(state.texts.includes("Cache the board"));
  v.iw.input.set_value("  A new idea ");
  v.iw.input.fire("submit", mkcx()); await settle();
  const files = readdirSync(inbox);
  assert.equal(files.length, 1);
  assert.match(files[0], /^\d+-popup-[0-9a-f]+\.json$/);
  const req = JSON.parse(readFileSync(join(inbox, files[0]), "utf8"));
  assert.equal(typeof req.at, "number");
  assert.deepEqual({ ...req, at: 0 }, { title: "A new idea", body: "", cwd: null, session: "s9", terminal: null, at: 0, projectId: "patrons" });
  assert.equal(v.iw.input.value(), "");
  assert.deepEqual(H.closed, [], "it stays open");
  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: [{ ...IDEAS[0], id: "n1", title: "A new idea", at: NOW }, ...IDEAS] }));
  H.shared["patchbay.ideas"] = { count: 3, at: NOW + 1 };
  await tick(); reset(); v.render();
  assert.ok(state.texts.includes("A new idea"), "ideas.json and the IDEAS stamp changed: the popup reads the file again");
});

test("Enter on an empty input starts the selected; ⌘Enter asks for an issue; both close", async () => {
  let v = await popup();
  state.keyDown.at(-1)({ key: "down", keystroke: "down" }, mkcx());
  v.iw.input.fire("submit", mkcx());
  assert.deepEqual([H.shared["patchbay.ideas.act"].id, H.shared["patchbay.ideas.act"].action], ["i1", "start"]);
  assert.deepEqual(H.closed, ["ovI"]);
  v.iw.input.fire("submit", mkcx());
  assert.equal(H.shared["patchbay.ideas.act"].earlier.length, 0, "a second Enter before the close ends the copy adds no act");

  resetHost({ appHome: dir, home: "/h" }); resetTimers();
  v = await popup();
  v.iw.input.set_value("typed");
  v.iw.input.fire("submit", mkcx());
  assert.ok(!H.shared["patchbay.ideas.act"], "a plain submit with text is a save");
  await settle();
  resetHost({ appHome: dir, home: "/h" }); resetTimers();
  v = await popup();
  state.keyDown.at(-1)({ key: "enter", keystroke: "cmd-enter" }, mkcx());
  assert.deepEqual([H.shared["patchbay.ideas.act"].id, H.shared["patchbay.ideas.act"].action], ["i2", "issue"]);
  v.iw.input.fire("submit", mkcx(), { secondary: true });
  assert.equal(H.shared["patchbay.ideas.act"].earlier.length, 0, "the same ⌘Enter arriving again as a submit is not a second act");
  assert.deepEqual(H.closed, ["ovI"]);
});

test("⌘Enter on an idea without a project does nothing", async () => {
  const v = await popup();
  state.keyDown.at(-1)({ key: "down", keystroke: "down" }, mkcx());
  reset(); v.render();
  state.keyDown.at(-1)({ key: "enter", keystroke: "cmd-enter" }, mkcx());
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null);
  assert.deepEqual(H.closed, []);
});

test("delete: the row goes at once, the popup stays open, two quick deletes both reach the keys copy", async () => {
  const v = await popup();
  state.keyDown.at(-1)({ key: "backspace", keystroke: "cmd-backspace" }, mkcx());
  reset(); v.render();
  assert.ok(!state.texts.includes("Cache the board"));
  assert.ok(state.ids.includes("pb-idea-start") && state.ids.includes("pb-idea-i1"), "the next one is selected");
  state.keyDown.at(-1)({ key: "backspace", keystroke: "cmd-backspace" }, mkcx());
  const act = H.shared["patchbay.ideas.act"];
  assert.deepEqual([act.id, act.action], ["i1", "delete"]);
  assert.deepEqual(newActs(act, 0).map((a) => a.id), ["i2", "i1"]);
  assert.ok(act.at > act.earlier[0].at);
  assert.deepEqual(H.closed, []);
  reset(); v.render();
  assert.ok(state.texts.includes(t("en", "ideas.empty")));
  v.close();
  assert.deepEqual(H.shared["patchbay.ideas.closed"], { id: "ovI" });
  assert.equal(v.iw.input.released, 1);
});


test("opened by Search everywhere with an idea's id: that idea is the current row once the ideas are read, and the list scrolls to it once", async () => {
  const scrolled = [], made = ScrollHandle.new;
  ScrollHandle.new = () => ({ release() {}, scroll_to_item: (i) => scrolled.push(i) });
  try {
    const v = await popup({ idea: "i1" });
    assert.equal(v.ideaCurrent()?.id, "i1");
    const groups = ideaGroups(ideaRows(IDEAS, CONFIG));
    assert.deepEqual(scrolled, [ideaChildIndex(groups, groups.order.findIndex((r) => r.id === "i1"))]);
    await tick();
    assert.equal(scrolled.length, 1, "not again");
    scrolled.length = 0;
    const plain = await popup();
    assert.equal(plain.ideaCurrent()?.id, "i2", "without one: the first row");
    assert.deepEqual(scrolled, []);
  } finally { ScrollHandle.new = made; }
});
