import { test } from "node:test";
import assert from "node:assert/strict";
import { PLACES, PLACES_MAX, push, back, forward } from "../lib/places.js";

const at = (line, path = "/r/A.java") => ({ path, root: "/r", on: null, line, space: "sp1" });

test("the places live in one shared value, a stack per space", () => {
  assert.equal(PLACES, "patchbay.code.places");
  assert.equal(PLACES_MAX, 50);
});

test("back and forward walk the visited places and stop at both ends", () => {
  let stack = push(push(undefined, at(30)), at(23));
  let step = back(stack);
  assert.deepEqual(step.place, at(30));
  assert.equal(back(step.stack).place, null);
  step = forward(step.stack);
  assert.deepEqual(step.place, at(23));
  assert.equal(forward(step.stack).place, null);
  stack = step.stack;
  assert.deepEqual(back(stack).stack.items, stack.items);
});

test("a jump after going back drops the places ahead, as a browser does", () => {
  const stack = back(push(push(push(undefined, at(1)), at(2)), at(3))).stack;
  const after = push(stack, at(9));
  assert.deepEqual(after.items.map(p => p.line), [1, 2, 9]);
  assert.equal(forward(after).place, null);
});

test("the place a jump starts from is not stored twice when it is where the last jump landed", () => {
  const stack = push(push(push(undefined, at(30)), at(23)), at(23));
  assert.deepEqual(stack.items.map(p => p.line), [30, 23]);
  assert.equal(push(stack, at(23, "/r/B.java")).items.length, 3);
});

test("push keeps the last 50 places of a space", () => {
  let stack;
  for (let line = 1; line <= 60; line++) stack = push(stack, at(line));
  assert.equal(stack.items.length, 50);
  assert.equal(stack.items[0].line, 11);
  assert.equal(stack.at, 49);
  assert.equal(back(stack).place.line, 59);
});
