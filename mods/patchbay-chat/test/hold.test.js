import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chat } from "./rows-snapshot.mjs";
import { heldTop, splitAt } from "../hold.js";

const row = (id, kind = "agent") => ({ id, kind });
const list = (...heights) => ({ rows: heights.map(([id, , kind]) => row(id, kind)), sizes: heights.map(([, h]) => h) });

test("rows above the screen turned out taller: the list goes down by the same, so the words being read stay", () => {
  const was = list(["a", 100], ["b", 50], ["c", 200]), now = list(["a", 180], ["b", 50], ["c", 200]);
  assert.equal(heldTop(was, 150, now.rows, now.sizes), 230);
  assert.equal(heldTop(was, 120, now.rows, now.sizes), 200);
});

test("earlier rows came in above: the first row on screen stays, «Load earlier» and the gaps are nobody's place", () => {
  const was = list(["loading", 36, "loading"], ["b", 50], ["c", 200]);
  const now = list(["loading", 36, "loading"], ["x", 300], ["b", 50], ["c", 200]);
  assert.equal(heldTop(was, 0, now.rows, now.sizes), 300);
});

test("a change below the screen, or none at all, moves nothing", () => {
  const was = list(["a", 100], ["b", 50], ["c", 200]), now = list(["a", 100], ["b", 50], ["c", 900]);
  assert.equal(heldTop(was, 40, now.rows, now.sizes), null);
  assert.equal(heldTop(null, 40, now.rows, now.sizes), null);
  assert.equal(heldTop(was, undefined, now.rows, now.sizes), null);
});

test("one tall row fills the screen: its own start is held, not a row far below it", () => {
  const was = { ...list(["a", 100], ["tall", 3000], ["c", 20]), room: 500 }, now = list(["a", 140], ["tall", 3600], ["c", 20]);
  assert.equal(heldTop(was, 600, now.rows, now.sizes), 640);
});

test("the row on screen folded away: the next one that is still there is held", () => {
  const was = list(["a", 100], ["gone", 50], ["c", 200]), now = list(["a", 100], ["c", 200]);
  assert.equal(heldTop(was, 100, now.rows, now.sizes), 50);
});

test("the list scrolls only to a row's top: a place inside a row is a row cut in two, the whole height unchanged and the row's own id on the part that shows", () => {
  const { rows, sizes } = list(["a", 100], ["b", 50]);
  const cut = splitAt(rows, sizes, 130);
  assert.deepEqual(cut.sizes, [100, 30, 20]);
  assert.equal(cut.index, 2);
  assert.deepEqual(cut.rows[2], { id: "b", kind: "agent", cut: 30 });
  assert.equal(new Set(cut.rows.map((r) => r.id)).size, 3);
  assert.deepEqual(splitAt(rows, sizes, 100), { rows, sizes, index: 1 });
  assert.equal(splitAt(rows, sizes, 9000).index, 1);
});

function scrolledChat(offset) {
  const c = chat({ pinned: false, stick: true, anchor: null, listH: 400 });
  const went = [];
  c.scroll = { offset: () => ({ x: 0, y: offset }), scroll_to_item: (i, how) => went.push([i, how]), scroll_to_bottom: () => went.push("bottom") };
  return { c, went };
}

test("a log record came while reading above: the list is not sent to the bottom and keeps its place", () => {
  const { c, went } = scrolledChat(150);
  const was = list(["a", 100], ["b", 50], ["c", 200]), now = list(["a", 180], ["b", 50], ["c", 200]);
  c.placed(was.rows, was.sizes);
  assert.deepEqual(went, []);
  c.placed(now.rows, now.sizes);
  assert.deepEqual(went, [[2, "top"]]);
});

test("following the newest goes to the bottom and holds nothing", () => {
  const { c, went } = scrolledChat(150);
  c.pinned = true;
  const was = list(["a", 100], ["b", 50]), now = list(["a", 180], ["b", 50]);
  c.placed(was.rows, was.sizes);
  c.stick = true;
  c.placed(now.rows, now.sizes);
  assert.deepEqual(went, ["bottom", "bottom"]);
});
