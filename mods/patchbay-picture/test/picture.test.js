import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";

const { default: Picture } = await import("../main.js");
const COLOR = { fg: "a", fg2: "b", fg3: "c", raise: "d", panel: "e", canvas: "f" };
const opened = (over = {}) => {
  resetHost({ props: { path: "data/p.png", w: 640, h: 400, name: "a.png", color: COLOR, size: { r: 8, rBox: 10, icon: 16 }, overlay: "ov7", ...over } });
  const v = Object.create(Picture.prototype);
  v.init(null, { focus_handle: () => ({ focus() {} }), timer: { after: (_ms, fn) => fn() } });
  return v;
};

test("the picture is drawn in the size it was given, and both a press on it and the cross close the window", () => {
  const drawn = tree(opened().render());
  assert.match(JSON.stringify(drawn), /"image","a":\["data\/p\.png"\],"c":\[\["w",640\],\["h",400\]/);
  for (const press of state.handlers.filter((f) => f.length !== 1)) press(null, { stop_propagation() {} });
  assert.deepEqual(state.closed, ["ov7", "ov7"]);
});

test("the lower corners are round for a picture narrower than the window too", () => {
  const body = JSON.stringify(tree(opened({ w: 100 }).render())).split("pb-picture-body")[1];
  assert.match(body.split('"image"')[0], /\["rounded_b",10\]/);
});

test("without a picture it draws an empty block instead of failing", () => {
  assert.doesNotThrow(() => tree(opened({ path: null }).render()));
});
