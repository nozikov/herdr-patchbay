import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { pastedName } = await import("../attach.js");

test("pastedName, a big paste's chip name: a short first line as it is, a long one clipped to 40 code points with …", () => {
  assert.equal(pastedName("a  b"), "a  b");
  assert.equal(pastedName("x".repeat(40)), "x".repeat(40));
  assert.equal(pastedName("x".repeat(41)), `${"x".repeat(39)}…`);
});

test("pastedName: an emoji at the limit is kept whole, never half a surrogate pair", () => {
  assert.equal(pastedName(`${"a".repeat(38)}😀😀😀`), `${"a".repeat(38)}😀…`, "41 code points (44 UTF-16 units) not clipped to 39 and a whole emoji");
  assert.equal(pastedName(`${"a".repeat(38)}😀😀`), `${"a".repeat(38)}😀😀`, "40 code points fit");
});
