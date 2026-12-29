import { test } from "node:test";
import assert from "node:assert/strict";
import { RowHeights } from "../row-heights.js";

const keys = Array.from({ length: 10 }, (_, i) => `k${i}`);
const all = keys.map((_, i) => i);

test("every unmeasured row of a short list is measured, wherever the longer list before it had been scrolled to", () => {
  for (const near of [0, 5, 9, 10, 15, 500]) {
    const due = new RowHeights().toMeasure(keys, { near, shown: { start: near, end: near + 3 } });
    assert.deepEqual([...due].sort((a, b) => a - b), all, `near ${near}`);
    assert.equal(due[0], Math.min(near, 9));
  }
});

test("a list with no rows asks for nothing", () => {
  assert.deepEqual(new RowHeights().toMeasure([], { near: 7, shown: null }), []);
});
