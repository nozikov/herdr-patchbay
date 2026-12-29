import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { antigravityParser } from "../lib/antigravity-log.js";

const ID = "97664357-4850-40b5-b284-d6bbbc1db3ba";
const LINES = readFileSync(new URL("./fixtures/antigravity/basic.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);
const factsAfter = (lines) => {
  const p = antigravityParser(ID);
  for (const l of lines) p.push(l);
  return p.facts();
};

test("the log is facts: the last reply and its time, the person's turns, the state of the turn", () => {
  const f = factsAfter(LINES.slice(0, 7));
  assert.deepEqual([f.id, f.agent, f.turns, f.turnState, f.lastAssistantText, f.activity], [ID, "antigravity", 1, "ended", "The ISBN table is BOOK_EDITIONS.", null]);
  assert.deepEqual([f.lastUserAt, f.lastAssistantAt, f.lastAt], ["2026-12-22T06:00:00Z", "2026-12-22T06:00:09Z", "2026-12-22T06:00:09Z"].map(Date.parse));
});

test("a call without its result is running work; results close the calls in their order", () => {
  assert.deepEqual([factsAfter(LINES.slice(0, 2)), factsAfter(LINES.slice(0, 3)), factsAfter(LINES)].map((f) => [f.turnState, f.activity]), [
    ["running", { key: "read", params: { name: "tables.md" } }],
    ["running", { key: "read", params: { name: "tables.md" } }],
    ["running", { key: "edit", params: { name: "a.js" } }],
  ]);
  const command = JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-22T06:00:02Z", tool_calls: [{ name: "run_command", args: { CommandLine: '"rg ISBN"' } }] });
  assert.deepEqual(factsAfter([command]).activity, { key: "run", params: { cmd: "rg ISBN" } });
});

test("a reply the person stopped ends the turn", () => {
  const stopped = JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", status: "CANCELED", created_at: "2026-12-22T06:00:02Z" });
  assert.equal(factsAfter([LINES[0], stopped]).turnState, "ended");
});

test("a line cut in half or of an unknown kind changes nothing, and an empty log has no facts", () => {
  assert.equal(factsAfter([]), null);
  assert.deepEqual(factsAfter([...LINES, "{\"step_index\":9,", "7", '{"type":"NEW"}']), factsAfter(LINES));
});
