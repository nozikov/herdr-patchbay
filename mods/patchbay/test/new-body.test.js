import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { bodyMaxOf } = await import("../ui/new-session.js");

test("Herdr cuts a popup at 85% of the window, so the form's middle takes what the head and the buttons leave of it", () => {
  assert.equal(bodyMaxOf(821, 1, 28), Math.floor(821 * 0.85) - 48 - 28 - 24 - 4);
  assert.equal(bodyMaxOf(821, 1.25, 28), Math.floor((821 * 0.85) / 1.25) - 104);
  assert.equal(bodyMaxOf(821, undefined, 28), bodyMaxOf(821, 1, 28));
  assert.equal(bodyMaxOf(200, 1, 28), 112, "a tiny window still shows a few rows");
  assert.equal(bodyMaxOf(undefined, 1, 28), null);
});
