import "./stubs/hooks.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";

const { sizesOf, measurer, onWheel, listBody } = await import("../ui/list.js");
const { diffShown, DIFF_LINES } = await import("../ui/look.js");
const { default: Chat } = await import("../main.js");
const { RowHeights } = await import("../row-heights.js");

after(() => { state.capture = false; state.handlers = undefined; });

const cxOf = () => { const cx = { n: 0, notify() { cx.n++; }, timer: { after() {} } }; return cx; };

function listChat(over = {}) {
  const c = chat({ box: { value: () => "" }, files: [], cmds: [], pinned: true, ...over });
  c.heights.widthChanged(900);
  c.bottoms = 0;
  c.scroll = { scroll_to_bottom() { c.bottoms++; }, scroll_to_item() {} };
  c.busy = () => null;
  return c;
}

function handlersOf(draw) {
  state.capture = true;
  state.handlers = [];
  try { draw(); } finally { state.capture = false; }
  return state.handlers;
}

function measuring(n) {
  const c = Object.create(Chat.prototype);
  c.initList();
  const drawn = [];
  c.row = (x) => { drawn.push(x.id); return null; };
  const rows = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, kind: "gap" }));
  return { c, rows, keys: rows.map((r) => r.id), drawn };
}

test("every row's size is a real positive number, at most 40000: one NaN, zero or runaway height leaves the whole list blank", () => {
  const heights = new RowHeights();
  for (const [key, height] of [["a", Number.NaN], ["b", 0], ["c", -1], ["d", Infinity], ["e", 50000], ["f", 30]]) heights.set(key, height);
  const c = { heights, guess: () => 44 };
  const keys = ["a", "b", "c", "d", "e", "f", "g"];
  assert.deepEqual(sizesOf(c, keys.map((id) => ({ id })), keys), [60, 60, 60, 60, 40000, 30, 44]);
});

test("a row measured in the last 4 s is measured again though it is off screen, as markdown can lay out a moment after its first frame", () => {
  const { c, rows, keys, drawn } = measuring(20);
  const now = Date.now();
  const ago = { r3: 1000, r5: 5000 };
  for (const k of keys) c.heights.set(k, 30, now - (ago[k] ?? 60000));
  c.range = { start: 15, end: 17 };
  measurer(c, rows, keys, {});
  assert.deepEqual(drawn, ["r3", "r13", "r14", "r15", "r16", "r17", "r18"]);
});

test("rows never measured go first, at most 30 a drawing, nearest the anchored row while it holds, else the first on screen", () => {
  const { c, rows, keys, drawn } = measuring(50);
  const onScreenMeasured = keys.slice(41, 46);
  for (const k of onScreenMeasured) c.heights.set(k, 30, Date.now() - 60000);
  c.range = { start: 40, end: 45 };
  c.anchor = { id: "r10", until: Date.now() + 3000 };
  measurer(c, rows, keys, {});
  assert.equal(drawn[0], "r10");
  assert.deepEqual(new Set(drawn.slice(0, 30)), new Set(keys.slice(0, 30)));
  assert.deepEqual(drawn.slice(30), onScreenMeasured);
  c.anchor.until = Date.now() - 1;
  drawn.length = 0;
  measurer(c, rows, keys, {});
  assert.equal(drawn[0], "r40");
  assert.equal(drawn.length, 35);
  assert.deepEqual(drawn.slice(30), onScreenMeasured);
});

function wheeled(over = {}) {
  const c = { pinned: true, range: { start: 5, end: 10 }, seen: 0, earlier: 0, placeLetGo() {}, leaveFiles() {}, ...over };
  c.placeSeen = () => { c.seen++; };
  c.loadEarlier = () => { c.earlier++; };
  return c;
}
const wheel = (c, y) => onWheel(c, Array.from({ length: 10 }))({ delta: { y } }, cxOf());

test("the list does not say where it is scrolled: the wheel moves the chat's own estimate, never above the top", () => {
  const c = wheeled({ scrollTop: 100 });
  wheel(c, 30);
  assert.equal(c.scrollTop, 70);
  wheel(c, -50);
  assert.equal(c.scrollTop, 120);
  wheel(c, 200);
  assert.equal(c.scrollTop, 0);
});

test("the wheel up to read stops following the newest; down with the last row on screen follows again and marks the place seen", () => {
  const c = wheeled();
  wheel(c, 10);
  assert.equal(c.pinned, false);
  c.range = { start: 3, end: 8 };
  wheel(c, -10);
  assert.equal(c.pinned, false);
  c.range = { start: 5, end: 10 };
  wheel(c, -10);
  assert.equal(c.pinned, true);
  assert.equal(c.seen, 1);
});

test("the wheel up near the list's top loads an earlier page before the top is reached; with no range drawn yet it does not", () => {
  const c = wheeled({ range: { start: 25, end: 30 } });
  wheel(c, 10);
  assert.equal(c.earlier, 0);
  c.range = { start: 24, end: 30 };
  wheel(c, 10);
  assert.equal(c.earlier, 1);
  c.range = null;
  wheel(c, 10);
  assert.equal(c.earlier, 1);
});

test("rows take no hover of their own: the list redraws once per 6 px the pointer moves, and once when it leaves", () => {
  const c = listChat();
  const h = handlersOf(() => listBody(c, c.rows(), c.tk));
  const move = h.find(([name]) => name === "on_mouse_move")[1];
  const hover = h.find(([name]) => name === "on_hover")[1];
  const cx = cxOf();
  move({ local_position: { y: 1 } }, cx);
  move({ local_position: { y: 5 } }, cx);
  assert.equal(cx.n, 1);
  move({ local_position: { y: 6 } }, cx);
  assert.equal(cx.n, 2);
  hover(false, cx);
  assert.equal(cx.n, 3);
  assert.equal(c.hoverBand, null);
});

test("what sits under the list changed (a note, the files): the list's height changed, so a list on the newest goes to the bottom again", () => {
  const c = listChat();
  listBody(c, c.rows(), c.tk);
  const first = c.bottoms;
  listBody(c, c.rows(), c.tk);
  assert.equal(c.bottoms, first);
  c.note = { text: "kept" };
  listBody(c, c.rows(), c.tk);
  assert.equal(c.bottoms, first + 1);
  c.pinned = false;
  c.files = [{ path: "/a" }];
  listBody(c, c.rows(), c.tk);
  assert.equal(c.bottoms, first + 1);
});

test("on the newest, the scroll estimate is the rows' whole height less the list's own inside its 8 px top", () => {
  const c = listChat({ listH: 300 });
  const rows = c.rows();
  listBody(c, rows, c.tk);
  const total = sizesOf(c, rows, rows.map((x) => c.key(x))).reduce((a, b) => a + b, 0);
  assert.ok(total > 300);
  assert.equal(c.scrollTop, total - 292);
});

test("the first row drawn bounds where the list is scrolled: the estimate is kept inside it", () => {
  const c = listChat();
  const rows = c.rows();
  const sizes = rows.map(() => 40);
  const at = (top) => { c.scrollTop = top; c.rangeRows(rows, sizes, { start: 3, end: 5 }, c.tk); return c.scrollTop; };
  assert.equal(at(0), 120);
  assert.equal(at(150), 150);
  assert.equal(at(160), 120);
});

test("a new width forgets the heights and draws the rows under new ids, as a reply's words keep the width they were first laid out at", () => {
  const c = listChat();
  const rows = c.rows();
  const sizes = rows.map(() => 40);
  const real = c.row.bind(c);
  const drawnAs = [];
  c.row = (x, tk, prefix, unseen) => { if (!unseen) drawnAs.push(prefix); return real(x, tk, prefix, unseen); };
  c.heights.set("kept", 50);
  listBody(c, rows, c.tk);
  c.rangeRows(rows, sizes, { start: 0, end: 1 }, c.tk);
  assert.equal(c.heights.get("kept"), 50);
  c.width = 700;
  listBody(c, rows, c.tk);
  c.rangeRows(rows, sizes, { start: 0, end: 1 }, c.tk);
  assert.equal(c.heights.has("kept"), false);
  assert.deepEqual(drawnAs, ["v0-", "v1-"]);
});

test("the list drew nothing while it has rows: the heights are forgotten and it goes to the newest again", () => {
  const { c } = measuring(0);
  c.heights.set("a", 9);
  Object.assign(c, { anchor: { id: "a", until: Date.now() + 3000 }, pinned: false, stick: false });
  const cx = cxOf();
  c.watchBlank(cx);
  assert.equal(cx.n, 0);
  assert.equal(c.heights.size, 1);
  c.blankSince = Date.now() - 1100;
  c.watchBlank(cx);
  assert.equal(cx.n, 1);
  assert.deepEqual([c.heights.size, c.measureGen, c.anchor, c.pinned, c.stick, c.blankSince], [0, 1, null, true, true, null]);
});

test("a diff shows at most 14 lines, each side keeping at least half when it has that many; the call's own cut lines count in «N more»", () => {
  const lines = (n, p) => Array.from({ length: n }, (_, i) => `${p}${i}`);
  const sides = (diff) => { const d = diffShown(diff); return [d.del.length, d.add.length, d.more]; };
  assert.equal(DIFF_LINES, 14);
  assert.deepEqual(sides({ del: lines(20, "d"), add: lines(20, "a") }), [7, 7, 26]);
  assert.deepEqual(sides({ del: lines(3, "d"), add: lines(20, "a") }), [3, 11, 9]);
  assert.deepEqual(sides({ del: lines(20, "d"), add: lines(2, "a") }), [12, 2, 8]);
  assert.deepEqual(sides({ del: lines(2, "d"), add: lines(2, "a"), more: 5 }), [2, 2, 5]);
});
