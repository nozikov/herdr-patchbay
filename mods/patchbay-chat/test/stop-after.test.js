import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { stopUntil, stopMarks, stopMarked } = await import("../chat/shared.js");
const { HOLD_MAX } = await import("../queue.js");
const screen = (name) => readFileSync(new URL(`fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const EMPTY = screen("claude-empty");
const FIX = EMPTY.replace(/^❯[\s\u00a0]*$/m, "❯ fix it");

function workingChatAtT1(kind = "claude") {
  stopUntil.clear(); stopMarks.clear();
  const c = Object.create(Chat.prototype);
  let value = "";
  const box = { value: () => value, set_value(v) { value = v; }, set_rows() {}, focus() {} };
  Object.assign(c, { tk: uiOf(null), conv: { items: [] }, addr: "t1", machine: null, kind, phase: "ready", box, files: [],
    queues: new Map(), sentAt: new Map(), note: null });
  c.statusOf = () => "working";
  c.busy = () => "working";
  c.sizeBox = () => {};
  return c;
}
const cx = () => { const out = { spawned: [] }; out.notify = () => {}; out.spawn = (fn) => { out.spawned.push(fn(out)); }; out.sleep = async () => {}; return out; };
const settle = async (x) => { await Promise.all(x.spawned); };
function hcAtT1ReadingInTurn(screens, argv = ["claude"]) {
  const calls = [];
  let shown = screens;
  let n = 0;
  state.agents = [{ address: "t1", status: "idle" }];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv } }) };
    if (args[0] === "read") return { code: 0, stdout: shown[Math.min(n++, shown.length - 1)] };
    return { code: 0, stdout: "" };
  };
  return { calls, show(list) { shown = list; n = 0; } };
}
const msg = (kind = "claude") => ({ id: "m1", addr: "t1", machine: null, kind, text: "next", files: [] });

test("kept (the clear did not empty the box): marked, and the gate holds while the words stay", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY, FIX, FIX, FIX]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  assert.equal(c.note.text, c.tk.text.stoppedKept);
  assert.equal(stopMarked("t1"), true);
  t.show([FIX]);
  assert.equal(await c.sendGate(msg(), false), "hold");
  assert.equal(await c.sendGate(msg(), true), "hold", "Send now too");
  assert.equal(stopMarked("t1"), true);
  state.hc = null;
});

test("words in the agent's box before the press (a plain stop): marked, held while they stay", async () => {
  const t = hcAtT1ReadingInTurn([FIX]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  assert.equal(c.note.text, c.tk.text.stopped);
  t.show([FIX]);
  assert.equal(await c.sendGate(msg(), false), "hold");
  state.hc = null;
});

test("words that come back after Stop's reads: held; the first empty box ends the mark", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY, EMPTY, EMPTY, EMPTY]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  assert.equal(stopMarked("t1"), true);
  t.show([FIX]);
  assert.equal(await c.sendGate(msg(), false), "hold");
  t.show([EMPTY]);
  assert.equal(await c.sendGate(msg(), false), "send");
  assert.equal(stopMarked("t1"), false);
  t.show([FIX]);
  assert.equal(await c.sendGate(msg(), false), "send", "words in the box after the mark: as before");
  state.hc = null;
});

test("a held message from the queue is not typed: no hc send", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY, FIX, FIX, FIX]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  t.show([FIX]);
  const y = cx();
  c.deliver(msg(), y); await settle(y);
  assert.deepEqual(t.calls.filter((a) => a[0] === "send"), []);
  assert.equal(c.queueOf("t1")[0].text, "next");
  state.hc = null;
});

test("a failed interrupt (pressed) marks too, and the mark never ends by time", async () => {
  hcAtT1ReadingInTurn([EMPTY]);
  const c = workingChatAtT1(), x = cx();
  state.hc = async (args) => {
    if (args[0] === "interrupt") return { code: 1, stderr: "no" };
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
    return { code: 0, stdout: EMPTY };
  };
  c.stop(x); await settle(x);
  assert.equal(stopMarked("t1"), true);
  const now = Date.now;
  Date.now = () => now() + 24 * 3600 * 1000;
  try { assert.equal(stopMarked("t1"), true, "a day later"); } finally { Date.now = now; }
  state.hc = null;
});

test("a message held by the mark says why (the agent's box holds words) and opens the terminal; held long, a row with that why", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY, FIX, FIX, FIX]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  c.note = null;
  t.show([FIX]);
  const y = cx();
  c.deliver(msg(), y); await settle(y);
  assert.equal(c.note?.text, c.tk.text.stoppedKept);
  assert.equal(c.note?.open, true);
  c.queues.set("t1", []);
  const z = cx();
  c.deliver({ ...msg(), heldSince: Date.now() - HOLD_MAX - 1 }, z); await settle(z);
  assert.equal(c.queueOf("t1")[0].failed, c.tk.text.stoppedKept);
  assert.deepEqual(t.calls.filter((a) => a[0] === "send"), []);
  state.hc = null;
});

test("the terminal gone ends the mark", async () => {
  hcAtT1ReadingInTurn([EMPTY, FIX, FIX, FIX]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  assert.equal(stopMarked("t1"), true);
  state.agents = [];
  assert.equal(await c.sendGate(msg(), false), "refuse");
  assert.equal(stopMarked("t1"), false);
  state.hc = null;
});

test("an agent with no readable box: no mark (nothing to check), the stop's own hold only", async () => {
  hcAtT1ReadingInTurn(["codex screen"], ["codex"]);
  const c = workingChatAtT1("codex"), x = cx();
  c.stop(x); await settle(x);
  assert.equal(stopMarked("t1"), false);
  assert.ok(stopUntil.get("t1") > Date.now());
  state.hc = null;
});

test("nothing pressed (no agent in front): no mark", async () => {
  hcAtT1ReadingInTurn([EMPTY], ["zsh"]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  assert.equal(stopMarked("t1"), false);
  state.hc = null;
});

test("the chat moves to another agent between the read of the words and the read after the clear: the words are kept", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY, FIX, EMPTY]);
  const c = workingChatAtT1(), x = cx();
  const hc0 = state.hc;
  state.hc = async (args) => { if (args[0] === "keys") c.addr = "t3"; return hc0(args); };
  c.stop(x); await settle(x);
  assert.deepEqual(t.calls.filter((a) => a[0] === "keys"), [["keys", "t1", "ctrl+c"]]);
  const q = c.queueOf("t1");
  assert.equal(q[0]?.text, "fix it");
  assert.equal(q[0]?.stopped, true);
  state.hc = null;
});

test("words Stop puts into the box are saved as a draft (not marked as saved)", async () => {
  hcAtT1ReadingInTurn([EMPTY, FIX, EMPTY]);
  const c = workingChatAtT1(), x = cx();
  c.stop(x); await settle(x);
  assert.equal(c.box.value(), "fix it");
  assert.equal(c.draftSig, "");
  state.hc = null;
});

test("a Stop whose task cannot start: nothing held, not stopping, no throw", () => {
  hcAtT1ReadingInTurn([EMPTY]);
  const c = workingChatAtT1(), x = cx();
  x.spawn = () => { throw new Error("gone"); };
  assert.doesNotThrow(() => c.stop(x));
  assert.equal(c.stopping, false);
  assert.equal(stopUntil.has("t1"), false);
  assert.equal(stopMarked("t1"), false);
  state.hc = null;
});

test("the queue does not drain while any copy presses an answer into that terminal", async () => {
  const { answering } = await import("../chat/shared.js");
  const c = workingChatAtT1();
  c.busy = () => "idle";
  Object.assign(c, { goneAt: new Map(), prunedAt: Date.now(), restartSeen: Infinity, isLive: () => true, actTick() {}, draftTick() {} });
  c.queueOf("t1").push(msg());
  const went = [];
  c.deliver = (m) => went.push(m.id);
  answering.add("t1");
  c.sendTick(cx());
  assert.deepEqual(went, []);
  answering.delete("t1");
  c.sendTick(cx());
  assert.deepEqual(went, ["m1"]);
});

test("a direct delivery waits while another copy answers in that terminal", async () => {
  const { answering } = await import("../chat/shared.js");
  const t = hcAtT1ReadingInTurn([EMPTY]);
  const c = workingChatAtT1(), x = cx();
  answering.add("t1");
  try {
    c.deliver(msg(), x); await settle(x);
    assert.deepEqual(t.calls.filter((a) => a[0] === "send"), []);
    assert.equal(c.queueOf("t1")[0].text, "next");
  } finally { answering.delete("t1"); state.hc = null; }
});

test("switching agents during Stop's screen read presses nothing in the old terminal", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY]);
  const c = workingChatAtT1(), x = cx(), hc0 = state.hc;
  state.hc = async (args) => {
    const r = await hc0(args);
    if (args[0] === "read") c.addr = "t2";
    return r;
  };
  try {
    c.stop(x); await settle(x);
    assert.deepEqual(t.calls.filter((a) => a[0] === "interrupt" || a[0] === "keys"), []);
  } finally { state.hc = null; }
});

test("a delivery whose screen read overlaps an answer waits before typing", async () => {
  const { answering } = await import("../chat/shared.js");
  const t = hcAtT1ReadingInTurn([EMPTY]);
  const c = workingChatAtT1(), x = cx(), hc0 = state.hc;
  state.hc = async (args) => {
    const r = await hc0(args);
    if (args[0] === "read") answering.add("t1");
    return r;
  };
  try {
    c.deliver(msg(), x); await settle(x);
    assert.deepEqual(t.calls.filter((a) => a[0] === "send"), []);
    assert.equal(c.queueOf("t1")[0].text, "next");
  } finally { answering.delete("t1"); state.hc = null; }
});

test("moved before the clear: the words stay in the agent's box, and a note waits for that agent", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY, FIX, FIX, FIX]);
  const c = workingChatAtT1(), x = cx(), hc0 = state.hc;
  let reads = 0;
  state.hc = async (args) => {
    const r = await hc0(args);
    if (args[0] === "read" && ++reads === 2) c.addr = "t3";
    return r;
  };
  c.stop(x); await settle(x);
  assert.deepEqual(t.calls.filter((a) => a[0] === "keys"), []);
  assert.equal(c.note, null, "nothing said in the other agent's chat");
  assert.equal(stopMarked("t1"), true);
  Object.assign(c, { placeLeave() {}, placeForget() {}, leaveDraft() {}, wakeUp() {}, tail: { open() {}, reset() {} },
    opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map(), heights: new RowHeights(), measureGen: 0 });
  c.follow_to("t1");
  assert.equal(c.note?.text, c.tk.text.stoppedKept);
  assert.equal(c.note?.open, true);
  c.note = null;
  c.follow_to("t3"); c.follow_to("t1");
  assert.equal(c.note, null, "once");
  state.hc = null;
});

test("moved before the press: nothing pressed, so no hold, no mark, no note", async () => {
  const t = hcAtT1ReadingInTurn([EMPTY]);
  const c = workingChatAtT1(), x = cx(), hc0 = state.hc;
  state.hc = async (args) => {
    const r = await hc0(args);
    if (args[0] === "read") c.addr = "t2";
    return r;
  };
  c.stop(x); await settle(x);
  assert.deepEqual(t.calls.filter((a) => a[0] === "interrupt"), []);
  assert.equal(stopUntil.has("t1"), false);
  assert.equal(stopMarked("t1"), false);
  assert.equal(c.note, null);
  state.hc = null;
});
