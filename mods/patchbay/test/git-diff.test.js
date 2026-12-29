import { test } from "node:test";
import assert from "node:assert/strict";
import { splitRows, changeCount } from "../lib/git-diff.js";

const side = (n, text, kind) => ({ n, text, kind });

test("splitRows: unchanged lines pair up with numbers on both sides", () => {
  assert.deepEqual(splitRows({ oldStart: 3, newStart: 5, lines: [" a", " b"] }), [
    { left: side(3, "a", "same"), right: side(5, "a", "same") },
    { left: side(4, "b", "same"), right: side(6, "b", "same") },
  ]);
});

test("splitRows: a deletion beside an addition is one row, the shorter side padded with null", () => {
  assert.deepEqual(splitRows({ oldStart: 1, newStart: 1, lines: ["-a", "-b", "+c"] }), [
    { left: side(1, "a", "del"), right: side(1, "c", "add") },
    { left: side(2, "b", "del"), right: null },
  ]);
  assert.deepEqual(splitRows({ oldStart: 1, newStart: 1, lines: ["+a", "+b", "-c"] }), [
    { left: side(1, "c", "del"), right: side(1, "a", "add") },
    { left: null, right: side(2, "b", "add") },
  ]);
});

test("splitRows: numbers keep counting across same and change runs on each side", () => {
  assert.deepEqual(splitRows({ oldStart: 5, newStart: 7, lines: [" x", "-y", "+z", " w"] }), [
    { left: side(5, "x", "same"), right: side(7, "x", "same") },
    { left: side(6, "y", "del"), right: side(8, "z", "add") },
    { left: side(7, "w", "same"), right: side(9, "w", "same") },
  ]);
});

test("splitRows: an empty hunk gives no rows; an unknown sign reads as an unchanged line", () => {
  assert.deepEqual(splitRows({ oldStart: 1, newStart: 1, lines: [] }), []);
  assert.deepEqual(splitRows({ oldStart: 1, newStart: 1, lines: ["?x"] }), [
    { left: side(1, "x", "same"), right: side(1, "x", "same") },
  ]);
});

test("changeCount: one per change run, however many lines it has, summed over hunks", () => {
  assert.equal(changeCount([{ lines: ["-a", "+b"] }, { lines: [" x"] }, { lines: ["-a", "-b", "+c"] }]), 2);
  assert.equal(changeCount([{ lines: ["-a", " x", "+b"] }]), 2);
  assert.equal(changeCount([{ lines: [" a", " b"] }]), 0);
  assert.equal(changeCount([]), 0);
});
test("a change row is modified when both sides have a line, added with only the new one, gone with only the old one", async () => {
  const { rowKind } = await import("../lib/git-diff.js");
  const L = { n: 1, text: "a", kind: "del" }, R = { n: 1, text: "b", kind: "add" }, S = { n: 1, text: "c", kind: "same" };
  assert.deepEqual([rowKind({ left: L, right: R }), rowKind({ left: null, right: R }), rowKind({ left: L, right: null }), rowKind({ left: S, right: S })],
    ["mod", "add", "gone", "same"]);
});

test("inside a modified pair only the differing middle is marked, as IDEA marks changed words", async () => {
  const { wordSpan } = await import("../lib/git-diff.js");
  assert.deepEqual(wordSpan("for dir in x; do", "for dir in x; do [ -f m ] || continue"), { left: [16, 16], right: [16, 37] });
  assert.deepEqual(wordSpan("value = 1", "value = 22"), { left: [8, 9], right: [8, 10] });
});
