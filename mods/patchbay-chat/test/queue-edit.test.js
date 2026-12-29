import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chat } from "./rows-snapshot.mjs";
import { restarting } from "../chat/shared.js";

const fakeBox = (v = "") => ({ v, focused: 0, value() { return this.v; }, set_value(x) { this.v = x; }, set_rows() {}, focus() { this.focused++; } });
const fakeCx = () => ({ notified: 0, notify() { this.notified++; }, timer: { after() {} } });
const msg = (id, text, over = {}) => ({ id, addr: "t1", machine: null, kind: "claude", text, files: [], ...over });

function setup({ status = "free", box = "", files = [], queue = [] } = {}) {
  restarting.clear();
  const c = chat({ addr: "t1", machine: null, phase: "ready", kind: "claude", box: fakeBox(box), files, sentAt: new Map(), goneAt: new Map(),
    slashOff: null, boxKey: "1|false", lineH: 21, textH: 21, pinned: true, stick: true, drafts: { clear() {} }, draftKey: null });
  c.queues.set("t1", queue);
  c.busy = () => status;
  c.statusOf = () => status;
  c.isLive = () => true;
  c.calls = { delivered: [] };
  c.deliver = (m, _cx, steer) => { c.calls.delivered.push([m.text, Boolean(steer)]); };
  return c;
}

test("editQueued: the second of two waiting messages comes back, the draft takes its place", () => {
  const q = [msg("a", "A"), msg("b", "B", { files: [{ path: "/x.png" }] })];
  const c = setup({ box: "draft", queue: q });
  const cx = fakeCx();
  c.editQueued(q[1], cx);
  assert.equal(c.box.value(), "B");
  assert.deepEqual(c.files, [{ path: "/x.png" }]);
  assert.deepEqual(c.queueOf("t1").map((m) => m.text), ["A", "draft"]);
  assert.equal(c.box.focused, 1);
});

test("editQueued: a stopped row is editable; the draft that replaces it is an ordinary waiting message", () => {
  const q = [msg("a", "A", { stopped: true })];
  const c = setup({ box: "draft", queue: q });
  c.editQueued(q[0], fakeCx());
  assert.equal(c.box.value(), "A");
  assert.equal(c.queueOf("t1").length, 1);
  assert.equal(c.queueOf("t1")[0].text, "draft");
  assert.equal(c.queueOf("t1")[0].stopped, true, "the draft waits for the person, the agent being free");
  assert.equal(c.queueOf("t1")[0].fromBox, true, "marked: Stop did not make it (it reads «Waiting for you»)");
});

test("editQueued: the draft waits for the person after a failed row and a free agent; stays ordinary after a waiting row while working", () => {
  const q = [msg("a", "A", { failed: "no" })];
  const c = setup({ status: "free", box: "half", queue: q });
  c.editQueued(q[0], fakeCx());
  assert.equal(c.queueOf("t1")[0].stopped, true);
  const q2 = [msg("b", "B")];
  const w = setup({ status: "working", box: "half", queue: q2 });
  w.editQueued(q2[0], fakeCx());
  assert.ok(!w.queueOf("t1")[0].stopped);
  assert.ok(!w.queueOf("t1")[0].fromBox);
  const q3 = [msg("c", "C", { stopped: true })];
  const x = setup({ status: "working", box: "half", queue: q3 });
  x.editQueued(q3[0], fakeCx());
  assert.equal(x.queueOf("t1")[0].stopped, true);
});

test("editQueued and quote: the box's new words are saved by the next draft tick", () => {
  const q = [msg("a", "A")];
  const c = setup({ box: "", queue: q });
  c.draftSig = "same";
  c.editQueued(q[0], fakeCx());
  assert.equal(c.draftSig, "");
  c.draftSig = "same";
  c.quote({ text: "hi" }, fakeCx());
  assert.equal(c.draftSig, "");
});

test("sendBoxNow: blocked with the question form up: nothing sent, the words stay", () => {
  const c = setup({ status: "blocked", box: "own answer" });
  c.ans = { step: 0 };
  c.sendBoxNow(fakeCx());
  assert.deepEqual(c.calls.delivered, []);
  assert.equal(c.queueOf("t1").length, 0);
  assert.equal(c.box.value(), "own answer");
});

test("editQueued: a sending message is left alone; an empty draft leaves the queue shorter", () => {
  const q = [msg("a", "A", { sending: true })];
  const c = setup({ box: "x", queue: q });
  c.editQueued(q[0], fakeCx());
  assert.equal(c.box.value(), "x");
  assert.equal(c.queueOf("t1").length, 1);
  const q2 = [msg("b", "B", { failed: "no" })];
  const d = setup({ queue: q2 });
  d.editQueued(q2[0], fakeCx());
  assert.equal(d.box.value(), "B");
  assert.equal(d.queueOf("t1").length, 0);
});

test("sendBoxNow: working: queued and delivered once with steer", () => {
  const c = setup({ status: "working", box: "go" });
  c.sendBoxNow(fakeCx());
  assert.deepEqual(c.calls.delivered, [["go", true]]);
  assert.equal(c.box.value(), "");
});

test("sendBoxNow: blocked delivers nothing and keeps the words; empty box does nothing", () => {
  const c = setup({ status: "blocked", box: "go" });
  c.sendBoxNow(fakeCx());
  assert.deepEqual(c.calls.delivered, []);
  assert.equal(c.box.value(), "go");
  const e = setup({ status: "working", box: "  " });
  e.sendBoxNow(fakeCx());
  assert.deepEqual(e.calls.delivered, []);
  assert.equal(e.queueOf("t1").length, 0);
});

test("sendBoxNow: free: what Enter does, once, not a steered delivery", () => {
  const c = setup({ status: "free", box: "go" });
  let n = 0;
  const was = c.sendBox;
  c.sendBox = function (cx) { n++; return was.call(this, cx); };
  c.sendBoxNow(fakeCx());
  assert.equal(n, 1);
  assert.deepEqual(c.calls.delivered, [["go", false]]);
});

test("sendTip: send, queue plus the key hint, needs you", () => {
  const T = setup().tk.text;
  assert.equal(setup({ status: "free" }).sendTip(), T.sendsNow);
  assert.equal(setup({ status: "background" }).sendTip(), T.sendsNow);
  assert.equal(setup({ status: "working" }).sendTip(), `${T.queues} · ${T.sendNowKey}`);
  assert.equal(setup({ status: "blocked" }).sendTip(), T.needsYou);
});

test("quote: the whole reply before the words already in the box, files kept, box focused", () => {
  const c = setup({ box: "mine", files: [{ path: "/a.png" }] });
  c.quote({ text: "hello\nthere\n\n" }, fakeCx());
  assert.equal(c.box.value(), "> hello\n> there\n\nmine");
  assert.deepEqual(c.files, [{ path: "/a.png" }]);
  assert.equal(c.box.focused, 1);
  const d = setup();
  d.quote({ text: "hello" }, fakeCx());
  assert.equal(d.box.value(), "> hello\n\n");
});
