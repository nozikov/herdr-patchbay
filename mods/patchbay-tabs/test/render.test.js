import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot } from "./render-snapshot.mjs";
import { state, resetHost, tree, div } from "./stubs/ui.mjs";

const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/render-calls.json", import.meta.url), "utf8"));

test("every scene draws the same calls and its handlers do the same as the code before render was split (fixtures/render-calls.json)", () => {
  assert.deepEqual(snapshot(), FIXTURE);
});

test("the stand-in's tree is { k, a, c } per element with each builder call as [method, ...args]; a handler is \"<fn>\" and lands in state.handlers as [path, method, args, fn]", () => {
  resetHost();
  const onClick = () => {};
  const drawn = tree(div().id("box").child(div("x")).on_click(onClick));
  assert.deepEqual(drawn, { k: "div", a: [], c: [["id", "box"], ["child", { k: "div", a: ["x"], c: [] }], ["on_click", "<fn>"]] });
  assert.deepEqual(state.handlers, [["root.2.0", "on_click", [], onClick]]);
  resetHost();
});
