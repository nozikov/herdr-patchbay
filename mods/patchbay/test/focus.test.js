import { test } from "node:test";
import assert from "node:assert/strict";
import { focusWhenShown } from "../roles/focus.js";

function field(dropped) {
  const input = { calls: 0, listeners: [], on: (name, fn) => name === "focus" && input.listeners.push(fn) };
  input.focus = () => { input.calls++; if (input.calls > dropped) for (const fn of input.listeners) fn(); };
  return input;
}

function clock() {
  const due = [];
  return { cx: { timer: { after: (ms, fn) => due.push([ms, fn]) } }, run: () => { for (const [, fn] of due.sort((a, b) => a[0] - b[0])) fn(); } };
}

test("Herdr drops the focus a window asks for before it is shown: it is asked again until the field takes it", () => {
  const input = field(2);
  const { cx, run } = clock();
  focusWhenShown(cx, () => input);
  run();
  assert.equal(input.calls, 3);
  assert.equal(input.listeners.length, 1);
});

test("a field that took the focus is left alone, so a person who moved on is not pulled back", () => {
  const input = field(0);
  const { cx, run } = clock();
  focusWhenShown(cx, () => input);
  run();
  assert.equal(input.calls, 1);
});

test("the field asked for is the one the window wants now, and none when it wants none", () => {
  const name = field(9), project = field(0);
  const { cx, run } = clock();
  let wanted = name;
  focusWhenShown(cx, () => wanted);
  wanted = project;
  run();
  assert.deepEqual([name.calls, project.calls], [1, 1]);
  const none = clock();
  focusWhenShown(none.cx, () => null);
  none.run();
});
