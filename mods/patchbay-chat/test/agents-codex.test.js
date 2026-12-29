import test from "node:test";
import assert from "node:assert/strict";
import { adapterFor } from "../agents/index.js";
import { Conversation } from "../conversation.js";

const modeOf = (payload) => {
  const c = new Conversation("codex");
  c.feed([{ off: 0, kind: "line", data: JSON.stringify({ type: "turn_context", timestamp: "2026-01-01T10:00:00Z", payload: { model: "m", ...payload } }) }]);
  return c.meta.mode;
};
const box = (type) => ({ sandbox_policy: { type } });

test("Codex never is free only with danger-full-access", () => {
  assert.deepEqual(modeOf({ approval_policy: "never", ...box("danger-full-access") }), { key: "mode.never", free: true });
  assert.deepEqual(modeOf({ approval_policy: "never", ...box("workspace-write") }), { key: "mode.never", free: false });
  assert.deepEqual(modeOf({ approval_policy: "never" }), { key: "mode.never", free: false });
});

test("Codex asking policies are calm; an unknown string or object shows nothing", () => {
  for (const a of ["on-request", "untrusted", "on-failure"]) assert.deepEqual(modeOf({ approval_policy: a }), { key: "mode.ask", free: false });
  assert.equal(modeOf({ approval_policy: "zzz" }), undefined);
  assert.equal(modeOf({ approval_policy: { other: {} } }), undefined);
});

test("Codex granular (its neutral default): neutral; free only with every field off and full access", () => {
  const g = (o) => ({ approval_policy: { granular: o } });
  assert.deepEqual(modeOf({ ...g({ rules: true }), ...box("workspace-write") }), { key: "mode.granular", free: false });
  assert.deepEqual(modeOf({ ...g({}), ...box("danger-full-access") }), { key: "mode.granular", free: false });
  assert.deepEqual(modeOf({ ...g({ rules: false, sandbox_approval: false }), ...box("danger-full-access") }), { key: "mode.granular", free: true });
});

test("the Codex window comes from meta", () => {
  assert.equal(adapterFor("codex").window({ window: 5 }), 5);
  assert.equal(adapterFor("codex").window({}), null);
});

const ev = (off, type, payload, ts) => ({ off, kind: "line", data: JSON.stringify({ type, timestamp: ts, payload }) });

test("Codex: a turn's output tokens are each request's last_token_usage, never total_token_usage (the running sum)", async () => {
  const { turnEnds } = await import("../conversation.js");
  const usage = (out, total) => ({ type: "token_count", info: { last_token_usage: { output_tokens: out }, total_token_usage: { output_tokens: total } } });
  const c = new Conversation("codex");
  c.feed([
    ev(0, "response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] }, "2026-11-10T10:00:00Z"),
    ev(100, "event_msg", usage(120, 5120), "2026-11-10T10:00:04Z"),
    ev(200, "response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text: "hello" }] }, "2026-11-10T10:00:09Z"),
    ev(300, "event_msg", usage(30, 5150), "2026-11-10T10:00:10Z"),
    ev(400, "event_msg", { type: "task_complete" }, "2026-11-10T10:00:11Z"),
  ]);
  const reply = c.items.find((x) => x.kind === "agent");
  assert.equal(turnEnds(c, "working").get(reply.id).tokens, 150);
});

test("Codex: the person's words are the parts it marks as typed; without marks, every part it did not put there itself", () => {
  const said = (payload) => {
    const c = new Conversation("codex");
    c.feed([ev(0, "response_item", { type: "message", role: "user", ...payload }, "2026-11-10T10:00:00Z")]);
    return c.items.filter((x) => x.kind === "user").map((x) => x.text);
  };
  const parts = [{ type: "input_text", text: "<environment_context>cwd</environment_context>" }, { type: "input_text", text: "Fix it" }];
  assert.deepEqual(said({ content: parts }), ["Fix it"]);
  const marked = { content: [{ type: "input_text", text: "context" }, { type: "input_text", text: "Fix it" }], internal_chat_message_metadata_passthrough: { content_item_kinds: ["environment", "user.text"] } };
  assert.deepEqual(said(marked), ["Fix it"]);
  assert.deepEqual(said({ content: [{ type: "input_text", text: "# AGENTS.md instructions for /r" }] }), []);
});

test("Codex has no readable input box: unverified, a misread would hold every message, so the send gate and Stop skip its screen", async () => {
  const { readsBox, agentBox } = await import("../restart.js");
  assert.equal(adapterFor("codex").box, null);
  assert.equal(readsBox("codex"), false);
  assert.equal(agentBox("codex", "› Ask Codex to do anything"), null);
  const { gate } = await import("../queue.js");
  const { stopSafe } = await import("../stop-run.js");
  const misread = "› Ask Codex to do anything";
  const sent = { live: true, fgArgv: ["codex"], kind: "codex", screen: misread };
  assert.equal(gate(sent), "send");
  assert.equal(gate({ ...sent, marked: true }), "send");
  assert.equal(stopSafe(adapterFor("codex"), misread), true);
});
