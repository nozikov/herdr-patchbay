import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildBoard } from "../lib/tasks.js";

const reviveMapsAndSets = (k, v) => {
  if (v && typeof v === "object" && Object.hasOwn(v, "$map")) return new Map(v.$map);
  if (v && typeof v === "object" && Object.hasOwn(v, "$set")) return new Set(v.$set);
  return v;
};
const cases = JSON.parse(readFileSync(new URL("./fixtures/board-json.json", import.meta.url), "utf8"));

test("board-json: every captured board input gives the same board JSON, key order included, as the Tasks window compares boards as JSON", () => {
  assert.equal(cases.length, 71);
  for (const [n, { input, board }] of cases.entries()) {
    const [snapshot, opts] = JSON.parse(JSON.stringify(input), reviveMapsAndSets);
    assert.equal(JSON.stringify(buildBoard(snapshot, opts)), board, `case ${n}`);
  }
});

test("board-json: the cases cover all four columns, more, summary and badge", () => {
  const boards = cases.map((c) => JSON.parse(c.board));
  for (const b of boards) assert.deepEqual(b.columns.map((c) => c.id), ["todo", "doing", "mine", "review"]);
  for (const id of ["review", "doing", "mine", "todo"]) assert.ok(boards.some((b) => b.columns.find((c) => c.id === id).cards.length), id);
  for (const k of ["fresh", "old", "blocked", "rest"]) assert.ok(boards.some((b) => b.columns.some((c) => c.more[k] > 0)), k);
  for (const k of ["mrs", "comments", "tasks"]) assert.ok(boards.some((b) => b.summary[k] > 0), k);
  assert.ok(boards.some((b) => b.badge > 0));
  const cards = boards.flatMap((b) => b.columns.flatMap((c) => c.cards));
  assert.ok(cards.some((c) => c.note?.key === "tasks.note.working"), "a working note");
  assert.ok(cards.some((c) => c.program != null), "a card with its session's program");
});
