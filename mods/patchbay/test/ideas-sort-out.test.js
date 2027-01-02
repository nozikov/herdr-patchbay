import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { state, H } from "./stubs/ui.mjs";
import { registerFileHooks, data, inbox, NOW, IDEAS, mkcx, tick, settle, popup, key, rerender, keys, ideasFile } from "./ideas-window-kit.mjs";

registerFileHooks();
const realNow = Date.now;
afterEach(() => { Date.now = realNow; });

const DAY = 86400000;
const idea = (id, over = {}) => ({ id, title: `Idea ${id}`, body: "", projectId: "patrons", session: null, at: NOW - Number(id.slice(1)) * 1000, ...over });
const FIVE = [1, 2, 3, 4, 5].map((n) => idea(`n${n}`, n > 3 ? { projectId: "prints" } : {}));
const keep = (ideas) => writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas }));
let stamp = 0;
async function arrive(ideas) {
  keep(ideas);
  H.shared["patchbay.ideas"] = { count: ideas.length, at: NOW + ++stamp };
  await tick();
}
async function open(ideas = FIVE, over = {}) { keep(ideas); return popup(over); }
const act = (v, name) => { rerender(v); state.actions[name]({}, mkcx()); rerender(v); };
const lastAct = () => H.shared["patchbay.ideas.act"] ?? null;
const shownIds = (v) => { rerender(v); return v.iw.shown.map((r) => r.id); };
const type = (v, text) => { v.iw.find.fire("focus", mkcx()); v.iw.find.set_value(text); v.iw.find.fire("change", mkcx()); rerender(v); };

test("an idea a coordinator files while the window is open appears by itself and moves neither the selection, the marks, the search nor the typed text", async () => {
  const v = await open();
  rerender(v);
  key("down"); act(v, "pb_ideas_mark_down");
  v.iw.input.set_value("half a thought");
  await arrive([idea("n0", { by: "coordinator" }), ...FIVE]);
  assert.equal(shownIds(v)[0], "n0");
  assert.equal(v.ideaCurrent().id, "n3");
  assert.deepEqual(v.iw.marks, ["n2", "n3"]);
  assert.equal(v.iw.input.value(), "half a thought");
  type(v, "n3");
  await arrive([idea("n6"), idea("n0", { by: "coordinator" }), ...FIVE]);
  assert.deepEqual(shownIds(v), ["n3"]);
  assert.equal(v.iw.find.value(), "n3");
});

test("with nothing chosen yet the first idea is the chosen one, and a newer arrival does not take its place", async () => {
  const v = await open();
  await arrive([idea("n0"), ...FIVE]);
  assert.equal(v.ideaCurrent().id, "n1");
});

test("the chosen idea stays in view when ideas arrive above it, and a list scrolled away from it is left where it is", async () => {
  const v = await open();
  const asked = [], pos = { y: 0 };
  v.iw.scroll = { release() {}, scroll_to_item: (i) => asked.push(i), offset: () => pos, viewport_size: () => ({ height: 100 }) };
  await arrive([idea("n0"), ...FIVE]);
  assert.deepEqual(asked, [2]);
  pos.y = 500;
  await arrive([idea("n9", { at: NOW + 1 }), idea("n0"), ...FIVE]);
  assert.deepEqual(asked, [2]);
});

test("⇧↑↓ marks from where it began, back again unmarks, and a ⌘click adds one", async () => {
  const v = await open();
  act(v, "pb_ideas_mark_down"); act(v, "pb_ideas_mark_down");
  assert.deepEqual(v.iw.marks, ["n1", "n2", "n3"]);
  act(v, "pb_ideas_mark_up");
  assert.deepEqual(v.iw.marks, ["n1", "n2"]);
  state.clicks["pb-idea-n5"]({ modifiers: { platform: true } }, mkcx());
  assert.deepEqual(v.iw.marks, ["n1", "n2", "n5"]);
  rerender(v);
  state.clicks["pb-idea-n2"]({ modifiers: {} }, mkcx());
  assert.deepEqual(v.iw.marks, ["n1", "n5"], "while some are marked a plain click marks and unmarks, so a slip does not lose the marks");
});

test("⌘A marks the whole list on an empty line and is the field's own when something is typed", async () => {
  const v = await open();
  let passed = 0;
  const cx = { ...mkcx(), propagate() { passed++; } };
  v.iw.input.set_value("text"); rerender(v);
  state.actions.pb_ideas_mark_all({}, cx);
  assert.deepEqual([v.iw.marks, passed], [[], 1]);
  v.iw.input.set_value("");
  state.actions.pb_ideas_mark_all({}, cx);
  assert.equal(v.iw.marks.length, 5);
});

test("marks outlive a change of project and a search; the pane names every marked idea, also those the list does not show", async () => {
  const v = await open();
  rerender(v);
  state.clicks["pb-idea-mark-n1"]({}, mkcx());
  rerender(v);
  state.clicks["pb-ideas-place-p:prints"]({}, mkcx());
  assert.deepEqual(shownIds(v), ["n4", "n5"]);
  assert.ok(state.texts.includes("Idea n1") && state.texts.includes("Selected: 1"));
});

test("several ideas are deleted by one act and put back by one, whole and in their places", async () => {
  const v = await open([{ ...FIVE[0], by: "coordinator", body: "why", session: "s3" }, ...FIVE.slice(1)]);
  const before = ideasFile(), k = keys();
  act(v, "pb_ideas_mark_down");
  key("backspace", "cmd-backspace"); rerender(v);
  assert.deepEqual([lastAct().action, lastAct().ids], ["delete", ["n1", "n2"]]);
  assert.deepEqual(shownIds(v), ["n3", "n4", "n5"]);
  assert.ok(state.texts.some((x) => x.startsWith("Deleted: 2")));
  await k.ideasActTick(mkcx()); await tick();
  assert.equal(ideasFile().length, 3);
  rerender(v);
  state.clicks["pb-ideas-restore"]({}, mkcx());
  assert.deepEqual(shownIds(v), ["n1", "n2", "n3", "n4", "n5"], "back at once, before the file says so");
  assert.ok(!state.ids.includes("pb-ideas-restore"));
  await k.ideasActTick(mkcx()); await tick();
  assert.deepEqual(ideasFile(), before);
  assert.deepEqual(shownIds(v), ["n1", "n2", "n3", "n4", "n5"]);
});

test("deletions one after another add up in the line, and ten seconds later it is gone", async () => {
  const v = await open();
  rerender(v);
  key("backspace", "cmd-backspace"); rerender(v);
  key("backspace", "cmd-backspace"); rerender(v);
  assert.ok(state.texts.some((x) => x.startsWith("Deleted: 2")));
  Date.now = () => realNow() + 10001;
  rerender(v);
  assert.ok(!state.ids.includes("pb-ideas-restore"));
  v.ideaRestore(mkcx());
  assert.equal(lastAct().action, "delete", "nothing to put back any more");
});

test("closed right after a deletion and opened again, the window still offers it back", async () => {
  const v = await open(), k = keys();
  rerender(v);
  key("backspace", "cmd-backspace");
  await k.ideasActTick(mkcx());
  v.close();
  const again = await popup();
  rerender(again);
  state.clicks["pb-ideas-restore"]({}, mkcx());
  await k.ideasActTick(mkcx());
  assert.ok(ideasFile().some((i) => i.id === "n1"));
});

test("a deletion that never reached the file shows the idea again, and a return that never did is offered again", async () => {
  const v = await open();
  rerender(v);
  key("backspace", "cmd-backspace");
  Date.now = () => realNow() + 6000;
  await tick();
  assert.ok(shownIds(v).includes("n1"));
  Date.now = realNow;
  key("backspace", "cmd-backspace");
  await arrive(FIVE.slice(1));
  v.ideaRestore(mkcx());
  Date.now = () => realNow() + 6000;
  await tick(); rerender(v);
  assert.ok(!v.iw.shown.some((r) => r.id === "n1") && state.ids.includes("pb-ideas-restore"));
});

test("the last idea deleted: the line to take it back is there though the list is empty", async () => {
  const v = await open([FIVE[0]]);
  rerender(v);
  key("backspace", "cmd-backspace"); rerender(v);
  assert.ok(state.texts.includes("No ideas yet") && state.ids.includes("pb-ideas-restore"));
});

test("marked ideas move by one act; those already there are left out; Start and Issue do nothing while some are marked", async () => {
  const v = await open();
  act(v, "pb_ideas_mark_all");
  v.iw.input.fire("submit", mkcx());
  key("enter", "cmd-enter");
  assert.equal(lastAct(), null);
  key("p", "cmd-p"); rerender(v);
  state.itemClicks["pb-new-plist"]("prints", mkcx());
  assert.deepEqual([lastAct().action, lastAct().projectId, lastAct().ids], ["project", "prints", ["n1", "n2", "n3"]]);
  assert.deepEqual(v.iw.marks, []);
  await keys().ideasActTick(mkcx());
  assert.ok(ideasFile().every((i) => i.projectId === "prints"));
});

test("a new idea goes to the project chosen on the left, and filters that would hide it are lifted", async () => {
  const v = await open();
  rerender(v);
  state.clicks["pb-ideas-place-p:prints"]({}, mkcx());
  v.iw.by = "co";
  v.iw.input.set_value("Brand new");
  v.iw.input.fire("submit", mkcx());
  await settle();
  assert.equal(JSON.parse(readFileSync(join(inbox, readdirSync(inbox)[0]), "utf8")).projectId, "prints");
  rerender(v);
  assert.equal(v.ideaCurrent().title, "Brand new");
  assert.deepEqual([v.iw.by, v.iw.place], ["all", "p:prints"]);
});

test("Enter in the search starts the chosen idea and never files what stands in the new idea's line", async () => {
  const v = await open();
  v.iw.input.set_value("a draft");
  type(v, "n4");
  v.iw.find.fire("submit", mkcx());
  await settle();
  assert.deepEqual([lastAct().id, lastAct().action], ["n4", "start"]);
  assert.deepEqual(readdirSync(inbox), []);
});

test("Esc steps back: the project list, the marks, the search, then the window", async () => {
  const v = await open();
  type(v, "idea");
  act(v, "pb_ideas_mark_down");
  key("p", "cmd-p"); rerender(v);
  act(v, "pb_ideas_escape");
  assert.deepEqual([v.iw.picking, v.iw.marks.length], [null, 2]);
  act(v, "pb_ideas_escape");
  assert.deepEqual([v.iw.marks.length, v.iw.find.value()], [0, "idea"]);
  act(v, "pb_ideas_escape");
  assert.deepEqual([v.iw.find.value(), H.closed], ["", []]);
  act(v, "pb_ideas_escape");
  assert.deepEqual(H.closed, ["ovI"]);
});

test("⌘↑↓ go through the places on the left, and the chosen idea is the first of the new list", async () => {
  const v = await open();
  const walked = [];
  for (let n = 0; n < 4; n++) { act(v, "pb_ideas_place_down"); walked.push(v.iw.place); }
  assert.deepEqual(walked, ["w:sh", "p:patrons", "p:prints", "p:prints"]);
  assert.equal(v.ideaCurrent().id, "n4");
});

test("Older than a month: the ideas of thirty days and more that nobody works on", async () => {
  const v = await open([idea("n1"), idea("n2", { at: NOW - 31 * DAY }), idea("n3", { at: NOW - 29 * DAY })]);
  rerender(v);
  state.clicks["pb-ideas-place-old"]({}, mkcx());
  assert.deepEqual(shownIds(v), ["n2"]);
  const young = await open([IDEAS[0]]);
  rerender(young);
  assert.ok(!state.ids.includes("pb-ideas-place-old"), "no such ideas: no such line");
});

test("a narrow Herdr window: the places become a list to pick from, and everything still fits", async () => {
  H.settings = { dark: true, zoom: 1.25 };
  globalThis.window = { viewport_size: () => ({ width: 850, height: 500 }) };
  try {
    const v = await open();
    await tick(); rerender(v);
    assert.equal(v.iw.width, 680);
    assert.ok(!state.ids.includes("pb-ideas-places") && state.ids.includes("pb-ideas-place"));
  } finally { delete globalThis.window; }
});

test("⌘P and ⌘⌫ are bound to the window, or Herdr opens its own Go to and the field deletes its line", async () => {
  const v = await open();
  v.iw.input.set_value("text"); rerender(v);
  let passed = 0;
  state.actions.pb_ideas_remove({}, { ...mkcx(), propagate() { passed++; } });
  assert.deepEqual([passed, lastAct()], [1, null], "with text typed the field keeps its own ⌘⌫");
  state.actions.pb_ideas_project({}, mkcx());
  assert.ok(v.iw.picking);
});

test("the field typed into is the one in use even when Herdr, in the background, tells nothing of the focus", async () => {
  const v = await open();
  rerender(v);
  state.actions.pb_ideas_find({}, mkcx());
  assert.equal(v.iw.finding, true);
  v.iw.input.set_value("a thought"); v.iw.input.fire("change", mkcx());
  assert.equal(v.iw.finding, false);
  v.iw.find.set_value("n1"); v.iw.find.fire("change", mkcx());
  assert.equal(v.iw.finding, true);
});

test("a press anywhere gives the keyboard back to the field in use, or the arrows would go nowhere after a click", async () => {
  const v = await open();
  rerender(v);
  const focused = [];
  for (const name of ["input", "find"]) v.iw[name].focus = () => focused.push(name);
  state.clicks["pb-idea-n3"]({ modifiers: {} }, mkcx());
  state.clicks["pb-ideas"]({}, mkcx());
  state.clicks["pb-ideas-find-press"]({}, mkcx());
  state.clicks["pb-ideas-place-p:prints"]({}, mkcx());
  state.clicks["pb-ideas-new"]({}, mkcx());
  assert.deepEqual(focused, ["input", "input", "find", "find", "input"]);
  state.clicks["pb-idea-body"]({}, mkcx());
  const note = v.iw.note; let back = 0;
  note.focus = () => { back++; };
  state.clicks["pb-ideas"]({}, mkcx());
  assert.deepEqual([back, v.iw.note], [1, note], "while the description is written the press leaves it open");
});

test("the open list of places shuts on Esc and on a press beside it, and the window stays", async () => {
  const v = await open();
  for (const shut of [() => state.actions.pb_ideas_escape({}, mkcx()), () => state.clicks["pb-ideas"]({}, mkcx())]) {
    v.iw.placesOpen = true; rerender(v);
    shut();
    assert.deepEqual([v.iw.placesOpen, H.closed], [false, []]);
  }
});
