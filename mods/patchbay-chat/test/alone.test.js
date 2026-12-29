import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { standsAlone } = await import("../alone.js");

const block = (id, mod) => ({ id, type: "block", content: { mod } });
const BESIDE_THE_TERMINAL = { id: "root", children: [{ id: "main" }, block("side-chat", "patchbay-chat")] };
const IN_PATCHBAY = { id: "root", children: [block("sidebar", "patchbay"), { id: "work-view", children: [{ id: "main" }, block("chat", "patchbay-chat")] }] };

beforeEach(() => {
  Object.assign(state, { agents: [], terminals: [], shared: {}, focused: null, layout: null, sets: [], runs: [], hc: null, props: null });
});

const chat = () => Object.assign(Object.create(Chat.prototype), { tk: uiOf(null), side: false, addr: "t7", phase: "ready",
  kind: "claude", conv: null, tail: { path: null }, choices: null });
const headerIds = () => {
  state.trace = [];
  chat().header(uiOf(null));
  const seen = state.trace;
  state.trace = null;
  return seen;
};

test("a chat put into a layout without Patchbay knows it stands alone", () => {
  assert.equal(standsAlone(BESIDE_THE_TERMINAL), true);
  assert.equal(standsAlone(IN_PATCHBAY), false);
  assert.equal(standsAlone({ id: "root", children: [{ id: "chat" }] }), false);
  assert.equal(standsAlone(null), false);
});

test("alone, the chat has no Terminal and Chat switch, as nothing would answer it", () => {
  state.layout = BESIDE_THE_TERMINAL;
  assert.ok(!headerIds().includes("#pb-chat-view"));
  state.layout = IN_PATCHBAY;
  assert.ok(headerIds().includes("#pb-chat-view"));
});

test("alone, Open terminal gives the keyboard to the agent's pane", () => {
  state.layout = BESIDE_THE_TERMINAL;
  chat().openTerminal();
  assert.deepEqual(state.runs, [["pane.focus", { terminal: "t7" }]]);
  assert.deepEqual(state.sets, []);
});
