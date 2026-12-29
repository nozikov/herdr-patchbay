import { test, after } from "node:test";
import assert from "node:assert/strict";
import "./stubs/hooks.mjs";
import { state } from "./stubs/ui.mjs";

const { designPx, designSize } = await import("../zoom.js");
const { frame } = await import("../ui/frame.js");
const { measurer } = await import("../ui/list.js");
const { default: Chat } = await import("../main.js");

after(() => { state.settings = undefined; state.capture = false; state.handlers = undefined; });

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("a size the window reports at zoom 1.1 is 1.1 times the size the chat draws with", () => {
  state.settings = { zoom: 1.1 };
  near(designPx(1100), 1000);
  const size = designSize({ width: 1100, height: 550 });
  near(size.width, 1000);
  near(size.height, 500);
});

test("without a zoom, or with a broken one, sizes are taken as they are", () => {
  for (const zoom of [undefined, 0, -2, "x", Number.NaN]) {
    state.settings = { zoom };
    assert.equal(designPx(640), 640);
  }
  state.settings = { zoom: 1.1 };
  assert.equal(designPx(undefined), undefined);
});

function captured(draw) {
  state.capture = true;
  state.handlers = [];
  draw();
  state.capture = false;
  return state.handlers;
}

function thrownBy(draw) {
  try { draw(); } catch (e) { return e; }
  return null;
}

function chatOf() {
  const chat = Object.create(Chat.prototype);
  chat.initList();
  Object.assign(chat, { side: false, pinned: false, files: [], queues: new Map(), tk: { color: {}, size: {}, text: {} } });
  return chat;
}

test("the band under a message is placed by the chat's own width, not the zoomed one the window reports", () => {
  state.settings = { zoom: 1.1 };
  const chat = chatOf();
  const tk = { color: {}, size: {}, text: {} };
  const handlers = captured(() => thrownBy(() => frame(chat, tk, null)));
  const resize = handlers.find(([name]) => name === "on_size_change");
  assert.ok(resize, "the frame listens for its size");
  resize[1]({ width: 1100, height: 880 }, { notify() {} });
  near(chat.width, 1000);
  near(chat.height, 800);
  const press = handlers.find(([name]) => name === "on_mouse_down");
  press[2]({ local_position: { x: 330, y: 110 } });
  near(chat.press.x, 300);
  near(chat.press.y, 100);
});

test("a row's measured height is kept in the chat's units, so a long answer's room is not a tenth too tall", () => {
  state.settings = { zoom: 1.1 };
  const chat = chatOf();
  chat.row = () => null;
  chat.range = { start: 0, end: 1 };
  const handlers = captured(() => measurer(chat, [{ id: "a1", kind: "agent" }], ["a1"], {}));
  const sized = handlers.find(([name]) => name === "on_size_change");
  sized[1]({ width: 700, height: 1650 }, { notify() {} });
  near(chat.heights.get("a1"), 1500);
});
