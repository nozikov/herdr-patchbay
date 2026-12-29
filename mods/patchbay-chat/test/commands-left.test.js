import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { busyOf } from "../agents/busy.js";
import { Conversation } from "../conversation.js";
import { uiOf } from "../lib.js";

const { default: Chat } = await import("../main.js");
const RECORDS = readFileSync(new URL("./fixtures/claude-command-left.jsonl", import.meta.url), "utf8").trim().split("\n");
const COMMAND_MOVED = 3, TURN_OVER = 5, WOKEN = 7;
const LEFT = "1 shell still running", SETTLED_MS = 5000;
const WAIT_ROW = { address: "t2", rests: true };

function chatAt(count, { msg = LEFT, status = "working", kind = "claude" } = {}) {
  state.agents = [{ address: "t1", status }, { address: "t2", status: "working" }];
  state.terminals = [{ address: "t1", status, report: { app: "claude-code", state: status, msg } }];
  const conv = new Conversation(kind);
  RECORDS.slice(0, count).forEach((line, i) => conv.feed([{ off: i * 100, kind: "line", data: line }]));
  return Object.assign(Object.create(Chat.prototype), { tk: uiOf(null), addr: "t1", kind, side: false, shown: true, phase: "ready", machine: null, conv,
    tail: { path: "/a/s.jsonl", start: 0, records: [] }, queues: new Map(), sentAt: new Map(), width: 900, note: null, answerTick() {}, wakeUp() { this.woke = true; } });
}

beforeEach(() => { Object.assign(state, { agents: [], terminals: [], shared: {}, sets: [], runs: [], hc: null, props: null }); });

test("with only commands left after the turn the agent is free; a helper beside them still says so, and a running turn is work", () => {
  const over = { turn: "ended", tasks: [] };
  assert.equal(busyOf("working", over, 1), "free");
  assert.equal(busyOf("working", { turn: "ended", tasks: [{ background: true, status: "running" }] }, 1), "background");
  assert.equal(busyOf("working", { ...over, turn: "running" }, 1), "working");
  assert.equal(busyOf("working", over, 0), "working");
  assert.equal(busyOf("blocked", over, 1), "blocked");
});

test("a finished turn with a command left: nothing works, nothing to stop, a message goes at once, and one still line says what is left", () => {
  const c = chatAt(TURN_OVER);
  assert.equal(c.busy(), "free");
  assert.equal(c.settledStatus(), "done");
  assert.equal(c.canStop(), false);
  const sent = [];
  c.deliver = (m) => { sent.push(m.text); };
  assert.equal(c.send({ text: "Go on", files: [] }, {}), "now");
  assert.deepEqual(sent, ["Go on"]);
  state.trace = [];
  c.statusRow(c.tk);
  assert.deepEqual(new Set(state.trace), new Set(["#pb-chat-left", "in background: 1 command"]));
  state.trace = null;
});

test("while it works, or when Claude's word names anything else, the chat says it works", () => {
  for (const c of [chatAt(COMMAND_MOVED), chatAt(TURN_OVER, { msg: null }), chatAt(TURN_OVER, { msg: "1 agent still running" })]) {
    assert.equal(c.busy(), "working");
    assert.equal(c.settledStatus(), "working");
  }
});

test("the end of the command wakes the agent and the chat says it works again", () => {
  assert.equal(chatAt(WOKEN).busy(), "working");
});

test("right after a message is sent the old end of the turn is not believed", () => {
  const c = chatAt(TURN_OVER);
  c.sentAt.set("t1", Date.now());
  assert.equal(c.busy(), "working");
  c.sentAt.set("t1", Date.now() - SETTLED_MS);
  assert.equal(c.busy(), "free");
});

test("the clock starts anew when the agent works again, though Herdr's own word never changed", () => {
  const c = chatAt(TURN_OVER), cx = { notify() {} };
  c.watchStatus(cx);
  assert.equal(c.lastStatus, "done");
  assert.equal(c.workingSince, undefined);
  c.conv = chatAt(WOKEN).conv;
  c.watchStatus(cx);
  assert.equal(c.lastStatus, "working");
  assert.ok(c.workingSince > 0);
});

test("for a session not on screen, and for an agent whose log says nothing of its turn, the panel's word settles it", () => {
  const c = chatAt(TURN_OVER);
  assert.equal(c.busy("t2"), "working");
  state.shared["patchbay.sessions"] = { rows: [WAIT_ROW, { address: "t1", rests: true }] };
  assert.equal(c.busy("t2"), "free");
  const codex = chatAt(0, { kind: "codex", msg: null });
  assert.equal(codex.busy(), "free");
  codex.sentAt.set("t1", Date.now());
  assert.equal(codex.busy(), "working");
});
