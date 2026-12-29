import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");
const { EARLY_ENTER_MS } = await import("../chat/early-enter.js");
const { inFlight } = await import("../chat/beat.js");

function opening(over = {}) {
  const c = Object.create(Chat.prototype), sent = [];
  let words = "do it\n";
  Object.assign(c, { tk: { text: {} }, addr: "t1", phase: "finding", files: [], shown: false, queues: new Map(), busy: () => (c.phase === "ready" ? "idle" : null),
    box: { value: () => words, set_value: (v) => { words = v; } }, ...over });
  c.sendBox({ notify() {}, timer: { after: (_ms, fn) => fn() } });
  c.sendBox = () => sent.push(words);
  return { c, sent, type: (v) => { words = v; } };
}

test("Enter pressed while the conversation is still being opened is kept, and the words go once it is", () => {
  const { c, sent } = opening();
  assert.ok(inFlight(c), "the beat looks often until then");
  c.earlyEnterTick();
  assert.deepEqual(sent, []);
  c.phase = "ready";
  c.earlyEnterTick();
  c.earlyEnterTick();
  assert.deepEqual(sent, ["do it"]);
});

test("words changed since, another session in front, no conversation found, or too long a wait: nothing is sent by itself and the words stay in the box", () => {
  const changes = [({ type }) => type("do it not"), ({ c }) => { c.addr = "t2"; }, ({ c }) => { c.phase = "none"; }, ({ c }) => { c.early.until -= EARLY_ENTER_MS; }];
  for (const change of changes) {
    const o = opening();
    o.c.phase = "ready";
    change(o);
    o.c.earlyEnterTick();
    assert.deepEqual([o.sent, o.c.early], [[], null]);
  }
});

test("an Enter refused for another reason, as a question that waits, is not repeated later", () => {
  const { c } = opening({ phase: "ready", busy: () => "blocked" });
  assert.equal(c.early, null);
});

test("words typed before the agent of a new tab is up stay in the box for it, Enter too; another tab's session never gets them", () => {
  for (const [tab, kept] of [["tNew", true], ["tOther", false]]) {
    const { c } = opening({ addr: null, noAgentTab: "tNew", noAgentAt: Date.now(), leaveSession() {}, leaveDraft() { this.box.set_value(""); },
      tail: { open() {}, reset() {} }, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map(), heights: new RowHeights(), measureGen: 0,
      stopNoteBack() {}, bringBack() {}, wakeUp() {} });
    state.focused = { tab };
    c.follow_to("t9");
    assert.equal(c.box.value(), kept ? "do it" : "");
    assert.equal(c.early.addr, kept ? "t9" : null);
  }
});
