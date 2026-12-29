import { test } from "node:test";
import assert from "node:assert/strict";
import { remembered, rememberedPer } from "../lib/memo.js";

test("remembered: the work for one text is done once while it is kept, and what is kept is bounded", () => {
  const done = [];
  const upper = remembered((x) => { done.push(x); return x.toUpperCase(); }, 3);
  assert.deepEqual(["a", "b", "a", "b", "c", "a"].map(upper), ["A", "B", "A", "B", "C", "A"]);
  assert.deepEqual(done, ["a", "b", "c"]);
  upper("d");
  assert.equal(upper("a"), "A");
  assert.deepEqual(done, ["a", "b", "c", "d", "a"]);
});

test("remembered: an answer of null is remembered too", () => {
  let asked = 0;
  const none = remembered(() => { asked++; return null; });
  none("x");
  assert.equal(none("x"), null);
  assert.equal(asked, 1);
});

test("rememberedPer: what is remembered belongs to one config; a new config starts anew", () => {
  const done = [];
  const named = rememberedPer((config, key) => { done.push(key); return `${config.name}/${key}`; });
  const a = { name: "a" }, b = { name: "b" };
  assert.deepEqual([named(a, "x"), named(a, "x"), named(b, "x"), named(a, null)], ["a/x", "a/x", "b/x", "a/null"]);
  assert.deepEqual(done, ["x", "x", null]);
});
