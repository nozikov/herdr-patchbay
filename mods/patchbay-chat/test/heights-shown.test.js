import { test, after } from "node:test";
import assert from "node:assert/strict";
import "./stubs/hooks.mjs";
import { state } from "./stubs/ui.mjs";

const { measurer } = await import("../ui/list.js");
const { default: Chat } = await import("../main.js");

after(() => { state.settings = undefined; });

function chatOf() {
  const chat = Object.create(Chat.prototype);
  chat.initList();
  Object.assign(chat, { addr: null, side: false, pinned: true, shown: false, row: () => null });
  return chat;
}

const notified = () => { const cx = { n: 0, notify() { cx.n++; }, timer: { after() {} } }; return cx; };

test("heights measured while the chat was hidden behind the terminal are not kept once it shows: the rows are measured again", () => {
  const chat = chatOf();
  chat.heights.set("a1", 9);
  const gen = chat.measureGen;
  Object.assign(chat, { isShown: () => true, takeKeys() {}, wakeUp() {}, placeShown() {}, placeLeave() {} });
  chat.watchShown(notified());
  assert.equal(chat.heights.size, 0);
  assert.equal(chat.measureGen, gen + 1);
  assert.equal(chat.stick, true);
});

test("the measuring copy of a row gets a new id with every forgetting, so its words are laid out anew", () => {
  const chat = chatOf();
  const prefixes = [];
  chat.row = (_x, _t, pre) => { prefixes.push(pre); return null; };
  measurer(chat, [{ id: "a1", kind: "agent" }], ["a1"], {});
  chat.forgetHeights();
  measurer(chat, [{ id: "a1", kind: "agent" }], ["a1"], {});
  assert.notEqual(prefixes[0], prefixes[1]);
});

test("rows that came on screen after the last drawing are measured again without waiting for the person to scroll", () => {
  const chat = chatOf();
  chat.shown = true;
  chat.range = { start: 0, end: 1 };
  measurer(chat, [{ id: "a1", kind: "agent" }, { id: "a2", kind: "agent" }], ["a1", "a2"], {});
  const same = notified();
  chat.watchMeasured(same);
  assert.equal(same.n, 0);
  chat.range = { start: 1, end: 2 };
  const moved = notified();
  chat.watchMeasured(moved);
  assert.equal(moved.n, 1);
});

test("a hidden chat does not redraw to measure", () => {
  const chat = chatOf();
  chat.range = { start: 0, end: 1 };
  measurer(chat, [{ id: "a1", kind: "agent" }], ["a1"], {});
  chat.range = { start: 3, end: 4 };
  const cx = notified();
  chat.watchMeasured(cx);
  assert.equal(cx.n, 0);
});

test("the window's zoom changed while the chat was open: its width follows, so the rows are measured at the new width", () => {
  const chat = chatOf();
  chat.shown = true;
  state.settings = { zoom: 1.1 };
  chat.frameReported = { width: 1100, height: 880 };
  const first = notified();
  chat.watchZoom(first);
  assert.equal(first.n, 0);
  state.settings = { zoom: 1 };
  const changed = notified();
  chat.watchZoom(changed);
  assert.equal(changed.n, 1);
  assert.equal(chat.width, 1100);
  assert.equal(chat.height, 880);
  const still = notified();
  chat.watchZoom(still);
  assert.equal(still.n, 0);
});

function sizeHandlers(draw) {
  state.capture = true;
  state.handlers = [];
  draw();
  state.capture = false;
  return state.handlers.filter(([name]) => name === "on_size_change").map(([, handler]) => handler);
}

test("a reply whose words are not laid out yet measures as empty: that is not taken for its height, the guess stays", () => {
  const chat = chatOf();
  const row = { id: "a1", kind: "agent", text: "long ".repeat(800) };
  const [sized] = sizeHandlers(() => measurer(chat, [row], ["a1"], {}));
  sized({ width: 700, height: 8 }, notified());
  assert.equal(chat.heights.has("a1"), false);
  sized({ width: 700, height: 1687.5 }, notified());
  assert.equal(chat.heights.get("a1"), 1687.5);
});

test("a row without words keeps a small measured height", () => {
  const chat = chatOf();
  const [sized] = sizeHandlers(() => measurer(chat, [{ id: "g1", kind: "gap" }], ["g1"], {}));
  sized({ width: 700, height: 8 }, notified());
  assert.equal(chat.heights.get("g1"), 8);
});

test("a long reply measured before its words are laid out stays folded: an empty drawing is not its drawn height", () => {
  const chat = chatOf();
  Object.assign(chat, { natural: new Map(), tk: { color: {}, size: {}, text: {} }, gutter: () => 24 });
  delete chat.row;
  const row = { id: "a1", kind: "agent", text: "long ".repeat(800), clip: 420 };
  const handlers = sizeHandlers(() => chat.row(row, chat.tk, "m0-", true));
  const cx = notified();
  for (const sized of handlers) sized({ width: 700, height: 0 }, cx);
  assert.equal(chat.natural.has("a1"), false);
  for (const sized of handlers) sized({ width: 700, height: 1687 }, cx);
  assert.equal(chat.natural.get("a1"), 1687);
});

test("a one-line row that is not markdown (a turn's time, a day) keeps its measured height though it is under a line of a reply", () => {
  const chat = chatOf();
  const [sized] = sizeHandlers(() => measurer(chat, [{ id: "t1", kind: "turn", text: "8m 0s" }], ["t1"], {}));
  sized({ width: 700, height: 20 }, notified());
  assert.equal(chat.heights.get("t1"), 20);
});
