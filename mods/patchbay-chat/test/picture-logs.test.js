import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { summary } from "../work-summary.js";
import { newest } from "./log-rows.mjs";
import { Conversation } from "../conversation.js";
import { isPrompt } from "../agents/codex/log.js";
import { step as openCodeStep } from "../agents/opencode/steps.js";

const B64 = "iVBORw0KGgo".repeat(40000);

function read(kind, lines) {
  const dir = mkdtempSync(join(tmpdir(), "pb-pics-")), file = join(dir, "s.jsonl");
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  try {
    const c = new Conversation(kind), { records: recs } = newest(file);
    c.feed(recs);
    return { items: c.items, steps: c.items.filter((x) => x.kind === "tools").flatMap((x) => x.steps), chars: recs.reduce((n, x) => n + x.data.length, 0) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const user = (content) => ({ isSidechain: false, type: "user", message: { role: "user", content }, timestamp: "2026-12-25T10:00:00Z" });
const call = (id, name, input) => ({ isSidechain: false, type: "assistant", uuid: id, timestamp: "2026-12-25T10:00:01Z", message: { id, model: "m", content: [{ type: "tool_use", id, name, input }] } });

test("Claude Code: a result with a picture marks its step, one with words does not, and the picture itself stays out of memory", () => {
  const { steps, chars } = read("claude", [user("go"), call("t1", "Read", { file_path: "/p/a.png" }), call("t2", "Bash", { command: "ls" }),
    user([{ type: "tool_result", tool_use_id: "t1", content: [{ type: "image", source: { type: "base64", data: B64, media_type: "image/png" } }] }]),
    user([{ type: "tool_result", tool_use_id: "t2", content: 'said {"type":"image"}' }])]);
  assert.deepEqual(steps.map((s) => [Boolean(s.pics), Number.isInteger(s.out)]), [[true, true], [false, true]]);
  assert.ok(chars < 2000, `${chars} characters kept`);
});

test("Codex: a picture among the outputs marks the step, and a message with pictures says how many", () => {
  const item = (payload) => ({ timestamp: "2026-12-25T10:00:00Z", type: "response_item", payload });
  const { items, steps, chars } = read("codex", [
    item({ type: "message", role: "user", content: [{ type: "input_text", text: "look" }, { type: "input_image", image_url: `data:image/png;base64,${B64}` }] }),
    item({ type: "function_call", name: "view_image", call_id: "c1", arguments: "{}" }),
    item({ type: "function_call_output", call_id: "c1", output: [{ type: "input_image", image_url: `data:image/png;base64,${B64}` }] }),
    item({ type: "custom_tool_call", name: "apply_patch", call_id: "c2", input: "*** Begin Patch\n*** Add File: out/a.html\n+<p>\n*** End Patch" })]);
  assert.equal(items[0].images, 1);
  assert.deepEqual([steps[0].pics, steps[1].made], [1, ["out/a.html"]]);
  assert.ok(chars < 2000, `${chars} characters kept`);
});

const codexItem = (payload) => ({ timestamp: "2026-12-28T10:00:00Z", type: "response_item", payload });
const codexPicture = { type: "input_image", image_url: `data:image/png;base64,${B64}` };
const codexAttached = (words, kinds = ["images.wrapper", "user.image", "images.wrapper", "user.text"]) => codexItem({ type: "message", role: "user",
  content: [{ type: "input_text", text: '<image name=[Image #1] path="/tmp/codex-clipboard-a.png">' }, codexPicture, { type: "input_text", text: "</image>" }, { type: "input_text", text: words }],
  ...(kinds ? { internal_chat_message_metadata_passthrough: { content_item_kinds: kinds } } : {}) });

test("Codex: two pictures looked at in one call are counted as two", () => {
  const { steps } = read("codex", [codexAttached("go"),
    codexItem({ type: "custom_tool_call", name: "exec", call_id: "c1", input: "for (const f of ['a', 'b']) image((await tools.view_image({path: f})).image_url)" }),
    codexItem({ type: "custom_tool_call_output", call_id: "c1", output: [{ type: "input_text", text: 'said "type":"input_image"' }, codexPicture, codexPicture] })]);
  assert.equal(steps[0].pics, 2);
  assert.equal(summary(steps, { "sum.run.one": "ran a command", "sum.pic.one": "a picture", "sum.pic.many": "# pictures" }), "Ran a command, 2 pictures");
});

test("Codex: the marks it writes for an attached picture are not the person's words", () => {
  for (const kinds of [undefined, null]) {
    const { items } = read("codex", [codexAttached("[Image #1]", kinds), codexAttached("[Image #1] what is it?", kinds)]);
    assert.deepEqual(items.map((x) => [x.kind, x.text, x.images]), [["user", "", 1], ["user", "what is it?", 1]]);
  }
  const { items } = read("codex", [codexItem({ type: "message", role: "user", content: [{ type: "input_text", text: "why does it say [Image #1]?" }] })]);
  assert.equal(items[0].text, "why does it say [Image #1]?", "without a picture the words stay as typed");
  assert.equal(isPrompt(codexAttached("[Image #1]")), true, "a picture alone is still the person's message");
});

test("Pi: a tool's picture marks the step, a written page is remembered", () => {
  const msg = (message) => ({ type: "message", timestamp: "2026-12-25T10:00:00Z", message });
  const { steps, chars } = read("pi", [msg({ role: "user", content: [{ type: "text", text: "go" }] }),
    msg({ role: "assistant", content: [{ type: "toolCall", id: "p1", name: "read", arguments: { path: "a.png" } }, { type: "toolCall", id: "p2", name: "write", arguments: { path: "a.html" } }] }),
    msg({ role: "toolResult", toolCallId: "p1", content: [{ type: "image", data: B64, mimeType: "image/png" }] })]);
  assert.deepEqual([steps[0].pics, steps[1].made], [1, ["a.html"]]);
  assert.ok(chars < 2000, `${chars} characters kept`);
});

test("Antigravity: a result that names its kept picture marks the step", () => {
  const { steps } = read("antigravity", [
    { step_index: 0, source: "USER", type: "USER_INPUT", status: "DONE", created_at: "2026-12-25T10:00:00Z", content: "<USER_REQUEST>\ngo\n</USER_REQUEST>" },
    { step_index: 1, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-25T10:00:01Z", tool_calls: [{ name: "read_file", args: { Path: "\"/p/a.png\"" } }, { name: "write_file", args: { Path: "\"/p/a.html\"", Content: "\"x\"" } }] },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", created_at: "2026-12-25T10:00:02Z", content: "Showing", media: [{ mime_type: "image/png", uri: "/b/media_1.png" }] }]);
  assert.deepEqual([steps[0].pics, steps[1].made], [1, ["/p/a.html"]]);
});

test("OpenCode: its log keeps no picture, so a read picture is found by its path", () => {
  assert.equal(openCodeStep("read", { filePath: "/p/a.png" }).seen, "/p/a.png");
  assert.equal(openCodeStep("read", { filePath: "/p/a.js" }).seen, undefined);
});
