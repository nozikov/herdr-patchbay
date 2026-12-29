import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { DEBUG_KEY } = await import("../chat/shared.js");

const STOP = new Error("stop");
const pending = () => new Promise(() => {});

beforeEach(() => Object.assign(state, { shared: {}, sets: [], watchFolder: null }));

function looping(over = {}, turns = 1) {
  const log = [], naps = [], sleeps = [];
  const c = Object.create(Chat.prototype);
  Object.assign(c, {
    addr: "t1", machine: null, shown: true, phase: "ready", side: false, conv: null, tail: { path: "/logs/a/s.jsonl", start: 0 },
    locate: async () => { log.push("locate"); }, pull: async () => { log.push("pull"); }, placeTurnEnd: () => { log.push("kept"); },
    readActivity: async () => {}, readHint: async () => {}, publishDebug() {}, status: () => "idle", queues: new Map(),
    nap: (_cx, ms) => { naps.push(ms); return naps.length > turns ? Promise.reject(STOP) : Promise.resolve(); },
    ...over,
  });
  const cx = { notify() {}, spawn() {}, sleep: async (ms) => { sleeps.push(ms); } };
  return { c, log, naps, sleeps, run: () => assert.rejects(c.follow(cx), STOP) };
}

test("the follow loop naps 60 s while hidden with nothing to follow, 15 s while hidden behind a working agent, a waiting message or a log not found yet, 0.6 s while the shown agent works and 4 s otherwise", async () => {
  const quiet = looping({ shown: false });
  await quiet.run();
  assert.equal(quiet.naps[0], 60000);
  const behind = [{ status: () => "working" }, { queues: new Map([["t1", [{ text: "next" }]]]) }, { tail: { path: null, start: 0 } }];
  for (const over of behind) {
    const hidden = looping({ shown: false, ...over });
    await hidden.run();
    assert.equal(hidden.naps[0], 15000);
  }
  const working = looping({ machine: "m1", status: () => "working" });
  await working.run();
  assert.equal(working.naps[0], 600);
  const idle = looping({ machine: "m1" });
  await idle.run();
  assert.equal(idle.naps[0], 4000);
});

test("a write in the log's folder wakes the loop, let settle 80 ms first so a burst of writes is one read", async () => {
  const dirs = [];
  state.watchFolder = (dir) => { dirs.push(dir); return Promise.resolve(); };
  const s = looping({ nap: (_cx, ms) => { s.naps.push(ms); return s.naps.length > 2 ? Promise.reject(STOP) : pending(); } });
  await s.run();
  assert.deepEqual([...new Set(dirs)], ["/logs/a"]);
  assert.deepEqual(s.sleeps, [80, 80]);
});

test("one folder watch at a time: the folder may stay quiet for hours, so a watch still waiting is not started again", async () => {
  let watches = 0;
  state.watchFolder = () => { watches++; return pending(); };
  const s = looping({}, 3);
  await s.run();
  assert.equal(watches, 1);
  assert.equal(s.c.watching.dir, "/logs/a");
});

test("a folder quiet for hours holds no more memory than one nap, since Herdr's script memory is one for all mods: the waiting watch is subscribed to once, however many naps pass", async (t) => {
  const NAPS = 200;
  const then = Promise.prototype.then;
  const subscribed = new Map();
  t.after(() => { Promise.prototype.then = then; });
  Promise.prototype.then = function (...a) { subscribed.set(this, (subscribed.get(this) ?? 0) + 1); return then.apply(this, a); };
  state.watchFolder = pending;
  const s = looping({}, NAPS);
  await s.run();
  assert.equal(s.naps.length, NAPS + 1);
  assert.ok(Math.max(...subscribed.values()) <= 2, `${Math.max(...subscribed.values())} subscriptions to one promise`);
});

test("a folder watch that fails: the loop goes on by its timer and does not watch again for a minute", async () => {
  let watches = 0;
  state.watchFolder = () => { watches++; return Promise.reject(new Error("no watch")); };
  const s = looping({ nap: (_cx, ms) => { s.naps.push(ms); return s.naps.length > 3 ? Promise.reject(STOP) : new Promise((r) => setImmediate(r)); } });
  await s.run();
  assert.equal(watches, 1);
  assert.ok(Date.now() - s.c.watchFailed < 1000);
  assert.deepEqual(s.naps, [4000, 4000, 4000, 4000]);
});

test("only the watch that ended clears itself, never a newer one for another folder", async () => {
  const ends = [];
  state.watchFolder = () => new Promise((r) => ends.push(r));
  const s = looping({}, 2);
  s.c.pull = async () => { if (ends.length === 1) s.c.tail.path = "/logs/b/s.jsonl"; };
  await s.run();
  assert.equal(s.c.watching.dir, "/logs/b");
  ends[0]();
  await new Promise((r) => setImmediate(r));
  assert.equal(s.c.watching?.dir, "/logs/b");
  ends[1]();
  await new Promise((r) => setImmediate(r));
  assert.equal(s.c.watching, null);
});

test("an agent on another machine: no folder watch, only the timer", async () => {
  let watches = 0;
  state.watchFolder = () => { watches++; return pending(); };
  await looping({ machine: "m1" }, 2).run();
  assert.equal(watches, 0);
});

test("the agent just stopped working: its last records are pulled first, the place kept, before locate looks again", async () => {
  const s = looping({ pullFirst: true });
  await s.run();
  assert.deepEqual(s.log.slice(0, 4), ["pull", "kept", "locate", "pull"]);
  assert.equal(s.c.pullFirst, false);
  const ended = looping({ pullFirst: true, phase: "ended" });
  await ended.run();
  assert.deepEqual(ended.log.slice(0, 2), ["kept", "locate"]);
});

test("locate looks again only every 4 s for the same agent, at once for another agent or while no log is known", async () => {
  const s = looping({ machine: "m1" }, 3);
  s.c.pull = async () => { if (s.naps.length === 1) s.c.addr = "t2"; };
  await s.run();
  assert.equal(s.log.filter((x) => x === "locate").length, 2);
  const noLog = looping({ machine: "m1", tail: { path: null } }, 2);
  await noLog.run();
  assert.equal(noLog.log.filter((x) => x === "locate").length, 3);
});

test("the list's top in view without a wheel (dragged by the scrollbar): one earlier page by itself, and only one", async () => {
  let loads = 0;
  const s = looping({ machine: "m1", range: { start: 1, end: 9 }, tail: { path: "/l/s.jsonl", start: 400, pageMessages: 5 }, loadEarlier: () => { loads++; } }, 3);
  await s.run();
  assert.equal(loads, 1);
  const below = looping({ machine: "m1", range: { start: 2, end: 9 }, tail: { path: "/l/s.jsonl", start: 400, pageMessages: 5 }, loadEarlier: () => { loads++; } });
  await below.run();
  assert.equal(loads, 1);
});

test("a turn of the loop that throws shows its error, and the next good turn clears it", async () => {
  let n = 0;
  const s = looping({ machine: "m1", readHint: async () => { if (++n === 1) throw new Error("hc read failed"); } }, 2);
  const errors = [];
  s.c.publishDebug = () => errors.push(s.c.error);
  await s.run();
  assert.deepEqual(errors, ["hc read failed", null]);
  assert.equal(s.c.error, null);
});

function debugChat(over = {}) {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { addr: "t1", tail: { path: "/l/s.jsonl" }, focused: true, focusAsked: 2, shown: true, inPane: false, range: { start: 0, end: 3 }, ...over });
  return c;
}

test("publishDebug: setShared re-renders every mod, so the debug key is written only when it changed; the side copy writes its own", () => {
  const c = debugChat();
  c.publishDebug();
  c.publishDebug();
  assert.deepEqual(state.sets, [[DEBUG_KEY, { addr: "t1", path: "/l/s.jsonl", focused: true, asked: 2, shown: true, pane: false, drew: true, renderError: null }]]);
  c.shown = false;
  c.publishDebug();
  assert.equal(state.sets.length, 2);
  debugChat({ side: true }).publishDebug();
  assert.equal(state.sets[2][0], `${DEBUG_KEY}.side`);
});

test("publishDebug: a render error counts for 10 s; meanwhile the list is not taken as drawn", () => {
  const c = debugChat({ renderErr: { at: Date.now(), message: "boom" } });
  c.publishDebug();
  assert.deepEqual([state.sets[0][1].drew, state.sets[0][1].renderError], [false, "boom"]);
  c.renderErr = { at: Date.now() - 10001, message: "boom" };
  c.publishDebug();
  assert.deepEqual([state.sets[1][1].drew, state.sets[1][1].renderError], [true, null]);
});

test("loadEarlier: one page at a time; the list itself keeps the rows on screen where they were, so nothing pulls against the wheel", async () => {
  const c = Object.create(Chat.prototype);
  const rows = [{ id: "top" }, { id: "u1" }, { id: "a1" }, { id: "u2" }];
  let notified = 0, rebuilt = 0;
  Object.assign(c, { tail: { path: "/l/s.jsonl", start: 300, earlier: async () => true }, range: { start: 2, end: 4 },
    rows: () => rows, rebuild: async () => { rebuilt++; } });
  const tasks = [];
  const cx = { notify() { notified++; }, spawn: (f) => tasks.push(f(cx)) };
  c.loadEarlier(cx);
  assert.equal(c.loadingEarlier, true);
  c.loadEarlier(cx);
  assert.equal(tasks.length, 1);
  await Promise.all(tasks);
  assert.equal(rebuilt, 1);
  assert.equal(c.anchor, undefined);
  assert.equal(c.loadingEarlier, false);
  assert.ok(notified >= 2);
});

test("loadResults: an opened row's outputs are read from the log only now, once each, at most 40 offsets a read", async () => {
  const c = Object.create(Chat.prototype);
  const asked = [];
  Object.assign(c, { results: new Map(), tail: { path: "/l/s.jsonl", results: async (offs) => { asked.push(offs); return new Map(); } } });
  const steps = Array.from({ length: 45 }, (_, i) => ({ id: `s${i}`, out: i }));
  const tasks = [];
  const cx = { notify() {}, spawn: (f) => tasks.push(f(cx)) };
  c.loadResults({ steps: [...steps, { id: "none" }] }, cx);
  await Promise.all(tasks);
  assert.equal(asked[0].length, 40);
  assert.equal(c.results.has("none"), false);
  c.loadResults({ steps }, cx);
  assert.equal(asked.length, 1);
});

function watching(status) {
  state.agents = [{ address: "t1", status }, { address: "t2", status }];
  const c = Object.create(Chat.prototype);
  const tasks = { state: () => ({ turn: "ended", tasks: [{ id: "k1", background: true, status: "running" }] }) };
  Object.assign(c, { addr: "t1", side: false, phase: "ready", conv: { tasks }, sentAt: new Map(), answerTick() {} });
  return c;
}

test("busy: a turn over with only background subagents running is background; right after a send, and for any agent not shown, Herdr's word", () => {
  const c = watching("working");
  assert.equal(c.busy(), "background");
  assert.equal(c.busy("t2"), "working");
  c.sentAt.set("t1", Date.now());
  assert.equal(c.busy(), "working");
  c.sentAt.set("t1", Date.now() - 60000);
  assert.equal(c.busy(), "background");
  c.phase = "finding";
  assert.equal(c.busy(), "working");
});

test("watchStatus: once the agent stops working its log is read at once, before anything else, so its last words are in when Herdr says it is done", () => {
  const c = watching("working");
  let woken = 0, notified = 0;
  c.wakeUp = () => { woken++; };
  const cx = { notify() { notified++; } };
  c.watchStatus(cx);
  assert.ok(Date.now() - c.workingSince < 1000);
  assert.equal(c.pullFirst, undefined);
  state.agents = [{ address: "t1", status: "idle" }];
  c.watchStatus(cx);
  assert.equal(c.pullFirst, true);
  assert.equal(woken, 1);
  c.watchStatus(cx);
  assert.deepEqual([woken, notified], [1, 2]);
});

test("watchStatus: a hidden chat is woken when its agent starts to work, so its long nap ends and the short ones begin", () => {
  const c = watching("idle");
  let woken = 0;
  c.wakeUp = () => { woken++; };
  c.shown = false;
  c.watchStatus({ notify() {} });
  state.agents = [{ address: "t1", status: "working" }];
  c.watchStatus({ notify() {} });
  assert.equal(woken, 1);
});
