import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { inFlight, BEAT_BUSY_MS, BEAT_QUIET_MS, BEAT_AFTER_REDRAW_MS, TYPING_BUSY_MS } = await import("../chat/beat.js");

const NOW = 1_800_000_000_000;
const realNow = Date.now;
let clock = NOW;
beforeEach(() => { clock = NOW; Date.now = () => clock; Object.assign(state, { shared: {}, sets: [] }); });
afterEach(() => { Date.now = realNow; });

function timers() {
  const set = [];
  const cx = { notify() { cx.notified++; }, notified: 0, timer: { after: (ms, fn) => { const t = { ms, fn, cancelled: false, cancel() { t.cancelled = true; } }; set.push(t); return t; } } };
  return { cx, set, live: () => set.filter((t) => !t.cancelled) };
}

function beating(over = {}) {
  const c = Object.create(Chat.prototype);
  const steps = [];
  Object.assign(c, { shown: false, queues: new Map(), drafts: { unwrittenSince: new Map() }, ...over });
  for (const name of ["sendTick", "watchStatus", "watchShown", "watchBranch", "placeTick", "watchPrefs", "watchMeasured", "watchZoom", "watchBlank"]) c[name] = () => steps.push(name);
  c.measurePending = () => false;
  const t = timers();
  c.startBeat(t.cx);
  return { c, steps, ...t };
}

const fire = (t, cx) => { clock += t.ms; t.cancelled = true; t.fn(cx); };

test("a quiet chat, shown or not, runs its work once in five seconds: nothing in it waits for a tick", () => {
  const { c, live, cx } = beating();
  assert.deepEqual(live().map((t) => t.ms), [BEAT_BUSY_MS], "the first beat comes soon after the start");
  fire(live()[0], cx);
  assert.deepEqual(live().map((t) => t.ms), [BEAT_QUIET_MS]);
  c.shown = true;
  fire(live()[0], cx);
  assert.deepEqual(live().map((t) => t.ms), [BEAT_QUIET_MS]);
});

test("a beat runs every watcher of the old 250 ms and 300 ms ticks, the send queue first", () => {
  const { steps, live, cx } = beating();
  fire(live()[0], cx);
  assert.deepEqual(steps, ["sendTick", "watchStatus", "watchShown", "watchBranch", "placeTick", "watchPrefs", "watchMeasured", "watchZoom", "watchBlank"]);
});

test("while something is under way the beat keeps the old 250 ms pace: a queued message, a fresh keystroke, an unwritten draft, a note, an act, a shown agent at work or asking", () => {
  const cases = {
    queued: { queues: new Map([["a", [{ id: "m1" }]]]) },
    typed: { typedAt: NOW },
    draft: { drafts: { unwrittenSince: new Map([["k", NOW]]) } },
    note: { note: { text: "x", until: NOW + 6000 } },
    acting: { acting: new Map([["k", {}]]) },
    working: { shown: true, lastStatus: "working" },
    asking: { shown: true, lastStatus: "blocked" },
  };
  for (const [name, over] of Object.entries(cases)) {
    const { c } = beating(over);
    assert.equal(inFlight(c, NOW), true, name);
  }
  assert.equal(inFlight(beating({ shown: false, lastStatus: "working" }).c, NOW), false, "a hidden agent at work: its chat reads the log when shown");
  assert.equal(inFlight(beating({ queues: new Map([["a", []]]) }).c, NOW), false, "an empty queue is nothing to send");
  assert.equal(inFlight(beating({ typedAt: NOW }).c, NOW + TYPING_BUSY_MS), false, "two seconds after the last key the draft is the drafts' business");
});

test("a redraw brings the beat forward: at once for a chat that thought it was hidden, a second after the last beat for a quiet shown one, 250 ms with something under way", () => {
  const hidden = beating({ shown: false });
  fire(hidden.live()[0], hidden.cx);
  hidden.c.beatOnRedraw();
  assert.deepEqual(hidden.live().map((t) => t.ms), [0], "coming into sight is seen on its first draw");
  fire(hidden.live()[0], hidden.cx);
  hidden.c.beatOnRedraw();
  assert.deepEqual(hidden.live().map((t) => t.ms), [BEAT_AFTER_REDRAW_MS], "drawn again while it still thinks it is hidden (a layout it cannot read): no beat on every frame");

  const quiet = beating({ shown: true });
  fire(quiet.live()[0], quiet.cx);
  clock += 400;
  quiet.c.beatOnRedraw();
  assert.deepEqual(quiet.live().map((t) => t.ms), [BEAT_AFTER_REDRAW_MS - 400], "the quiet beat is replaced, not doubled");
  quiet.c.beatOnRedraw();
  assert.equal(quiet.live().length, 1, "more redraws before it change nothing");

  const busy = beating({ shown: true });
  fire(busy.live()[0], busy.cx);
  busy.c.queues.set("a", [{ id: "m1" }]);
  busy.c.beatOnRedraw();
  assert.deepEqual(busy.live().map((t) => t.ms), [BEAT_BUSY_MS]);
});

test("a model restart asked from the models menu is taken on the redraw its post brings, not on the next quiet beat", () => {
  const { c, live, cx } = beating({ shown: true, restartSeen: 5, addr: "a" });
  fire(live()[0], cx);
  state.shared["patchbay.chat.restartreq"] = { addr: "b", at: NOW, pick: { model: "m" } };
  c.beatOnRedraw();
  assert.deepEqual(live().map((t) => t.ms), [BEAT_AFTER_REDRAW_MS], "a restart of another session's agent is not this chat's: no beat on every frame");
  state.shared["patchbay.chat.restartreq"] = { addr: "a", at: NOW, pick: { model: "m" } };
  c.beatOnRedraw();
  assert.deepEqual(live().map((t) => t.ms), [0]);
});

test("the status row's clock is redrawn once a second only while the chat shows and the agent works, at any beat pace", () => {
  const { c, live, cx } = beating({ shown: true, lastStatus: "working" });
  for (let i = 0; i < 8; i++) fire(live()[0], cx);
  assert.equal(cx.notified, 2, "eight beats of 250 ms are two seconds");
  Object.assign(c, { shown: false });
  for (let i = 0; i < 2; i++) fire(live()[0], cx);
  assert.equal(cx.notified, 2);
});

test("the shared preferences are read after a redraw only: whoever writes them redraws every mod, so a quiet beat has nothing to find", () => {
  const read = (drawnSinceLook) => {
    const steps = [], c = Object.create(Chat.prototype);
    for (const name of ["sendTick", "watchStatus", "watchShown", "watchBranch", "placeTick", "watchMeasured", "watchFar", "watchZoom", "watchBlank"]) c[name] = () => {};
    Object.assign(c, { drawnSinceLook, watchPrefs: () => steps.push("prefs") });
    c.beat({ notify() {} });
    return steps.length;
  };
  assert.deepEqual([read(true), read(false)], [1, 0]);
});
