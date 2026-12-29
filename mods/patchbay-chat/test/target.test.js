import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");

const STACK_ON_CHAT = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] },
  { id: "panel", hidden: false, children: [{ id: "panel-body", active: "side", children: [{ id: "files" }, { id: "side" }] }] }] };

beforeEach(() => Object.assign(state, { shared: {}, sets: [], layout: STACK_ON_CHAT, focused: { tab: "tA" }, props: null }));

function bare(over = {}) {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { addr: null, side: false, shown: false, pinned: false, stick: false, ...over });
  return c;
}

function shownOnce(c) {
  const keys = [], timers = [];
  Object.assign(c, { isShown: () => true, takeKeys: () => keys.push("now"), forgetHeights() {}, wakeUp() {}, placeShown() {}, placeLeave() {} });
  c.watchShown({ notify() {}, timer: { after: (ms, fn) => timers.push([ms, fn]) } });
  return { keys, timers };
}

test("readProps: a pane copy (props pane) is shown with its tab, never as the work-view stack's child; a pane named in props is its own", () => {
  const stack = bare();
  stack.readProps({});
  assert.equal(stack.inPane, false);
  assert.equal(stack.paneOf(), null);
  const pane = bare();
  pane.readProps({ pane: true });
  assert.equal(pane.inPane, true);
  assert.equal(pane.ownPane, null);
  assert.deepEqual(pane.paneOf(), { tab: "tA", panes: [], own: null });
  assert.equal(stack.isShown(), true, "the stack on chat shows the stack's copy");
  assert.equal(pane.isShown(), false, "but not a pane copy with no pane in the focused tab");
  const own = bare();
  own.readProps({ pane: "p7" });
  assert.equal(own.ownPane, "p7");
  assert.equal(own.paneOf().own, "p7");
  const side = bare();
  side.readProps({ side: true });
  assert.equal(side.side, true);
  assert.equal(side.inPane, false);
});

test("watchShown: shown by the stack, the main copy takes the keyboard into its box, as Herdr's focus stays on the hidden terminal", () => {
  const { keys, timers } = shownOnce(bare());
  assert.deepEqual(keys, ["now"]);
  assert.equal(timers[0][0], 60);
  timers[0][1]();
  assert.deepEqual(keys, ["now", "now"]);
});

test("watchShown: the side copy takes the keyboard only on side-focus, which mods/patchbay sends after ⌘.", () => {
  const { keys, timers } = shownOnce(bare({ side: true }));
  assert.deepEqual(keys, []);
  assert.deepEqual(timers, []);
});

test("watchShown: shown again, the agent's suggestion is looked for again", () => {
  const c = bare({ hintKey: "t1|idle" });
  shownOnce(c);
  assert.equal(c.hintKey, undefined);
});

function following() {
  const c = bare({ tail: { open() {}, reset() {} }, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map(),
    heights: new RowHeights(), measureGen: 0 });
  Object.assign(c, { placeLeave() {}, placeForget() {}, leaveDraft() {}, wakeUp() {} });
  return c;
}

test("follow_to: one automatic earlier page per agent shown, so another agent may load one again", () => {
  const c = following();
  c.autoSpent = true;
  c.follow_to("t2");
  assert.equal(c.autoSpent, false);
  assert.equal(c.addr, "t2");
  assert.equal(c.phase, "finding");
});

test("nap: a focus change (follow_to) cuts the follow loop's sleep short", async () => {
  const c = following();
  const asleep = c.nap({ sleep: () => new Promise(() => {}) }, 15000);
  c.follow_to("t3");
  assert.equal(await asleep, undefined);
});

function started() {
  const every = [], after = [];
  const c = new Chat();
  c.init({}, { timer: { every: (ms, fn) => every.push([ms, fn]), after: (ms, fn) => after.push([ms, fn]) }, spawn() {}, notify() {}, bind_keys() {} });
  return { c, every, after };
}

test("init: a copy that starts shown takes the keyboard at 300 ms and again at 700 ms, in case its box has not drawn by the first", () => {
  const { c, after: all } = started();
  const after = all.filter(([ms]) => ms === 300 || ms === 700);
  const keys = [];
  let atStart = true;
  Object.assign(c, { keysAtStart: () => atStart, takeKeys: () => keys.push("keys") });
  assert.deepEqual(after.map(([ms]) => ms), [300, 700]);
  after[0][1]();
  after[1][1]();
  assert.deepEqual(keys, ["keys", "keys"]);
  atStart = false;
  after[1][1]();
  assert.equal(keys.length, 2, "not shown at start: the keyboard stays where it is");
});

test("init sets no repeating timer: the chat's work runs in one beat, set again after each run", () => {
  const { every, after } = started();
  assert.deepEqual(every, []);
  assert.deepEqual(after.filter(([ms]) => ms !== 300 && ms !== 700).map(([ms]) => ms), [250]);
});
