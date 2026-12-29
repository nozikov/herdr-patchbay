import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import { hold, isHeld } from "../lib/hold.js";

mock.timers.enable({ apis: ["Date"], now: 1000 });
after(() => mock.timers.reset());

test("a hold keeps others out until it is freed", () => {
  const view = {};
  const first = hold(view, "a", 100);
  assert.equal(first.lost, false);
  assert.equal(hold(view, "a", 100), null);
  assert.ok(hold(view, "b", 100), "another name is another hold");
  assert.equal(isHeld(view, "a"), true);
  first.free();
  assert.equal(isHeld(view, "a"), false);
  assert.equal(hold(view, "a", 100).lost, false);
});

test("a hold nobody freed, its script having been stopped, ends by the clock and tells the next one so; its late end leaves the next one alone", () => {
  const view = {};
  const dead = hold(view, "a", 100);
  mock.timers.setTime(Date.now() + 99);
  assert.equal(hold(view, "a", 100), null);
  mock.timers.setTime(Date.now() + 1);
  assert.equal(isHeld(view, "a"), false);
  const next = hold(view, "a", 100);
  assert.equal(next.lost, true);
  assert.equal(dead.held(), false);
  dead.free();
  dead.longer(9999);
  assert.equal(next.held(), true);
  assert.equal(isHeld(view, "a"), true);
});

test("work that goes on makes its hold longer", () => {
  const view = {};
  const long = hold(view, "a", 100);
  mock.timers.setTime(Date.now() + 90);
  long.longer(100);
  mock.timers.setTime(Date.now() + 90);
  assert.equal(isHeld(view, "a"), true);
});
