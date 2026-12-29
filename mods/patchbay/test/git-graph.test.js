import { test } from "node:test";
import assert from "node:assert/strict";
import { graphRows, LANE_HUES, laneHue } from "../lib/git-graph.js";
import { HUES } from "../lib/config.js";

test("graphRows: a straight line stays in one lane, down from the tip to the root", () => {
  const { rows, width } = graphRows([{ id: "c", parents: ["b"] }, { id: "b", parents: ["a"] }, { id: "a", parents: [] }]);
  assert.equal(width, 1);
  assert.deepEqual(rows, [
    { col: 0, up: false, down: true, joins: [], forks: [], through: [] },
    { col: 0, up: true, down: true, joins: [], forks: [], through: [] },
    { col: 0, up: true, down: false, joins: [], forks: [], through: [] },
  ]);
});

test("graphRows: two tips over one base open a second lane and join it back at the base", () => {
  const { rows, width } = graphRows([{ id: "t1", parents: ["b"] }, { id: "t2", parents: ["b"] }, { id: "b", parents: [] }]);
  assert.equal(width, 2);
  assert.deepEqual(rows[0], { col: 0, up: false, down: true, joins: [], forks: [], through: [] });
  assert.deepEqual(rows[1], { col: 1, up: false, down: true, joins: [], forks: [], through: [0] });
  assert.deepEqual(rows[2], { col: 0, up: true, down: false, joins: [1], forks: [], through: [] });
});

test("graphRows: a merge forks a lane for the second parent and both lanes reach the shared root", () => {
  const { rows, width } = graphRows([{ id: "m", parents: ["a", "b"] }, { id: "a", parents: ["r"] },
    { id: "b", parents: ["r"] }, { id: "r", parents: [] }]);
  assert.equal(width, 2);
  assert.deepEqual(rows[0], { col: 0, up: false, down: true, joins: [], forks: [1], through: [] });
  assert.deepEqual(rows[1], { col: 0, up: true, down: true, joins: [], forks: [], through: [1] });
  assert.deepEqual(rows[2], { col: 1, up: true, down: true, joins: [], forks: [], through: [0] });
  assert.deepEqual(rows[3], { col: 0, up: true, down: false, joins: [1], forks: [], through: [] });
});

test("graphRows: no commits give no rows and the minimal width; a commit without parents ends its lane", () => {
  assert.deepEqual(graphRows([]), { rows: [], width: 1 });
  assert.deepEqual(graphRows([{ id: "x" }]), { rows: [{ col: 0, up: false, down: false, joins: [], forks: [], through: [] }], width: 1 });
});

test("laneHue: the lane palette is the fixed hue order and wraps around", () => {
  assert.deepEqual([...LANE_HUES], [HUES[2], HUES[6], HUES[4], HUES[7], HUES[5], HUES[8]]);
  assert.equal(laneHue(0), HUES[2]);
  assert.equal(laneHue(LANE_HUES.length), laneHue(0));
  assert.equal(laneHue(LANE_HUES.length + 1), laneHue(1));
});