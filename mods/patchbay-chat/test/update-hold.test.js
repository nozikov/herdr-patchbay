import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { SLATES } = await import("../chat/shared.js");
const { isAway, slateSays, slateWord } = await import("../chat/slate-watch.js");

const ADDR = "t1";
let agents, sent;

beforeEach(() => {
  sent = [];
  state.shared = { [SLATES]: [{ id: "s1", address: ADDR, at: Date.now() - 1000, until: Date.now() + 60000, phase: "update", to: "2.1.358" }] };
  agents = [];
  Object.defineProperty(state, "agents", { configurable: true, get: () => agents, set(v) { agents = v; } });
  state.hc = async (args) => { if (args[0] === "send") sent.push(args.at(-1)); return { code: 0, stdout: "" }; };
});
afterEach(() => { state.hc = null; state.shared = undefined; Object.defineProperty(state, "agents", { configurable: true, writable: true, value: [] }); });

function chat() {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), addr: ADDR, machine: null, kind: "claude", phase: "ready", queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null, files: [],
    conv: { items: [], turns: [], rev: 1 }, tail: { path: "/logs/0a1b2c3d-5555-4222-8333-444455556666.jsonl" }, prunedAt: Date.now(), restartSeen: Infinity, reqAt: Infinity,
    width: 900, actTick() {}, draftTick() {}, toNewest() {}, keepAll() {}, unsentTick() {}, keepTick() {}, box: { value: () => "" } });
  return c;
}
const cx = { spawn: (fn) => fn(cx), notify() {}, sleep: async () => {} };

test("written while the agent moves to a new version: the words stand in the queue, the conversation stays on screen and the line says where it moves", () => {
  const c = chat();
  assert.equal(c.send({ text: "release it", files: [] }, cx), "queue");
  c.sendTick(cx);
  assert.deepEqual([sent, c.queueOf(ADDR).map((m) => m.text), isAway(ADDR), c.retargetNow(), c.addr], [[], ["release it"], true, false, ADDR]);
  assert.equal(slateWord(c), "slate.update");
});

test("the line about the new version shows with nothing queued too, once the program has left the terminal", () => {
  assert.equal(slateWord(chat()), "slate.update");
});

test("while the agent asks on the way back the words wait and the line sends the owner to the terminal", () => {
  state.shared[SLATES][0].asks = true;
  const c = chat();
  assert.equal(c.send({ text: "release it", files: [] }, cx), "queue");
  c.sendTick(cx);
  assert.deepEqual([sent, slateWord(c)], [[], "slate.asks"]);
});

test("the line about the move is the sidebar's, in the owner's language; the key of a missing one is never shown", () => {
  const c = chat();
  assert.equal(slateSays(ADDR, c.tk.text, "slate.update"), "");
  state.shared[SLATES][0].says = "Переходит на версию 2.1.358";
  assert.equal(slateSays(ADDR, c.tk.text, "slate.update"), "Переходит на версию 2.1.358");
});

test("the queue is not given up as gone while the agent is away", () => {
  const c = chat();
  c.send({ text: "release it", files: [] }, cx);
  c.goneAt.set(ADDR, Date.now() - 60000);
  c.sendTick(cx);
  assert.equal(c.queueOf(ADDR).length, 1);
});

test("the owner who opens another session meanwhile gets that one, and words meant for it do not go to the one that is away", () => {
  const c = chat(), followed = [];
  c.follow_to = (addr) => { followed.push(addr); };
  state.terminals = [{ address: ADDR, labels: { "herdr.tab": "a" } }, { address: "t2", labels: { "herdr.tab": "b" } }];
  c.target = () => "t2";
  state.focused = { tab: "a", terminal: ADDR };
  assert.equal(c.retargetNow(), false);
  state.focused = { tab: "b", terminal: "t2" };
  assert.deepEqual([c.retargetNow(), followed], [true, ["t2"]]);
});

test("once it is back the chat follows the terminal again", () => {
  state.shared[SLATES] = [];
  assert.equal(isAway(ADDR), false);
});
