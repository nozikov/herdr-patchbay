import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { adapterFor } = await import("../agents/index.js");
const { restarting, stopUntil, SENDREQ, VIEW_ACT } = await import("../chat/shared.js");
const { GONE } = await import("../queue.js");
const screen = (name) => readFileSync(new URL(`fixtures/screens/${name}.txt`, import.meta.url), "utf8");

function setup({ status = "idle", reads = [screen("claude-empty")], send } = {}) {
  const calls = [];
  let n = 0;
  state.agents = [{ address: "t1", status }];
  state.sets = [];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
    if (args[0] === "read") return { code: 0, stdout: reads[Math.min(n++, reads.length - 1)] };
    if (args[0] === "send" && send) return send(args);
    return { code: 0, stdout: "" };
  };
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), addr: "t1", machine: null, kind: "claude", phase: "ready", queues: new Map(), sentAt: new Map(),
    goneAt: new Map(), note: null, tail: { path: "/logs/0a1b2c3d-5555-4222-8333-444455556666.jsonl" } });
  const tasks = [];
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() {}, sleep: async () => {} };
  return { c, cx, calls, settle: () => Promise.all(tasks) };
}
const sends = (calls) => calls.filter((a) => a[0] === "send");
const waiting = (id = "m1") => ({ id, addr: "t1", machine: null, kind: "claude", text: "next", files: [] });
const ticking = (c) => Object.assign(c, { prunedAt: Date.now(), restartSeen: Infinity, actTick() {}, draftTick() {} });

test("send: blocked, from the box nothing goes and nothing waits (the words stay in the box); from outside it waits in the queue", async () => {
  const s = setup({ status: "blocked" });
  assert.equal(s.c.send({ text: "hi", files: [] }, s.cx), "hold");
  assert.deepEqual(s.c.queueOf("t1"), []);
  assert.equal(s.c.send({ text: "hi", files: [] }, s.cx, true), "hold");
  assert.deepEqual(s.c.queueOf("t1").map((m) => m.text), ["hi"]);
  await s.settle();
  assert.deepEqual(sends(s.calls), []);
});

test("send: mid-restart the shell is in front, so a message that could go now waits in the queue instead", async () => {
  const s = setup();
  restarting.add("t1");
  try {
    assert.equal(s.c.send({ text: "hi", files: [] }, s.cx), "now");
    await s.settle();
    assert.deepEqual(sends(s.calls), []);
    assert.equal(s.c.queueOf("t1")[0].sending, undefined);
  } finally { restarting.delete("t1"); }
  s.c.send({ text: "again", files: [] }, s.cx);
  await s.settle();
  assert.deepEqual(sends(s.calls), [["send", "t1", "--", "again"]]);
});

test("the queue does not drain mid-restart (the agent is gone a moment) or mid-Stop (Stop reads and clears the box)", () => {
  const s = setup();
  const c = ticking(s.c);
  c.busy = () => "idle";
  c.queueOf("t1").push(waiting());
  const went = [];
  c.deliver = (m) => went.push(m.id);
  restarting.add("t1");
  c.sendTick(s.cx);
  restarting.delete("t1");
  stopUntil.set("t1", Date.now() + 60000);
  c.sendTick(s.cx);
  stopUntil.delete("t1");
  assert.deepEqual(went, []);
  c.sendTick(s.cx);
  assert.deepEqual(went, ["m1"]);
});

test("an agent gone from agents() keeps its waiting messages a moment (the list can be empty briefly); gone for GONE, they go with it", () => {
  const s = setup();
  state.agents = [];
  const c = ticking(s.c);
  c.queueOf("t1").push(waiting());
  const went = [];
  c.deliver = (m) => went.push(m.id);
  c.sendTick(s.cx);
  assert.equal(c.queues.get("t1").length, 1);
  c.goneAt.set("t1", Date.now() - GONE - 1);
  c.sendTick(s.cx);
  assert.equal(c.queues.has("t1"), false);
  assert.deepEqual(went, []);
});

test("deliver: hc throwing is a failed row with its reason; the message is not lost", async () => {
  const s = setup({ send: () => { throw new Error("hc gone"); } });
  s.c.deliver(waiting(), s.cx);
  await s.settle();
  const q = s.c.queueOf("t1");
  assert.equal(q.length, 1);
  assert.equal(q[0].text, "next");
  assert.match(String(q[0].failed), /hc gone/);
});

test("deliver: a command that opens its own menu is sent, then the terminal is shown with a note that the menu is there", async () => {
  const s = setup();
  s.c.deliver({ ...waiting(), text: "/model" }, s.cx);
  await s.settle();
  assert.deepEqual(sends(s.calls), [["send", "t1", "--", "/model"]]);
  const act = state.sets.findLast(([k]) => k === VIEW_ACT)?.[1];
  assert.deepEqual({ id: act?.id, addr: act?.addr, view: act?.view }, { id: "0a1b2c3d-5555-4222-8333-444455556666", addr: "t1", view: "terminal" });
  assert.match(s.c.note.text, /model/);
  const plain = setup();
  plain.c.deliver({ ...waiting(), text: "/model opus" }, plain.cx);
  await plain.settle();
  assert.equal(state.sets.some(([k]) => k === VIEW_ACT), false);
});

test("sendNow: never while the agent is blocked or a Stop holds, nor for a message no longer waiting", () => {
  const s = setup();
  const went = [];
  s.c.deliver = (m, _cx, steer) => went.push([m.id, steer]);
  const m = waiting();
  s.c.queueOf("t1").push(m);
  state.agents = [{ address: "t1", status: "blocked" }];
  s.c.sendNow(m, s.cx);
  state.agents = [{ address: "t1", status: "working" }];
  stopUntil.set("t1", Date.now() + 60000);
  s.c.sendNow(m, s.cx);
  stopUntil.delete("t1");
  s.c.sendNow(waiting("gone"), s.cx);
  assert.deepEqual(went, []);
  s.c.sendNow(m, s.cx);
  assert.deepEqual(went, [["m1", true]]);
});

test("retry: a failed message waits its turn again (sent at the next drain once the agent is free); one that may have gone (doubt) stays failed, never sent again from here", () => {
  const s = setup();
  const failed = { ...waiting("f1"), failed: "no", heldSince: 5 };
  const doubt = { ...waiting("d1"), failed: "maybe", doubt: true };
  s.c.queues.set("t1", [failed, doubt]);
  s.c.sentAt.set("t1", Date.now());
  s.c.retry(failed);
  s.c.retry(doubt);
  const [a, b] = s.c.queueOf("t1");
  assert.equal(a.failed, null);
  assert.equal("heldSince" in a, false);
  assert.equal(b, doubt);
  assert.equal(s.c.sentAt.get("t1"), 0);
  const c = ticking(s.c);
  c.busy = () => "idle";
  const went = [];
  c.deliver = (m) => went.push(m.id);
  c.sendTick(s.cx);
  assert.deepEqual(went, ["f1"]);
});

test("steerNow: the keys go only once the screen offers them (on an empty prompt they would do something else)", async () => {
  const steer = adapterFor("claude").steer;
  const offer = "esc to interrupt\n  ctrl+enter to send now\n";
  const never = setup({ status: "working", reads: ["esc to interrupt\n"] });
  await never.c.steerNow("t1", steer, never.cx);
  assert.equal(never.calls.filter((a) => a[0] === "read").length, 4);
  assert.deepEqual(never.calls.filter((a) => a[0] === "keys"), []);
  const later = setup({ status: "working", reads: ["esc to interrupt\n", offer] });
  await later.c.steerNow("t1", steer, later.cx);
  assert.deepEqual(later.calls.filter((a) => a[0] === "keys"), [["keys", "t1", ...steer.keys]]);
  const idle = setup({ status: "idle", reads: ["esc to interrupt\n", offer] });
  await idle.c.steerNow("t1", steer, idle.cx);
  assert.equal(idle.calls.filter((a) => a[0] === "read").length, 1);
  assert.deepEqual(idle.calls.filter((a) => a[0] === "keys"), []);
});

test("a send request from another mod: not taken while no conversation is open, looked at again; taken once it went", async () => {
  const s = setup();
  state.shared = { [SENDREQ]: { addr: "t1", text: "from afar", at: Date.now() } };
  try {
    s.c.reqAt = 0;
    s.c.phase = "loading";
    s.c.sendReqTick(s.cx);
    assert.equal(state.shared[SENDREQ].taken, undefined);
    assert.equal(s.c.reqAt, 0);
    s.c.phase = "ready";
    s.c.sendReqTick(s.cx);
    await s.settle();
    assert.equal(state.shared[SENDREQ].taken, true);
    assert.deepEqual(sends(s.calls), [["send", "t1", "--", "from afar"]]);
    assert.equal(s.c.pinned && s.c.stick, true);
  } finally { state.shared = null; }
});

test("sendTo: a side branch forks this conversation, so the message to it is of this chat's kind, on the address's machine", () => {
  const s = setup();
  s.c.kind = "codex";
  state.agents = [{ address: "mac2/t9", status: "working" }, { address: "t9", status: "working" }];
  const m = s.c.sendTo("mac2/t9", "x", s.cx);
  assert.deepEqual([m.kind, m.machine, m.addr], ["codex", "mac2", "mac2/t9"]);
  assert.equal(s.c.sendTo("t9", "x", s.cx).machine, null);
});

function requestFile(text) {
  const files = new Map([["/nowhere/data/patchbay/chat-sendreq.json", JSON.stringify({ addr: "t1", text })]]);
  const steps = [];
  const saved = { readFile: fsp.readFile, unlink: fsp.unlink };
  fsp.readFile = async (f) => { steps.push("read"); if (!files.has(f)) throw new Error("ENOENT"); return files.get(f); };
  fsp.unlink = async (f) => { steps.push("unlink"); if (!files.delete(f)) throw new Error("ENOENT"); };
  syncBuiltinESMExports();
  return { steps, restore: () => { Object.assign(fsp, saved); syncBuiltinESMExports(); } };
}

test("the debug send file is taken by removing it before sending, so two copies reading it at once never both send it", async () => {
  const f = requestFile("from the file");
  try {
    const a = setup(), b = setup();
    const sent = [];
    for (const s of [a, b]) s.c.send = (m) => { f.steps.push("send"); sent.push(m.text); return "now"; };
    await Promise.all([a.c.sendFromFile(a.cx), b.c.sendFromFile(b.cx)]);
    assert.deepEqual(sent, ["from the file"]);
    assert.deepEqual(f.steps, ["read", "read", "unlink", "unlink", "send"]);
  } finally { f.restore(); }
});
