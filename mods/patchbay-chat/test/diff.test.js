import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diffOf } from "../agents/diff.js";
import { claudeStep } from "../agents/steps.js";
import { codexStep } from "../agents/codex/steps.js";
import { Conversation } from "../conversation.js";

test("diffOf trims what both sides share", () => {
  assert.deepEqual(diffOf("a\nb\nc", "a\nB\nc"), { del: ["b"], add: ["B"], more: 0 });
  assert.deepEqual(diffOf("", "x\ny"), { del: [], add: ["x", "y"], more: 0 });
  assert.equal(diffOf("a\n".repeat(500), "b\n".repeat(500), 200).more > 0, true);
  const big = diffOf("a\n".repeat(500), "b\n".repeat(500), 200);
  assert.equal(big.del.length + big.add.length, 200);
});

test("an Edit step carries its diff, a call too big to send does not", () => {
  assert.deepEqual(claudeStep("Edit", { file_path: "/x/a.js", old_string: "1", new_string: "2" }).diff, { del: ["1"], add: ["2"], more: 0 });
  assert.equal(claudeStep("Edit", { file_path: "/x/a.js" }).diff, undefined);
});

test("MultiEdit joins its edits' diffs, Write adds every line, Codex apply_patch reads the patch", () => {
  const m = claudeStep("MultiEdit", { file_path: "/x/a.js", edits: [{ old_string: "1", new_string: "2" }, { old_string: "p", new_string: "q" }] });
  assert.deepEqual(m.diff, { del: ["1", "p"], add: ["2", "q"], more: 0 });
  assert.deepEqual(claudeStep("Write", { file_path: "/x/a.js", content: "x\ny" }).diff, { del: [], add: ["x", "y"], more: 0 });
  const patch = "*** Begin Patch\n*** Update File: a.js\n@@\n ctx\n-old\n+new\n*** End Patch";
  assert.deepEqual(codexStep("apply_patch", { input: patch }).diff, { del: ["old"], add: ["new"], more: 0 });
});

test("a diff on a step in the conversation stays small", () => {
  const c = new Conversation("claude");
  c.apply([{ type: "call", id: "e1", off: 0, step: claudeStep("Edit", { file_path: "/x/a.js", old_string: "a\n".repeat(500), new_string: "b\n".repeat(500) }) }]);
  const d = c.items[0].steps[0].diff;
  assert.equal(d.del.length + d.add.length, 200);
});

const rec = (r, i) => ({ off: i * 10, kind: "line", data: JSON.stringify(r) });
test("thinking: a step with its seconds in the tools row; a newest thinking block still says doing.thinking", () => {
  const lines = readFileSync(new URL("./fixtures/claude-thinking.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);
  const c = new Conversation("claude");
  c.feed(lines.map((data, i) => ({ off: i * 10, kind: "line", data })));
  const think = c.items.filter((x) => x.kind === "tools").flatMap((x) => x.steps).filter((s) => s.kind === "think");
  assert.ok(think.length >= 1);
  assert.ok(think[0].lines[0].params.secs >= 1);
  assert.equal(think[0].lines[0].key, "tool.thought");
  const t = new Conversation("claude");
  t.feedOne(rec({ isSidechain: false, type: "assistant", uuid: "u", thinkingDurationMs: 2400, timestamp: "2026-11-10T10:00:00Z",
    message: { id: "m", model: "claude-opus-5-5", content: [{ type: "thinking", thinking: "" }] } }, 0));
  assert.equal(t.doing.key, "doing.thinking");
  assert.equal(t.unanswered().length, 0);
  assert.equal(t.items[0].steps[0].lines[0].params.secs, 2);
  const none = new Conversation("claude");
  none.feedOne(rec({ isSidechain: false, type: "assistant", uuid: "u", timestamp: "2026-11-10T10:00:00Z",
    message: { id: "m", model: "claude-opus-5-5", content: [{ type: "thinking", thinking: "" }] } }, 0));
  assert.equal(none.items.length, 0);
  assert.equal(none.doing.key, "doing.thinking");
});

test("a joined diff counts every cut line; patch lines starting with - or + stay; no empty diff; long lines clipped", () => {
  const big = { old_string: "a\n".repeat(300), new_string: "b\n".repeat(300) };
  const m = claudeStep("MultiEdit", { file_path: "/x/a.js", edits: [big, big] });
  assert.equal(m.diff.del.length + m.diff.add.length + m.diff.more, 1200);
  const p = codexStep("apply_patch", { input: "*** Begin Patch\n*** Update File: a.sql\n@@\n--- x\n+++i\n*** End Patch" }).diff;
  assert.deepEqual(p, { del: ["-- x"], add: ["++i"], more: 0 });
  assert.equal(claudeStep("Write", { file_path: "/x/a.js", content: "" }).diff, undefined);
  assert.equal(claudeStep("Edit", { file_path: "/x/a.js", old_string: "same", new_string: "same" }).diff, undefined);
  const long = diffOf("", "x".repeat(1000)).add[0];
  assert.equal(long.length, 400);
  assert.ok(long.endsWith("…"));
});
