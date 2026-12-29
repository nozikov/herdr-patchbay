import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { AGENT_WAIT_MS } = await import("../chat/target.js");
const { screenOf } = await import("../ui/frame.js");
const ON_CHAT = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] }] };

beforeEach(() => Object.assign(state, { shared: {}, sets: [], layout: ON_CHAT, focused: { tab: "tB" }, props: null }));

function chat(over = {}) {
  const c = Object.create(Chat.prototype), done = [], timers = [];
  Object.assign(c, { addr: "tA1", side: false, shown: true, target: () => "tB1", takeKeys: () => done.push("keys"), box: { focus: () => done.push("focus") },
    follow_to(addr) { done.push(`follow ${addr}`); this.addr = addr; }, ...over });
  return { c, done, timers, cx: { notify() {}, timer: { after: (ms, fn) => timers.push([ms, fn]) } } };
}

test("the frame that finds another session in front draws that one: the last session's messages are never drawn over it", () => {
  const { c, done, cx } = chat();
  c.retarget(cx);
  assert.deepEqual(done, ["follow tB1", "focus"]);
});

test("a session changed under a shown chat gives the keyboard to its box, so what is typed next goes to it", () => {
  const { c, done, timers, cx } = chat();
  c.retarget(cx);
  timers.forEach(([, fn]) => fn(cx));
  assert.deepEqual(done, ["follow tB1", "focus", "keys"]);
});

test("no keyboard is taken by a hidden chat, by the side chat, or for a tab with no agent, whose box is not drawn", () => {
  for (const over of [{ shown: false }, { side: true, retargetNow() {} }, { target: () => null, addr: null, noAgentTab: "tB", noAgentAt: 0 }]) {
    const { c, done, timers, cx } = chat(over);
    if (over.shown === false) state.layout = { id: "root", children: [{ id: "work-view", active: "main", children: [{ id: "main" }, { id: "chat" }] }] };
    c.retarget(cx);
    timers.forEach(([, fn]) => fn(cx));
    assert.ok(!done.includes("keys") && !done.includes("focus"), JSON.stringify(over));
    state.layout = ON_CHAT;
  }
});

test("the same session in front changes nothing", () => {
  const { c, done, timers, cx } = chat({ addr: "tB1" });
  c.retarget(cx);
  assert.deepEqual([done, timers], [[], []]);
});

test("a tab whose agent is still starting is a quiet empty chat; only after a while does it say there is no agent", () => {
  const { c, timers, cx } = chat({ addr: null, target: () => null });
  c.retarget(cx);
  assert.equal(screenOf(c), "blank");
  assert.equal(timers.at(-1)[0], AGENT_WAIT_MS);
  c.noAgentAt = Date.now() - AGENT_WAIT_MS;
  c.retarget(cx);
  assert.equal(screenOf(c), "none", "the wait is counted once per tab");
});

test("an agent whose program is not named yet is still being opened; only later is it one the chat cannot read", async () => {
  state.hc = async () => ({ stdout: JSON.stringify({ state: "live", foreground: { pid: 7 } }), stderr: "" });
  const c = Object.assign(Object.create(Chat.prototype), { addr: "tB1", phase: "finding", machine: null, followedAt: Date.now() });
  const cx = { notify() {} };
  await c.locate(cx);
  assert.equal(c.phase, "finding");
  c.followedAt = Date.now() - AGENT_WAIT_MS;
  await c.locate(cx);
  assert.equal(c.phase, "unsupported");
});

test("the box has the keyboard in the very frame the chat appears: a box focused after it drew drops the letters typed until it draws again", () => {
  const { c, done, cx } = chat({ addr: "tB1", shown: false });
  c.retarget(cx);
  assert.deepEqual(done, ["focus"]);
});

test("back in the same chat after a moment on a terminal, before the hidden chat's slow beat noticed it was gone: the box has the keyboard again, once a return, from the same terminal too", () => {
  const { c, done, cx } = chat({ addr: "tB1", awayAt: "7:0" });
  const seen = (active, away) => { state.shared["patchbay.view.debug"] = { tab: active === "chat" ? "tB" : "tT", active, away }; };
  seen("chat", "7:0");
  c.retarget(cx);
  assert.deepEqual(done, [], "never away: the keyboard stays where the owner put it");
  seen("main", "7:1");
  c.retarget(cx);
  c.retarget(cx);
  assert.deepEqual(done, ["focus"]);
  seen("main", "7:2");
  c.retarget(cx);
  assert.deepEqual(done, ["focus", "focus"], "a quiet chat did not draw in between, and the same tab again is another return");
});

test("a tab whose agent is not up yet has its box from the first frame, with the keyboard in it", () => {
  const { c, done, cx } = chat({ addr: null, target: () => null });
  c.retarget(cx);
  c.retarget(cx);
  assert.deepEqual(done, ["focus"]);
});

test("a return seen while the chat is not in front yet is kept for the frame it is", () => {
  const { c, done, cx } = chat({ addr: "tB1", awayAt: "7:0", shown: false });
  const front = state.layout;
  state.shared["patchbay.view.debug"] = { tab: "tT", active: "main", away: "7:1" };
  state.layout = null;
  c.retarget(cx);
  assert.deepEqual(done, []);
  state.layout = front;
  c.retarget(cx);
  assert.deepEqual(done, ["focus"]);
});

test("a chat drawn behind the terminal is known to be hidden: the beat does not ask the layout again, and asks once it is drawn in front", () => {
  const { c, cx } = chat({ addr: "tB1", awayAt: "7:0", shown: false });
  let asked = 0;
  c.isShown = () => { asked++; return false; };
  const front = state.layout;
  state.shared["patchbay.view.debug"] = { tab: "tT", active: "main", away: "7:1" };
  state.layout = null;
  c.retarget(cx);
  c.drawnSinceLook = true;
  c.watchShown(cx);
  assert.equal(asked, 0);
  state.layout = front;
  c.retarget(cx);
  c.drawnSinceLook = true;
  c.watchShown(cx);
  assert.equal(asked, 1);
});
