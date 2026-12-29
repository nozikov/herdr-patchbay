import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClaudeLog } from "../lib/claude-log.js";

const at = (n) => new Date(Date.UTC(2026, 11, 1, 10, 0, n)).toISOString();
const usage = (n) => ({ input_tokens: 5, cache_creation_input_tokens: 10, cache_read_input_tokens: n, output_tokens: 20 });
const said = (n, used, over = {}) => ({ type: "assistant", timestamp: at(n), message: { id: `m${n}`, stop_reason: "end_turn", content: [{ type: "text", text: "Done." }], usage: used }, ...over });
const typed = (n, content, over = {}) => ({ type: "user", timestamp: at(n), origin: { kind: "human" }, message: { content }, ...over });
const factsOf = (...records) => parseClaudeLog(records.map((r) => JSON.stringify(r)).join("\n"), "s", { partial: true });

test("the context is what the last reply was billed for, cache and answer included", () => {
  assert.equal(factsOf(typed(1, "a"), said(2, usage(100)), said(3, usage(1000))).context, 1035);
});

test("a subagent's reply and a reply without usage do not change the context", () => {
  assert.equal(factsOf(typed(1, "a"), said(2, usage(100)), said(3, usage(9000), { isSidechain: true }), said(4, { input_tokens: 0 })).context, 135);
});

test("the context is unknown before the first reply and after a compaction, until the next reply", () => {
  const compacted = { type: "system", subtype: "compact_boundary", timestamp: at(3) };
  assert.equal(factsOf(typed(1, "a")).context, null);
  assert.equal(factsOf(typed(1, "a"), said(2, usage(100)), compacted).context, null);
  assert.equal(factsOf(typed(1, "a"), said(2, usage(100)), compacted, said(4, usage(7))).context, 42);
});

test("every message that came in is counted: typed, from another terminal, and typed in the middle of a turn", () => {
  const midTurn = { type: "attachment", timestamp: at(4), attachment: { type: "queued_command", commandMode: "prompt", prompt: "yes" } };
  const notice = { type: "attachment", timestamp: at(5), attachment: { type: "queued_command", commandMode: "task-notification", prompt: "x" } };
  const result = typed(6, [{ type: "tool_result", tool_use_id: "t", content: "ok" }]);
  const command = { type: "user", timestamp: at(7), message: { content: "<command-name>/clear</command-name>" } };
  assert.equal(factsOf(typed(1, "a"), typed(2, '<hc from="t9">b</hc>'), said(3, usage(1)), midTurn, notice, result, command).inputs, 3);
});
