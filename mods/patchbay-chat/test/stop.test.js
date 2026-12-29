import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { adapterFor } from "../agents/index.js";
import { stopFlow } from "../stop-run.js";

const screen = (name) => readFileSync(new URL(`fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const claude = adapterFor("claude"), codex = adapterFor("codex");
const EMPTY = screen("claude-empty");
const FIX = EMPTY.replace(/^❯[\s\u00a0]*$/m, "❯ fix it");
const BACK = screen("claude-interrupted");

function terminalIo(screens, { status = "working", interrupt = { code: 0 }, front = true } = {}) {
  const io = { reads: 0, interrupts: 0, keysSent: [], waits: [] };
  io.status = () => status;
  io.read = async () => screens[Math.min(io.reads++, screens.length - 1)];
  io.interrupt = async () => { io.interrupts++; return interrupt; };
  io.keys = async (list) => { io.keysSent.push(list); };
  io.wait = async (ms) => { io.waits.push(ms); };
  io.front = async () => front;
  return io;
}
const WORKING = { busy: "working" };

test("idle: nothing is read or pressed", async () => {
  const io = terminalIo([EMPTY], { status: "idle" });
  const r = await stopFlow(io, claude, WORKING);
  assert.equal(r.pressed, false);
  assert.equal(io.interrupts, 0);
  assert.equal(io.reads, 0);
});

test("Herdr says working but the turn is over (background tasks): not pressed", async () => {
  const io = terminalIo([EMPTY]);
  const r = await stopFlow(io, claude, { busy: "background" });
  assert.equal(r.pressed, false);
  assert.equal(io.interrupts, 0);
});

test("a question dialog on screen: not pressed", async () => {
  const io = terminalIo([screen("claude-ask-single")]);
  assert.equal((await stopFlow(io, claude, WORKING)).pressed, false);
  assert.equal(io.interrupts, 0);
});

test("a dialog in place of the box (a permission prompt): not pressed", async () => {
  const io = terminalIo([screen("claude-permission")]);
  assert.equal((await stopFlow(io, claude, WORKING)).pressed, false);
  assert.equal(io.interrupts, 0);
});

test("an unreadable screen: not pressed", async () => {
  const io = terminalIo([null]);
  assert.equal((await stopFlow(io, claude, WORKING)).pressed, false);
  assert.equal(io.interrupts, 0);
});

test("no agent in front of its terminal (a shell, unknown): not pressed", async () => {
  const io = terminalIo([EMPTY], { front: false });
  assert.equal((await stopFlow(io, claude, WORKING)).pressed, false);
  assert.equal(io.interrupts, 0);
  const none = terminalIo([EMPTY]);
  delete none.front;
  assert.equal((await stopFlow(none, claude, WORKING)).pressed, false);
  assert.equal(none.interrupts, 0);
});

test("a failed interrupt: not pressed, failed, nothing else", async () => {
  for (const interrupt of [null, { code: 1, stderr: "no" }]) {
    const io = terminalIo([EMPTY, FIX], { interrupt });
    const r = await stopFlow(io, claude, WORKING);
    assert.deepEqual(r, { pressed: false, taken: null, kept: false, failed: true });
    assert.equal(io.reads, 1);
    assert.deepEqual(io.keysSent, []);
  }
});

test("the words come back and one clear empties the box: taken", async () => {
  const io = terminalIo([EMPTY, FIX, EMPTY]);
  const r = await stopFlow(io, claude, WORKING);
  assert.deepEqual(r, { pressed: true, taken: "fix it", kept: false, failed: false });
  assert.equal(io.interrupts, 1);
  assert.deepEqual(io.keysSent, [["ctrl+c"]]);
  assert.equal(io.reads, 3);
  assert.ok(io.waits.every((ms) => ms === 150));
});

test("the recorded interrupted screen: its three lines taken, without the hc tag they came wrapped in when sent from another terminal", async () => {
  const io = terminalIo([EMPTY, BACK, EMPTY]);
  const r = await stopFlow(io, claude, WORKING);
  assert.equal(r.taken, "Write a 900-word essay about mountains in your reply.\nNo tools.\nThird line here.");
});

test("the words come back on the third read: still taken", async () => {
  const io = terminalIo([EMPTY, EMPTY, EMPTY, FIX, EMPTY]);
  const r = await stopFlow(io, claude, WORKING);
  assert.equal(r.taken, "fix it");
  assert.equal(io.reads, 5);
});

test("the clear leaves words in the box: kept, and clear is pressed only once, as a second clear on an empty box would start the agent's «press again to exit»", async () => {
  const io = terminalIo([EMPTY, FIX, FIX, FIX, FIX]);
  const r = await stopFlow(io, claude, WORKING);
  assert.deepEqual(r, { pressed: true, taken: null, kept: true, failed: false });
  assert.deepEqual(io.keysSent, [["ctrl+c"]]);
  assert.equal(io.reads, 3);
});

test("the box unreadable after the clear: kept, nothing more", async () => {
  const io = terminalIo([EMPTY, FIX, null]);
  const r = await stopFlow(io, claude, WORKING);
  assert.equal(r.kept, true);
  assert.deepEqual(io.keysSent, [["ctrl+c"]]);
});

test("no clear key for this agent: words stay, kept", async () => {
  const io = terminalIo([EMPTY, FIX]);
  const r = await stopFlow(io, { ...claude, stopKeys: null }, WORKING);
  assert.deepEqual(r, { pressed: true, taken: null, kept: true, failed: false });
  assert.deepEqual(io.keysSent, []);
});

test("the box empty after the interrupt: stopped, nothing taken, no clear (a clear goes only onto words that came back)", async () => {
  const io = terminalIo([EMPTY]);
  const r = await stopFlow(io, claude, WORKING);
  assert.deepEqual(r, { pressed: true, taken: null, kept: false, failed: false });
  assert.deepEqual(io.keysSent, []);
  assert.equal(io.reads, 4);
});

test("the person's own words were in the agent's box before: not cleared, a plain stop, as they are not the stopped message", async () => {
  const io = terminalIo([FIX]);
  const r = await stopFlow(io, claude, WORKING);
  assert.deepEqual(r, { pressed: true, taken: null, kept: false, failed: false });
  assert.deepEqual(io.keysSent, []);
});

test("an interrupt that says nothing was pressed: the run ends as if it never began, not failed", async () => {
  const io = terminalIo([EMPTY, FIX], { interrupt: { pressed: false } });
  assert.deepEqual(await stopFlow(io, claude, WORKING), { pressed: false, taken: null, kept: false, failed: false });
  assert.equal(io.reads, 1);
  assert.deepEqual(io.keysSent, []);
});

test("an interrupt or a front check that throws: failed, or nothing pressed, never a key after it", async () => {
  const thrown = terminalIo([EMPTY, FIX]);
  thrown.interrupt = async () => { throw new Error("hc gone"); };
  assert.deepEqual(await stopFlow(thrown, claude, WORKING), { pressed: false, taken: null, kept: false, failed: true });
  assert.deepEqual(thrown.keysSent, []);
  const front = terminalIo([EMPTY]);
  front.front = async () => { throw new Error("hc gone"); };
  assert.equal((await stopFlow(front, claude, WORKING)).pressed, false);
  assert.equal(front.interrupts, 0);
  assert.equal(front.reads, 0);
});

test("the clear key that throws: the words are kept in the agent's box and nothing more is pressed or read", async () => {
  const io = terminalIo([EMPTY, FIX, EMPTY]);
  io.keys = async (list) => { io.keysSent.push(list); throw new Error("hc gone"); };
  const r = await stopFlow(io, claude, WORKING);
  assert.deepEqual(r, { pressed: true, taken: null, kept: true, failed: false });
  assert.deepEqual(io.keysSent, [["ctrl+c"]]);
  assert.equal(io.reads, 2);
});

test("Herdr stops saying working during the screen read: nothing pressed", async () => {
  const io = terminalIo([EMPTY]);
  let asked = 0;
  io.status = () => (asked++ === 0 ? "working" : "idle");
  assert.equal((await stopFlow(io, claude, WORKING)).pressed, false);
  assert.equal(io.interrupts, 0);
});

test("an agent without a readable box (Codex): the interrupt and nothing else", async () => {
  const io = terminalIo(["codex screen"]);
  const r = await stopFlow(io, codex, WORKING);
  assert.deepEqual(r, { pressed: true, taken: null, kept: false, failed: false });
  assert.equal(io.interrupts, 1);
  assert.equal(io.reads, 1);
  assert.deepEqual(io.keysSent, []);
  assert.equal(codex.stopKeys, null);
  assert.deepEqual(claude.stopKeys, { clear: ["ctrl+c"] });
});

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { stopUntil } = await import("../chat/shared.js");

function workingChat(boxText = "", over = {}) {
  stopUntil.clear();
  const c = Object.create(Chat.prototype);
  let value = boxText;
  const box = { value: () => value, set_value(v) { value = v; }, set_rows() {}, focus() {} };
  Object.assign(c, { tk: uiOf(null), conv: { items: [] }, addr: "t1", machine: null, kind: "claude", phase: "ready", box, files: [], queues: new Map(), ...over });
  c.statusOf = () => "working";
  c.busy = () => "working";
  c.sizeBox = () => {};
  return c;
}
const cx = () => { const out = { notified: 0, spawned: [] }; out.notify = () => { out.notified++; }; out.spawn = (fn) => { out.spawned.push(fn(out)); }; out.sleep = async () => {}; return out; };
const settle = async (x) => { await Promise.all(x.spawned); };
function hcReplayingScreens(screens, argv = ["claude"]) {
  const calls = [];
  let n = 0;
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv } }) };
    if (args[0] === "read") return { code: 0, stdout: screens[Math.min(n++, screens.length - 1)] };
    return { code: 0, stdout: "" };
  };
  return calls;
}

test("stop: words taken go into the chat's empty box", async () => {
  const calls = hcReplayingScreens([EMPTY, FIX, EMPTY]);
  const c = workingChat(""), x = cx();
  assert.equal(c.canStop(), true);
  c.stop(x); await settle(x);
  assert.equal(c.box.value(), "fix it");
  assert.deepEqual(calls.filter((a) => a[0] !== "read" && a[0] !== "get"), [["interrupt", "t1"], ["keys", "t1", "ctrl+c"]]);
  assert.equal(c.note.text, c.tk.text.stopped);
  assert.equal(c.stopping, false);
  state.hc = null;
});

test("stop: the front check comes first, so no process call sits between the last screen read and the press", async () => {
  const calls = hcReplayingScreens([EMPTY, FIX, EMPTY]);
  const c = workingChat(""), x = cx();
  c.stop(x); await settle(x);
  const kinds = calls.map((a) => a[0]);
  assert.deepEqual(kinds.slice(0, 3), ["get", "read", "interrupt"]);
  assert.equal(kinds.filter((k) => k === "get").length, 1);
  state.hc = null;
});

test("stopFlow: front, then the screen, then the press", async () => {
  const order = [];
  const io = terminalIo([EMPTY, FIX, EMPTY]);
  const { read, front, interrupt } = io;
  Object.assign(io, { read: () => { order.push("read"); return read(); }, front: () => { order.push("front"); return front(); },
    interrupt: () => { order.push("interrupt"); return interrupt(); } });
  await stopFlow(io, claude, WORKING);
  assert.deepEqual(order.slice(0, 3), ["front", "read", "interrupt"]);
});

test("stop: words taken with words in the box become the first waiting message", async () => {
  hcReplayingScreens([EMPTY, FIX, EMPTY]);
  const c = workingChat("mine"), x = cx();
  c.queueOf("t1").push({ id: "old", text: "later", files: [] });
  c.stop(x); await settle(x);
  assert.equal(c.box.value(), "mine");
  assert.deepEqual(c.queueOf("t1").map((m) => m.text), ["fix it", "later"]);
  assert.equal(c.queueOf("t1")[0].stopped, true, "the taken words do not wait for the person (stopped) and would be sent by themselves");
  state.hc = null;
});

test("stop: kept words say so, and the note opens the terminal", async () => {
  hcReplayingScreens([EMPTY, FIX, FIX, FIX]);
  const c = workingChat(""), x = cx();
  c.stop(x); await settle(x);
  assert.equal(c.note.text, c.tk.text.stoppedKept);
  assert.equal(c.note.warn, true);
  assert.equal(c.note.open, true);
  state.hc = null;
});

test("stop: one at a time per terminal, and not again right after (Herdr still says working)", async () => {
  const calls = hcReplayingScreens([EMPTY]);
  const a = workingChat(""), b = workingChat(""), x = cx();
  stopUntil.clear();
  a.stop(x); b.stop(x); await settle(x);
  a.stop(x); await settle(x);
  assert.equal(calls.filter((c) => c[0] === "interrupt").length, 1);
  state.hc = null;
});

test("canStop: not during an answer run, a restart, blocked or the background state", async () => {
  const { restarting } = await import("../chat/shared.js");
  assert.equal(workingChat("", { addr: "t9", ansBusy: true }).canStop(), false);
  restarting.add("t8");
  assert.equal(workingChat("", { addr: "t8" }).canStop(), false);
  restarting.delete("t8");
  const bg = workingChat("", { addr: "t7" });
  bg.busy = () => "background";
  assert.equal(bg.canStop(), false);
  const bl = workingChat("", { addr: "t6" });
  bl.statusOf = () => "blocked";
  assert.equal(bl.canStop(), false);
  assert.equal(workingChat("", { addr: "t5" }).canStop(), true);
});

test("stop: a chat that moved to another agent drops the run's words and presses no clear", async () => {
  const calls = hcReplayingScreens([EMPTY, FIX, EMPTY]);
  const c = workingChat("", { addr: "t4" }), x = cx();
  const hc0 = state.hc;
  state.hc = async (args) => { if (args[0] === "interrupt") c.addr = "t3"; return hc0(args); };
  c.stop(x); await settle(x);
  assert.equal(c.box.value(), "");
  assert.deepEqual(calls.filter((a) => a[0] === "keys"), []);
  state.hc = null;
});

test("stop: a shell in front of the terminal: no interrupt", async () => {
  const calls = hcReplayingScreens([EMPTY], ["zsh"]);
  const c = workingChat(""), x = cx();
  c.stop(x); await settle(x);
  assert.deepEqual(calls.filter((a) => a[0] === "interrupt"), []);
  state.hc = null;
});

test("stop: the hold while the run goes is bounded, so a run that never ends frees the queue, and stays after a throw past the interrupt", async () => {
  hcReplayingScreens([EMPTY]);
  const c = workingChat(""), x = cx();
  let during = null;
  const hc0 = state.hc;
  state.hc = async (args) => { if (args[0] === "interrupt") during = stopUntil.get("t1"); return hc0(args); };
  x.sleep = async () => { throw new Error("gone"); };
  c.stop(x); await settle(x);
  assert.ok(Number.isFinite(during) && during <= Date.now() + 45000);
  assert.ok(stopUntil.get("t1") > Date.now(), "held a moment after the interrupt went");
  assert.equal(c.stopping, false);
  state.hc = null;
});

test("stop: words in the agent's box before the press: «Stopped», not that the message stayed there", async () => {
  hcReplayingScreens([FIX]);
  const c = workingChat(""), x = cx();
  c.stop(x); await settle(x);
  assert.equal(c.note.text, c.tk.text.stopped);
  state.hc = null;
});

test("canStop: not while any copy presses an answer into this terminal", async () => {
  const { answering } = await import("../chat/shared.js");
  answering.add("t2");
  assert.equal(workingChat("", { addr: "t2" }).canStop(), false);
  answering.delete("t2");
  assert.equal(workingChat("", { addr: "t2" }).canStop(), true);
});

test("Send now sends a stopped message", async () => {
  const c = workingChat("");
  const msg = { id: "s1", addr: "t1", text: "fix it", files: [], stopped: true };
  c.queueOf("t1").push(msg);
  const sent = [];
  c.deliver = (m) => { sent.push(m); };
  c.sendNow(msg, cx());
  assert.deepEqual(sent, [msg]);
});

const cutShortByHerdr = () => { throw new Error("`herdr.hc`: hc took longer than 30 s and was stopped"); };
async function stopWithLate(what, statusAfter = "working") {
  const calls = hcReplayingScreens([EMPTY]), plain = state.hc;
  const c = workingChat(""), x = cx();
  state.hc = async (args) => {
    if (args[0] !== what) return plain(args);
    calls.push(args);
    c.statusOf = () => statusAfter;
    return cutShortByHerdr();
  };
  c.stop(x); await settle(x);
  state.hc = null;
  return { note: c.note.text, T: c.tk.text, interrupts: calls.filter((a) => a[0] === "interrupt").length };
}

test("stop cut short: the agent stopped all the same, so it says stopped; still working, it says it is not clear; never pressed twice", async () => {
  const stopped = await stopWithLate("interrupt", "idle");
  assert.deepEqual([stopped.note, stopped.interrupts], [stopped.T.stopped, 1]);
  const unsure = await stopWithLate("interrupt");
  assert.deepEqual([unsure.note, unsure.interrupts], [unsure.T.stopUnsure, 1]);
});

test("stop cut short before the press: it says Stop was not pressed", async () => {
  for (const what of ["get", "read"]) {
    const r = await stopWithLate(what);
    assert.deepEqual([r.note, r.interrupts], [r.T.stopNotPressed, 0], what);
  }
});
