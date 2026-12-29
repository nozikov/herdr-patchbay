import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { SLATES, WROTE } = await import("../chat/shared.js");
const { WROTE_KEPT_MS } = await import("../slate.js");
const { HOLD_MAX } = await import("../queue.js");
const EMPTY = readFileSync(new URL("fixtures/screens/claude-empty.txt", import.meta.url), "utf8");

let calls, word, onRead;
const sends = () => calls.filter((a) => a[0] === "send").map((a) => a.at(-1));
const slate = (phase, over = {}) => { state.shared[SLATES] = [{ address: "t1", at: Date.now() - 1000, until: Date.now() + 60000, phase, ...over }]; };
const wrote = () => state.shared[WROTE]?.t1 ?? 0;

beforeEach(() => {
  calls = []; word = "idle"; onRead = () => {};
  state.shared = {};
  state.agents = [{ address: "t1", get status() { return word; } }];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
    if (args[0] === "read") { onRead(); return { code: 0, stdout: EMPTY }; }
    return { code: 0, stdout: "" };
  };
});
afterEach(() => { state.hc = null; state.agents = []; state.shared = undefined; state.trace = null; });

function chat() {
  const c = Object.create(Chat.prototype), tasks = [];
  Object.assign(c, { tk: uiOf(null), addr: "t1", machine: null, kind: "claude", phase: "ready", queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null,
    conv: { items: [], turns: [], rev: 1 }, tail: { path: "/logs/0a1b2c3d-5555-4222-8333-444455556666.jsonl" }, prunedAt: Date.now(), restartSeen: Infinity, reqAt: Infinity,
    width: 900, actTick() {}, draftTick() {}, toNewest() {}, box: { value: () => "" } });
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() {}, sleep: async () => {} };
  const settle = async () => { while (tasks.length) await tasks.shift(); };
  return { c, say: (text) => c.send({ text, files: [] }, cx), tick: async () => { c.sendTick(cx); await settle(); }, settle, cx };
}

test("written while the notebook is updated: the sidebar is told at once, the words wait for the turn's end and go once", async () => {
  slate("notebook"); word = "working";
  const s = chat();
  s.say("stop the release");
  assert.ok(wrote() >= state.shared[SLATES][0].at);
  await s.tick();
  assert.deepEqual(sends(), []);
  word = "idle"; state.shared[SLATES] = [];
  await s.tick(); await s.tick();
  assert.deepEqual(sends(), ["stop the release"]);
  assert.deepEqual(s.c.queueOf("t1"), []);
});

test("written once /clear is on its way: nothing is typed, not even by Send now, until the first message of the new conversation is in", async () => {
  slate("clear");
  const s = chat();
  s.say("stop the release");
  await s.tick();
  s.c.sendNow(s.c.queueOf("t1")[0], s.cx);
  await s.settle();
  assert.deepEqual(sends(), []);
  state.shared[SLATES] = [];
  await s.tick(); await s.tick();
  assert.deepEqual(sends(), ["stop the release"]);
});

test("a send already looking at the screen when /clear goes types nothing and goes later, however long the hold was", async () => {
  onRead = () => slate("clear");
  const s = chat();
  s.say("stop the release");
  await s.settle();
  assert.deepEqual(sends(), []);
  const [row] = s.c.queueOf("t1");
  assert.deepEqual([row.failed, row.sending, row.heldSince], [undefined, undefined, undefined]);
  onRead = () => {};
  state.shared[SLATES] = [];
  s.c.sentAt.set("t1", Date.now() - HOLD_MAX);
  await s.tick();
  assert.deepEqual(sends(), ["stop the release"]);
});

test("a clean slate that broke off lets the words go once its time is over", async () => {
  slate("clear", { until: Date.now() - 1 });
  const s = chat();
  s.say("stop the release");
  await s.settle();
  assert.deepEqual(sends(), ["stop the release"]);
});

test("a message that waited from before the clean slate stops it too", async () => {
  word = "working";
  const s = chat();
  s.say("stop the release");
  state.shared[WROTE] = { t1: Date.now() - 5000 };
  slate("notebook");
  await s.tick();
  assert.ok(wrote() >= state.shared[SLATES][0].at);
});

test("the marks of who wrote are not kept for ever", () => {
  state.shared[WROTE] = { t9: Date.now() - WROTE_KEPT_MS - 1 };
  chat().say("hi");
  assert.deepEqual(Object.keys(state.shared[WROTE]), ["t1"]);
});

test("the line over the box says in plain words what the clean slate does", () => {
  const { c } = chat(), T = c.tk.text;
  c.canStop = () => false;
  const line = () => { state.trace = []; c.statusRow(c.tk); return state.trace; };
  word = "working"; slate("notebook");
  assert.ok(line().includes(T["slate.notebook"]));
  word = "idle"; slate("clear"); c.phase = "finding";
  assert.ok(line().includes(T["slate.clear"]));
  state.shared[SLATES] = [];
  assert.deepEqual(line(), []);
  slate("clear"); c.followedAt = Date.now();
  assert.ok(line().includes(T["slate.clear"]), "opened while the new conversation starts");
  c.phase = "ready"; word = "working"; slate("notebook"); state.shared[WROTE] = { t1: Date.now() };
  assert.ok(!line().includes(T["slate.notebook"]), "the owner wrote: there will be no new conversation");
});

function atTheBox(phase) {
  const s = chat();
  let words = "stop the release";
  Object.assign(s.c, { phase, files: [], suggestions: () => [], box: { value: () => words, set_value: (v) => { words = v; }, set_rows() {} } });
  Object.assign(s.cx, { timer: { after() {} } });
  return { ...s, words: () => words, said: () => s.c.note?.text ?? null };
}

for (const phase of ["finding", "none"]) {
  test(`Enter while the new conversation starts and none is found yet (${phase}) promises the words after it and keeps the promise, however long it takes`, async () => {
    slate("clear");
    const s = atTheBox(phase);
    s.c.enter(s.cx);
    assert.deepEqual([s.said(), s.c.note.warn, s.words()], [s.c.tk.text["slate.clear"], false, "stop the release"]);
    s.c.early.until = Date.now() - 1;
    s.c.earlyEnterTick(s.cx);
    assert.ok(s.c.early, "the clean slate outlasts the usual wait");
    state.shared[SLATES] = [];
    s.c.phase = "ready";
    s.c.earlyEnterTick(s.cx);
    await s.settle();
    assert.deepEqual([sends(), s.words(), s.c.early], [["stop the release"], "", null]);
  });
}

test("Enter kept while the conversation opens tells the sidebar the owner wrote, so no new conversation starts over it", () => {
  slate("notebook");
  const s = atTheBox("finding");
  s.c.enter(s.cx);
  assert.ok(wrote() >= state.shared[SLATES][0].at);
});

test("a clean slate does not hide the true reason: no agent, or an agent waiting for an answer", () => {
  slate("clear");
  const gone = atTheBox("ended"), T = gone.c.tk.text;
  gone.c.enter(gone.cx);
  word = "blocked";
  const asks = atTheBox("ready");
  asks.c.enter(asks.cx);
  assert.deepEqual([gone.said(), asks.said()], [T["enter.noAgent"], T["enter.asks"]]);
});

test("an agent Herdr has no state for is held by a clean slate the same way and gets the words once", async () => {
  state.agents = [];
  state.terminals = [{ address: "t1", state: "live", program: { key: "claude" }, foreground: { argv: ["claude"], pid: 7 } }];
  const s = chat();
  s.c.silentSeen = new Map([["t1", { pid: 7, at: 0 }]]);
  assert.ok(s.c.isSilent("t1"));
  slate("clear");
  s.say("stop the release");
  await s.tick();
  assert.deepEqual(sends(), []);
  state.shared[SLATES] = [];
  await s.tick(); await s.tick();
  state.terminals = [];
  assert.deepEqual([sends(), s.c.queueOf("t1")], [["stop the release"], []]);
});
