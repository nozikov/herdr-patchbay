import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { SETTLE, HOLD_MAX } = await import("../queue.js");

const RULE = "─".repeat(60), NOW = Date.UTC(2027, 0, 1, 9), DRAFT = "my unfinished words";
const screen = (words) => `${RULE}\n❯ ${words}\n${RULE}\n  ? for shortcuts`;
const turns = async (count) => { for (let i = 0; i < count; i++) await new Promise((resolve) => setImmediate(resolve)); };
let box, suggests, hasStyles, calls, status, c, cx, notified;

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW });
  [box, suggests, hasStyles, calls, status, notified] = [DRAFT, false, true, [], "idle", 0];
  state.sets = [];
  state.agents = [{ address: "t1", get status() { return status; } }];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
    if (args[0] === "read") return { code: 0, stdout: screen(box) };
    if (args[0] === "exec") return hasStyles ? { code: 0, stdout: screen(`\u001b[${suggests ? 2 : 39}m${box}\u001b[0m`) } : { code: 1, stdout: "" };
    return { code: 0, stdout: "" };
  };
  cx = { spawn: (fn) => { fn(cx); }, notify() { notified++; }, sleep: () => turns(5) };
  c = Object.assign(Object.create(Chat.prototype), { tk: uiOf(null), addr: "t1", machine: null, kind: "claude", phase: "ready", queues: new Map(), sentAt: new Map(),
    goneAt: new Map(), note: null, tail: { path: "/logs/0a1b2c3d-5555-4222-8333-444455556666.jsonl" }, prunedAt: Infinity, restartSeen: Infinity, actTick() {}, draftTick() {} });
});
afterEach(() => { mock.timers.reset(); Object.assign(state, { hc: null, agents: [] }); });

const typed = () => calls.filter(([verb]) => verb === "send").map((args) => args.at(-1));
const row = () => c.queueOf("t1")[0];
async function pass(ms = SETTLE) { mock.timers.tick(ms); c.sendTick(cx); await turns(40); }
async function write(text) { c.send({ text, files: [] }, cx); await turns(40); }

test("a message waits while the owner's own text stands in the terminal, however long, and goes once it is gone", async () => {
  await write("next");
  for (let gone = 0; gone < HOLD_MAX * 3; gone += SETTLE) await pass();
  assert.deepEqual([typed(), row().failed, row().sending, Boolean(row().drafted)], [[], undefined, undefined, true]);
  box = "";
  await pass();
  await pass();
  assert.deepEqual([typed(), c.queueOf("t1")], [["next"], []]);
});

test("while the text stands the row does not flicker, and its colours are not read again", async () => {
  await write("next");
  const styled = () => calls.filter(([verb]) => verb === "exec").length;
  const before = [notified, styled()];
  for (let n = 0; n < 10; n++) await pass();
  assert.deepEqual([notified, styled()], before);
  box = `${DRAFT} and more`;
  await pass();
  assert.deepEqual([typed(), notified, row().drafted], [[], before[0], box]);
});

test("the agent's own suggestion keeps nothing waiting", async () => {
  suggests = true;
  await write("next");
  assert.deepEqual(typed(), ["next"]);
});

test("where the colours cannot be read the message goes as it always did", async () => {
  hasStyles = false;
  await write("next");
  assert.deepEqual(typed(), ["next"]);
});

test("send now into a working agent does not mix with the owner's text either", async () => {
  status = "working";
  await write("next");
  c.sendNow(row(), cx);
  await turns(40);
  assert.deepEqual([typed(), row().drafted], [[], DRAFT]);
});

test("a waiting message can still be taken away, and the owner's words are not written to disk with it", async () => {
  const { recordOf } = await import("../queue-store.js");
  await write("next");
  assert.equal(JSON.stringify(recordOf(row(), {})).includes(DRAFT), false);
  c.setAside(row());
  box = "";
  await pass();
  await pass();
  assert.deepEqual(typed(), []);
});

test("an agent that tells Herdr no state is looked at too before a message is typed", async () => {
  state.agents = [];
  state.terminals = [{ address: "t1", state: "live", foreground: { pid: 7, argv: ["claude"] }, created_ms: 1, status: null }];
  state.sessionRows = [{ address: "t1", state: "idle" }];
  c.silentSeen = new Map([["t1", { pid: 7, at: NOW - 1e6 }]]);
  assert.equal(c.isSilent("t1"), true);
  await write("next");
  assert.deepEqual([typed(), row().drafted], [[], DRAFT]);
  box = "";
  await pass();
  await pass();
  assert.deepEqual(typed(), ["next"]);
  Object.assign(state, { terminals: [], sessionRows: [] });
});
