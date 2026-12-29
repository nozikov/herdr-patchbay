import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { answering } = await import("../chat/shared.js");
const { REMOVED_FOR_MS, STEP_LOST_MS } = await import("../chat/unsent.js");
const EMPTY = readFileSync(new URL("fixtures/screens/claude-empty.txt", import.meta.url), "utf8");
const withBox = (words) => EMPTY.replace(/^❯[\s\u00a0]*$/m, `❯ ${words}`);
const WORDS = "push it and install it everywhere";
const LATE = (what) => () => { throw new Error(`\`herdr.${what}\`: ${what} took longer than 30 s and was stopped`); };
const lateHc = LATE("hc");

let agent;

function agentAtT1(over = {}) {
  agent = { box: "", log: [], statusMs: 5, word: "idle", calls: [], onSend: () => ({ code: 0, stdout: "{}" }), onGet: null, onRead: null, onKeys: null, ...over };
  agent.take = (text) => { agent.box = ""; agent.log.push({ type: "user", message: { role: "user", content: text }, timestamp: new Date().toISOString() }); agent.statusMs++; };
  state.agents = [{ address: "t1", status: "idle" }];
  state.hc = async (args) => {
    agent.calls.push(args);
    const [what] = args;
    if (what === "get") return agent.onGet?.() ?? { code: 0, stdout: JSON.stringify({ state: "live", status: { state: agent.word }, status_ms: agent.statusMs, foreground: { argv: ["claude"] } }) };
    if (what === "read") return agent.onRead?.() ?? { code: 0, stdout: withBox(agent.box) };
    if (what === "send") return agent.onSend(args.at(-1), args);
    if (what === "keys") return agent.onKeys?.(args.slice(2)) ?? { code: 0, stdout: "" };
    return { code: 0, stdout: "" };
  };
  state.exec = async (_cmd, args) => (args[2] === "log" ? { code: 0, stdout: `${Math.floor(Date.now() / 1000)}\n${agent.log.map((l) => JSON.stringify(l)).join("\n")}\n` } : { code: 0, stdout: "" });
}

function chat() {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), addr: "t1", machine: null, kind: "claude", phase: "ready", queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null,
    conv: { items: [], rev: 1 }, tail: { path: "/logs/0a1b2c3d-5555-4222-8333-444455556666.jsonl" }, prunedAt: Date.now(), restartSeen: Infinity, actTick() {}, draftTick() {} });
  const tasks = [], naps = [], seen = [];
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() { seen.push(c.queueOf("t1").map((m) => ({ ...m }))); }, sleep: async (ms) => { naps.push(ms); } };
  return { c, cx, naps, seen, rows: () => c.queueOf("t1"), settle: () => Promise.all(tasks) };
}
const message = (over = {}) => ({ id: "m1", addr: "t1", machine: null, kind: "claude", text: WORDS, files: [], ...over });
const sends = () => agent.calls.filter((a) => a[0] === "send");
async function deliver(over) {
  const s = chat();
  s.c.deliver(message(over), s.cx);
  await s.settle();
  return s;
}

beforeEach(() => agentAtT1());
afterEach(() => { state.hc = null; state.exec = null; state.agents = []; });

test("cut short after it went in: found in the log, the row goes, nothing is sent twice", async () => {
  agent.onSend = (text) => { agent.take(text); return lateHc(); };
  const s = await deliver();
  assert.deepEqual(s.rows(), []);
  assert.equal(sends().length, 1);
});

test("cut short and surely not arrived: sent again by itself, only if the agent is still idle, with a calm row meanwhile", async () => {
  let n = 0;
  agent.onSend = (text) => { if (!n++) return lateHc(); agent.take(text); return { code: 0, stdout: "{}" }; };
  const s = await deliver();
  assert.deepEqual(s.rows(), []);
  assert.deepEqual(sends(), [["send", "t1", "--", WORDS], ["send", "--if", "idle", "t1", "--", WORDS]]);
  assert.ok(s.seen.some(([m]) => m?.busy && m.sending && !m.failed));
  assert.ok(!s.seen.some(([m]) => m?.failed));
});

test("one look is not enough to call it not arrived: an answer that comes between two looks is not doubled", async () => {
  agent.onSend = lateHc;
  let reads = 0;
  agent.onRead = () => { if (reads++ === 2) agent.take(WORDS); return null; };
  const s = await deliver();
  assert.deepEqual(s.rows(), []);
  assert.equal(sends().length, 1);
});

test("a computer that stays too busy: a few tries, then the owner's turn with Retry", async () => {
  agent.onSend = lateHc;
  const s = await deliver();
  assert.equal(sends().length, 4);
  const [m] = s.rows();
  assert.equal(m.failed, s.c.tk.text.tooBusy);
  assert.equal(m.doubt, undefined);
  assert.equal(m.sending, undefined);
});

test("the words stuck in the agent's box without Enter: only Enter is pressed", async () => {
  agent.onSend = (text) => { agent.box = text; return lateHc(); };
  agent.onKeys = (keys) => { assert.deepEqual(keys, ["enter"]); agent.take(agent.box); return { code: 0 }; };
  const s = await deliver();
  assert.deepEqual(s.rows(), []);
  assert.equal(sends().length, 1);
  assert.equal(agent.calls.filter((a) => a[0] === "keys").length, 1);
});

test("a shortened paste left in the box: no key, no second send, the row says where the words are", async () => {
  agent.onSend = () => { agent.box = "[Pasted text #1 +40 lines]"; return lateHc(); };
  const s = await deliver();
  assert.equal(sends().length, 1);
  assert.equal(agent.calls.some((a) => a[0] === "keys"), false);
  assert.deepEqual([s.rows()[0].boxed, s.rows()[0].doubt], [true, true]);
});

test("not clear: never sent by itself, not at the next drain either; the owner may send it, and the log settles it later", async () => {
  agent.onSend = () => { agent.statusMs++; return lateHc(); };
  const s = await deliver();
  const [m] = s.rows();
  assert.equal(m.failed, s.c.tk.text.maybeSent);
  assert.equal(m.doubt, true);
  s.c.sentAt.set("t1", 0);
  s.c.sendTick(s.cx);
  assert.equal(sends().length, 1);
  s.c.conv = { rev: 2, items: [{ kind: "user", id: "u1", text: WORDS, at: Date.now() }] };
  s.c.sendTick(s.cx);
  assert.deepEqual(s.rows(), []);
});

test("not clear, and the owner sends it again: it goes once more", async () => {
  agent.onSend = () => { agent.statusMs++; return lateHc(); };
  const s = await deliver();
  agent.onSend = (text) => { agent.take(text); return { code: 0, stdout: "{}" }; };
  s.c.retry(s.rows()[0], true);
  s.c.sendTick(s.cx);
  await s.settle();
  await Promise.resolve();
  assert.equal(sends().length, 2);
});

test("a command is never sent again by itself, as the log would not show it", async () => {
  agent.onSend = lateHc;
  const s = await deliver({ text: "/compact" });
  assert.equal(sends().length, 1);
  assert.equal(s.rows()[0].doubt, true);
});

test("cut short before a word was typed (the look at the terminal or its screen): tried again, never «no agent» or «a dialog»", async () => {
  for (const what of ["onGet", "onRead"]) {
    agentAtT1();
    let n = 0;
    agent[what] = () => (n++ ? null : lateHc());
    const s = await deliver();
    assert.deepEqual(s.rows(), [], what);
    assert.equal(sends().length, 1, what);
  }
});

test("a program that refuses a second send because the agent began to work: settled by the log, not sent a third time", async () => {
  let n = 0;
  agent.onSend = (text, args) => {
    if (!n++) return lateHc();
    assert.ok(args.includes("--if"));
    agent.take(text);
    return { code: 10, stdout: JSON.stringify({ error: { kind: "status_mismatch", message: "t1 is working, not idle" } }) };
  };
  const s = await deliver();
  assert.deepEqual(s.rows(), []);
  assert.equal(sends().length, 2);
});

test("while a message is on its way or checked, the next one waits behind it", () => {
  const s = chat();
  const going = { ...message(), sending: true, busy: true };
  s.c.queues.set("t1", [going]);
  s.c.busy = () => "idle";
  assert.equal(s.c.send({ text: "next", files: [] }, s.cx), "now");
  s.c.sendTick(s.cx);
  assert.deepEqual(s.rows().map((m) => m.text), [WORDS, "next"]);
  assert.deepEqual(sends(), []);
});

test("an answer being pressed into the terminal stops the tries: the message waits its turn", async () => {
  agent.onSend = () => { answering.add("t1"); return lateHc(); };
  try {
    const s = await deliver();
    assert.equal(sends().length, 1);
    assert.ok(!s.rows()[0].failed && !s.rows()[0].sending);
  } finally { answering.delete("t1"); }
});

test("✕ sets a message aside: back with one press, gone after a while, and never sent meanwhile", () => {
  const s = chat();
  const m = message({ failed: "x" }), w = message({ id: "w1" });
  s.c.queues.set("t1", [m, w]);
  s.c.busy = () => "idle";
  s.c.setAside(m); s.c.setAside(w);
  s.c.sendTick(s.cx);
  assert.deepEqual(sends(), []);
  s.c.bringBackRow(m);
  assert.deepEqual([m.failed, m.removed], ["x", undefined]);
  s.c.unsentTick(Date.now() + REMOVED_FOR_MS + 1, s.cx);
  assert.deepEqual(s.rows(), [m]);
});

test("a send whose run Herdr broke off (nothing after it ever runs) becomes the owner's to decide, and frees the queue", async () => {
  agent.onSend = () => new Promise(() => {});
  const s = chat();
  s.c.deliver(message(), s.cx);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  s.c.unsentTick(Date.now(), s.cx);
  assert.equal(s.rows()[0].sending, true);
  s.c.unsentTick(Date.now() + STEP_LOST_MS + 1000, s.cx);
  assert.deepEqual([s.rows()[0].sending, s.rows()[0].doubt, s.rows()[0].sent.typed], [undefined, true, WORDS]);
});
