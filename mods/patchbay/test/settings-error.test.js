import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, div } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";

const { errorLine, withError } = await import("../ui/settings-error.js");
const c = tokens(true).color;
const calls = (name) => state.calls.filter((x) => x[0] === name);

test("errorLine: nothing without a text", () => assert.equal(errorLine(c, null), null));

test("errorLine: 11 px, 16 px line, the wait colour, the text", () => {
  reset();
  assert.ok(errorLine(c, "x"));
  assert.deepEqual(calls("text_size"), [["text_size", 11]]);
  assert.deepEqual(calls("line_height"), [["line_height", "16px"]]);
  assert.deepEqual(calls("text_color"), [["text_color", c.wait]]);
  assert.deepEqual(state.texts, ["x"]);
});

test("withError: the control alone without a text, the control and the line with one", () => {
  const control = div();
  reset();
  withError(control, null, c);
  assert.equal(calls("child").length, 1);
  assert.deepEqual(state.texts, []);
  reset();
  withError(control, "x", c);
  assert.equal(calls("child").length, 3, "the control, the line, and the line's text");
  assert.deepEqual(state.texts, ["x"]);
  assert.deepEqual(calls("gap"), [["gap", 2]]);
});
