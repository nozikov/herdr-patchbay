import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { restarting } = await import("../chat/shared.js");
const { EARLY_ENTER_MS } = await import("../chat/early-enter.js");

function chat(over = {}) {
  let words = "hello";
  state.agents = [{ address: "t1", status: "idle" }];
  state.terminals = [];
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), addr: "t1", machine: null, kind: "claude", phase: "ready", queues: new Map(), sentAt: new Map(), files: [], note: null, tail: { path: null },
    suggestions: () => [], box: { value: () => words, set_value: (v) => { words = v; } }, ...over });
  const cx = { notify() {}, timer: { after() {} }, spawn() {} };
  return { c, cx, words: () => words, said: () => Object.entries(c.tk.text).find(([, v]) => v === c.note?.text)?.[0] ?? null };
}

const REFUSALS = [
  ["enter.opening", { phase: "finding" }],
  ["enter.pick", { phase: "none", kind: "codex" }],
  ["enter.notFound", { phase: "none" }],
  ["enter.noAgent", { phase: "ended" }],
  ["enter.noAgent", { addr: null, noAgentAt: 0 }],
  ["enter.opening", { addr: null, phase: "finding", noAgentAt: Date.now() + 60000 }],
];

for (const [key, over] of REFUSALS) {
  test(`Enter refused (${JSON.stringify(over)}) says ${key} by the box and keeps the words`, () => {
    const s = chat(over);
    s.c.enter(s.cx);
    assert.deepEqual([s.said(), s.words(), s.c.note.warn], [key, "hello", !s.c.early]);
  });
}

test("Enter while the agent waits for an answer, or while the model is being changed, says so and keeps the words", () => {
  const asks = chat();
  state.agents = [{ address: "t1", status: "blocked" }];
  asks.c.enter(asks.cx);
  assert.deepEqual([asks.said(), asks.words()], ["enter.asks", "hello"]);
  const changing = chat();
  restarting.add("t1");
  try { changing.c.enter(changing.cx); } finally { restarting.delete("t1"); }
  assert.deepEqual([changing.said(), changing.words()], ["enter.restarting", "hello"]);
});

test("Enter in an empty box has nothing to explain", () => {
  const s = chat({ phase: "finding" });
  s.c.box.set_value(" \n");
  s.c.enter(s.cx);
  assert.equal(s.c.note, null);
});

test("a suggested next message that cannot go is offered again, not lost", () => {
  const s = chat({ phase: "finding", hint: "run the tests" });
  s.c.box.set_value("");
  s.c.enter(s.cx);
  assert.deepEqual([s.c.hint, s.said(), s.c.early ?? null], ["run the tests", "enter.notYet", null]);
});

test("files alone wait for the conversation like words do", () => {
  const s = chat({ phase: "finding", files: [{ path: "/a.png" }] });
  s.c.box.set_value("");
  s.c.enter(s.cx);
  assert.equal(s.said(), "enter.opening");
  s.c.phase = "ready";
  let sent = 0;
  s.c.sendBox = () => { sent++; };
  s.c.earlyEnterTick(s.cx);
  assert.equal(sent, 1);
});

test("a kept Enter that comes to nothing says so: too long a wait, or no conversation found", () => {
  const late = chat({ phase: "finding" });
  late.c.enter(late.cx);
  late.c.early.until -= EARLY_ENTER_MS;
  late.c.earlyEnterTick(late.cx);
  assert.deepEqual([late.said(), late.words(), late.c.early], ["enter.notYet", "hello", null]);
  const none = chat({ phase: "finding" });
  none.c.enter(none.cx);
  none.c.phase = "none";
  none.c.earlyEnterTick(none.cx);
  assert.equal(none.said(), "enter.notFound");
});

test("words changed after the early Enter take its promise back", () => {
  const s = chat({ phase: "finding" });
  s.c.enter(s.cx);
  s.c.box.set_value("hello there");
  s.c.earlyEnterTick(s.cx);
  assert.deepEqual([s.c.early, s.c.note], [null, null]);
});
