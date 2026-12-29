import { test } from "node:test";
import assert from "node:assert/strict";
import { clip } from "../agents/steps.js";

test("clip: an emoji at the limit is kept whole, never half a surrogate pair", () => {
  const overByOneCodePoint = `${"a".repeat(88)}😀😀😀`;
  assert.equal([...overByOneCodePoint].length, 91);
  assert.equal(overByOneCodePoint.length, 94, "the limit falls inside a surrogate pair when counted in units");
  const out = clip(overByOneCodePoint, 90);
  assert.equal(out, `${"a".repeat(88)}😀…`);
  assert.equal([...out].length, 90);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(out), "no lone high surrogate");
  assert.equal(clip(`${"a".repeat(88)}😀😀`, 90), `${"a".repeat(88)}😀😀`, "90 code points fit, though 92 units");
});

test("clip: whitespace collapses and trims; 90 code points by default; null is empty", () => {
  assert.equal(clip("  a\t b\n\nc  "), "a b c");
  assert.equal(clip("x".repeat(90)), "x".repeat(90));
  assert.equal(clip("x".repeat(91)), `${"x".repeat(89)}…`);
  assert.equal(clip(null), "");
});
