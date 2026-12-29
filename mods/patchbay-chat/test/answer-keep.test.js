import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { Conversation } from "../conversation.js";
import { newAnswer, withPick } from "../questions.js";

const FIX = new URL("./fixtures/", import.meta.url);
const screen = (name) => readFileSync(new URL(`screens/${name}.txt`, FIX), "utf8");
const conv = new Conversation("claude");
conv.feed(readFileSync(new URL("claude-ask.jsonl", FIX), "utf8").split("\n").reduce((acc, data) => {
  if (data.trim()) acc.out.push({ off: acc.off, kind: "line", data });
  acc.off += Buffer.byteLength(data) + 1;
  return acc;
}, { off: 0, out: [] }).out);
const ask = { ...conv.items.find((x) => x.kind === "ask" && x.questions[0]?.text === "Which colour do you prefer?"), closed: undefined };

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { answerKey } = await import("../chat/answer.js");
const { stopUntil } = await import("../chat/shared.js");

function chatOn(status, over = {}) {
  const c = Object.create(Chat.prototype);
  let value = "";
  const box = { value: () => value, set_value(v) { value = v; }, set_rows() {}, focus() {} };
  Object.assign(c, { tk: uiOf(null), conv: { items: [ask] }, addr: "t1", machine: null, kind: "claude", phase: "ready", box, files: [],
    queues: new Map(), ans: null, shown: true, ...over });
  c.status = () => status;
  c.sizeBox = () => {};
  return c;
}
const cx = () => { const out = { spawned: [] }; out.notify = () => {}; out.spawn = (fn) => { out.spawned.push(fn(out)); }; out.sleep = async () => {}; out.stop_propagation = () => {}; return out; };
const settle = async (x) => { await Promise.all(x.spawned); };
const key = (k) => ({ key: k, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } });

function chooseOtherTypeWordsAndEnter(c, words = "Deep purple") {
  c.ansAddr = c.addr;
  c.ans = newAnswer(ask);
  answerKey(c, { list: [] }, key(String(ask.questions[0].options.length + 1)), cx());
  c.box.set_value(words);
  answerKey(c, { list: [] }, key("enter"), cx());
  assert.equal(c.box.value(), "");
  assert.equal(c.ans.other[0], words);
}

test("the dialog goes (answered in the terminal): the own answer comes back into the empty box, unsaved", () => {
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c);
  c.status = () => "working";
  c.answerTick(cx());
  assert.equal(c.ans, null);
  assert.equal(c.box.value(), "Deep purple");
  assert.equal(c.draftSig, "");
});

test("the form gives up with words in the box meanwhile: the own answer waits first in the queue", () => {
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c);
  c.box.set_value("other words");
  c.status = () => "working";
  c.answerTick(cx());
  assert.equal(c.box.value(), "other words");
  const q = c.queueOf("t1");
  assert.equal(q[0].text, "Deep purple");
  assert.equal(q[0].stopped, true);
});

test("another agent shown: the own answer waits first in the old agent's queue, never in the new box", () => {
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c);
  c.addr = "t2";
  c.answerTick(cx());
  assert.equal(c.box.value(), "");
  assert.equal(c.queueOf("t2").length, 0);
  const q = c.queueOf("t1");
  assert.equal(q[0].text, "Deep purple");
  assert.equal(q[0].kind, "claude");
  assert.equal(q[0].stopped, true);
});

test("the form gives up (lost: no safe key): the own answer comes back", () => {
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c);
  state.hc = async () => ({ code: 0, stdout: screen("claude-permission") });
  const x = cx();
  c.answerAct({ type: "submit" }, x);
  return settle(x).then(() => {
    assert.equal(c.ansNote.text, c.tk.text.answerLost);
    assert.equal(c.box.value(), "Deep purple");
    state.hc = null;
  });
});

test("the own answer typed into the terminal: nothing comes back", async () => {
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c);
  const there = screen("claude-ask-single").replace("❯ 1. Red", "  1. Red").replace("  4. Type something.", "❯ 4. Type something.");
  const screens = [screen("claude-ask-single"), there];
  let n = 0;
  state.hc = async (args) => (args[0] === "read" ? { code: 0, stdout: screens[Math.min(n++, 1)] } : { code: 0, stdout: "" });
  const x = cx();
  c.answerAct({ type: "submit" }, x); await settle(x);
  assert.equal(c.ans, null);
  assert.equal(c.box.value(), "");
  assert.equal(c.queueOf("t1").length, 0);
  state.hc = null;
});

test("no answer run while a Stop of that terminal holds", async () => {
  const calls = [];
  state.hc = async (args) => { calls.push(args); return { code: 0, stdout: screen("claude-ask-single") }; };
  const c = chatOn("blocked", { ans: withPick(newAnswer(ask), 0, 1) }), x = cx();
  stopUntil.set("t1", Date.now() + 5000);
  c.answerAct({ type: "submit" }, x); await settle(x);
  assert.deepEqual(calls, []);
  assert.equal(c.ansBusy ?? false, false);
  stopUntil.clear();
  state.hc = null;
});

test("a hidden copy reads no screen and asks no server for the question", async () => {
  const reads = [];
  state.hc = async (args) => { reads.push(args); return { code: 0, stdout: screen("claude-ask-single") }; };
  const c = chatOn("blocked", { shown: false }), x = cx();
  let daemon = 0;
  c.daemonTick = () => { daemon++; };
  c.answerTick(x); await settle(x);
  assert.deepEqual([reads.length, daemon], [0, 0]);
  c.shown = true;
  c.answerTick(x); await settle(x);
  assert.deepEqual([reads.length, daemon], [1, 1]);
  state.hc = null;
});

test("the server's status task cannot start: no status under way, no throw", () => {
  const c = chatOn("blocked", { side: false, tail: { path: "/x/rollout-1.jsonl" } }), x = cx();
  c.daemonOf = () => ({ approvals: true, threadOf: () => "th1" });
  x.spawn = () => { throw new Error("gone"); };
  assert.doesNotThrow(() => c.daemonTick(x, true));
  assert.equal(c.dReading, false);
});

test("switching agents during the screen read sends no answer keys to the old terminal", async () => {
  const c = chatOn("blocked", { ans: withPick(newAnswer(ask), 0, 1) }), x = cx();
  const calls = [];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "read") c.addr = "t2";
    return { code: 0, stdout: screen("claude-ask-single") };
  };
  try {
    c.answerAct({ type: "submit" }, x); await settle(x);
    assert.deepEqual(calls.filter((a) => a[0] !== "read"), []);
  } finally { state.hc = null; }
});

for (const [first, second] of [["Same answer", "Same answer"], ["Deep\n  purple", "Later answer"]]) {
  test(`only the submitted step is consumed: ${JSON.stringify(first)}`, async () => {
    const two = { ...ask, questions: [ask.questions[0], { ...ask.questions[0], text: "Another question?" }] };
    const st = { ...newAnswer(two), own: [true, true], other: [first, second], target: { addr: "t1", kind: "claude", machine: null } };
    const c = chatOn("blocked", { conv: { items: [two] }, ans: st, ansAddr: "t1" }), x = cx();
    const there = screen("claude-ask-single").replace("❯ 1. Red", "  1. Red").replace("  4. Type something.", "❯ 4. Type something.");
    let n = 0;
    state.hc = async (args) => ({ code: 0, stdout: args[0] === "read" && n++ === 1 ? there : screen("claude-ask-single") });
    try {
      c.answerAct({ type: "submit" }, x); await settle(x);
      assert.equal(c.box.value(), second);
    } finally { state.hc = null; }
  });
}

for (const ok of [true, false]) {
  test(`switching agents while the own answer's words are on their way into the terminal does not also keep them as a queue row: ${ok ? "typed, nothing kept" : "the send failed, kept once"}`, async () => {
    const c = chatOn("blocked");
    chooseOtherTypeWordsAndEnter(c);
    const there = screen("claude-ask-single").replace("❯ 1. Red", "  1. Red").replace("  4. Type something.", "❯ 4. Type something.");
    const screens = [screen("claude-ask-single"), there];
    let n = 0;
    state.hc = async (args) => {
      if (args[0] === "read") return { code: 0, stdout: screens[Math.min(n++, 1)] };
      if (args[0] === "send") { c.addr = "t2"; c.answerTick(cx()); return ok ? { code: 0, stdout: "" } : { code: 1, stderr: "no" }; }
      return { code: 0, stdout: "" };
    };
    try {
      const x = cx();
      c.answerAct({ type: "submit" }, x); await settle(x);
      const kept = c.queueOf("t1").filter((m) => m.text === "Deep purple");
      assert.equal(kept.length, ok ? 0 : 1);
    } finally { state.hc = null; }
  });
}

test("the own answer's words go by hc send --force after --, never by hc keys (keys lose capitals)", async () => {
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c, "Deep Purple");
  const there = screen("claude-ask-single").replace("❯ 1. Red", "  1. Red").replace("  4. Type something.", "❯ 4. Type something.");
  const screens = [screen("claude-ask-single"), there];
  const calls = [];
  let n = 0;
  state.hc = async (args) => {
    calls.push(args);
    return { code: 0, stdout: args[0] === "read" ? screens[Math.min(n++, 1)] : "" };
  };
  try {
    const x = cx();
    c.answerAct({ type: "submit" }, x); await settle(x);
    assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "--force", "t1", "--", "Deep Purple"]]);
    assert.equal(calls.some((a) => a[0] === "keys" && a.some((k) => /Purple/.test(k))), false);
  } finally { state.hc = null; }
});

test("the refusal note stays while the agent is blocked and goes once it is not, or once its time is up", () => {
  const T = Date.now();
  const c = chatOn("blocked", { ansAddr: "t1", ansNote: { text: "x", until: T + 20000 } });
  const tick = () => { c.answerTick(cx()); return c.ansNote?.text ?? null; };
  assert.equal(tick(), "x");
  c.ansNote.until = T - 1;
  assert.equal(tick(), null);
  c.ansNote = { text: "y", until: T + 20000 };
  c.status = () => "idle";
  assert.equal(tick(), null);
});

test("Enter taken by the form counts as the composer's Enter too, so the textarea's own submit right after sends nothing", async () => {
  const { enterOk } = await import("../queue.js");
  const c = chatOn("blocked");
  chooseOtherTypeWordsAndEnter(c);
  assert.equal(enterOk(c.enterAt, Date.now()), false);
  const sent = [];
  c.send = (m) => { sent.push(m); return "now"; };
  c.suggestions = () => [];
  c.box.set_value("more words");
  c.enter(cx());
  assert.deepEqual(sent, []);
});
