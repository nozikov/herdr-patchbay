import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { STALE_WORDS_MS, WRITE_HELD_MS } = await import("../queue-store.js");
const { GONE } = await import("../queue.js");
const SESSION = "0a1b2c3d-5555-4222-8333-444455556666";
const OTHER = "1a1b2c3d-5555-4222-8333-444455556666";

let app, dir, sent, word, onSend, runs = 0;
beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), "pb-queue-")); dir = join(app, "data/patchbay/chat-queue");
  sent = []; word = "working"; onSend = async () => ({ code: 0, stdout: "" });
  state.appHome = app; state.shared = {};
  state.agents = [{ address: "t1", get status() { return word; } }];
  state.terminals = [{ address: "t1", created_ms: 100 }];
  state.writeTextFile = async (path, text, was) => {
    if ((existsSync(path) ? readFileSync(path, "utf8") : null) !== was) throw new Error("stale");
    writeFileSync(path, text);
  };
  state.exec = async (cmd, args) => { if (cmd === "chmod") chmodSync(args[1], parseInt(args[0], 8)); return { code: 0, stdout: "" }; };
  state.hc = async (args) => {
    if (args[0] === "send") { sent.push(args.at(-1)); return onSend(); }
    return { code: 0, stdout: args[0] === "get" ? JSON.stringify({ state: "live", foreground: { argv: ["codex"] } }) : "" };
  };
});
afterEach(() => { rmSync(app, { recursive: true, force: true }); Object.assign(state, { hc: null, exec: null, agents: [], terminals: [], shared: undefined, writeTextFile: null, appHome: undefined }); });

const settled = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };
async function herdrStarts(over = {}) {
  const { queueKeepMethods } = await import(`../chat/queue-keep.js?run=${++runs}`);
  const c = Object.create(Chat.prototype);
  const cx = { spawn: (fn) => { fn(cx); }, notify() {}, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 1))) };
  Object.assign(c, queueKeepMethods, { tk: uiOf(null), addr: "t1", machine: null, kind: "unread", phase: "ready", queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null,
    conv: { items: [], rev: 1 }, tail: { path: `/logs/${SESSION}.jsonl` }, prunedAt: Date.now(), restartSeen: Infinity, reqAt: Infinity, actTick() {}, draftTick() {} }, over);
  const tick = async () => { c.sendTick(cx); await settled(); };
  await tick(); await tick();
  return { c, cx, tick, rows: () => c.queueOf("t1"), say: async (text) => { c.send({ text, files: [] }, cx); await settled(); } };
}
const files = () => (existsSync(dir) ? readdirSync(dir) : []);

test("a message in the queue outlives a restart and goes once, by itself, when the agent is free", async () => {
  const before = await herdrStarts();
  await before.say("push it");
  assert.equal(files().length, 1);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  const after = await herdrStarts();
  assert.deepEqual(after.rows().map((m) => [m.text, m.stopped, m.failed]), [["push it", undefined, undefined]]);
  word = "idle";
  await after.tick(); await after.tick();
  assert.deepEqual([sent, files()], [["push it"], []]);
  const third = await herdrStarts();
  assert.deepEqual([third.rows(), sent], [[], ["push it"]]);
});

test("a message on its way when Herdr went may have arrived: it is shown with its buttons and never goes by itself", async () => {
  onSend = () => new Promise(() => {});
  word = "idle";
  const before = await herdrStarts();
  await before.say("push it");
  assert.deepEqual(sent, ["push it"]);
  const after = await herdrStarts();
  assert.deepEqual(after.rows().map((m) => [m.text, m.doubt, m.failed]), [["push it", true, after.c.tk.text.maybeSent]]);
  await after.tick(); await after.tick();
  assert.deepEqual(sent, ["push it"]);
});

test("the mark that it is on its way is on the disk before the words are typed", async () => {
  let onDisk;
  onSend = async () => { onDisk = files().map((n) => JSON.parse(readFileSync(join(dir, n), "utf8")).going); return { code: 0, stdout: "" }; };
  word = "idle";
  await (await herdrStarts()).say("push it");
  assert.deepEqual(onDisk, [true]);
});

test("one in doubt that the log shows after the restart goes away by itself", async () => {
  onSend = () => new Promise(() => {});
  word = "idle";
  await (await herdrStarts()).say("push it");
  const after = await herdrStarts({ conv: { rev: 2, items: [{ kind: "user", text: "push it", at: Date.now() }] } });
  await after.tick();
  assert.deepEqual([after.rows(), files()], [[], []]);
});

test("words older than an hour wait for the person, and so do those whose terminal is another one now", async () => {
  await (await herdrStarts()).say("push it");
  const [name] = files(), path = join(dir, name), record = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...record, at: Date.now() - STALE_WORDS_MS - 1 }));
  assert.deepEqual((await herdrStarts()).rows().map((m) => [m.stopped, m.fromBox]), [[true, true]]);
  writeFileSync(path, JSON.stringify(record));
  state.terminals = [{ address: "t1", created_ms: 200 }];
  assert.deepEqual((await herdrStarts()).rows().map((m) => [m.stopped, m.fromBox]), [[true, true]], "the same conversation, woken in a new terminal");
});

test("a new terminal under the old address with another conversation gets nothing; the words stay for their own", async () => {
  await (await herdrStarts()).say("push it");
  state.terminals = [{ address: "t1", created_ms: 200 }];
  const stranger = await herdrStarts({ tail: { path: `/logs/${OTHER}.jsonl` } });
  assert.deepEqual([stranger.rows(), files().length], [[], 1]);
});

test("a message taken off is not brought back, an undone removal is kept again", async () => {
  const s = await herdrStarts();
  await s.say("push it");
  s.c.setAside(s.rows()[0]);
  await s.tick();
  assert.deepEqual(files(), []);
  s.c.bringBackRow(s.rows()[0]);
  await s.tick();
  assert.equal(files().length, 1);
});

test("an agent gone for good does not take the words with it", async () => {
  const s = await herdrStarts();
  await s.say("push it");
  state.agents = [];
  s.c.goneAt.set("t1", Date.now() - GONE - 1);
  await s.tick();
  assert.deepEqual([s.c.queues.has("t1"), files().length], [false, 1]);
  state.agents = [{ address: "t1", status: "working" }];
  await s.tick();
  assert.equal(s.rows()[0].text, "push it");
});

test("of two copies of the chat only one takes a kept message", async () => {
  await (await herdrStarts()).say("push it");
  const a = await herdrStarts();
  const { tick, c } = await herdrStarts({ ...Object.fromEntries(["loadKept", "keepRow", "keepSurely", "takeKept", "keepTick", "keepAll", "letRowsGo", "letAllRowsGo"].map((k) => [k, a.c[k]])) });
  await tick();
  assert.deepEqual([a.rows().length, c.queueOf("t1").length], [1, 0]);
  a.c.letAllRowsGo();
  await tick();
  assert.equal(c.queueOf("t1").length, 1, "a copy that closed leaves its words to the other");
});

test("a broken file in the folder harms nothing", async () => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "m1-aaaa.json"), "{");
  writeFileSync(join(dir, "note.txt"), "x");
  assert.deepEqual((await herdrStarts()).rows(), []);
});

test("a chat closed in the middle of a write, whose write Herdr never answers, does not hold the words in the next one", async (t) => {
  const s = await herdrStarts();
  await s.say("push it");
  const write = state.writeTextFile;
  state.writeTextFile = () => new Promise(() => {});
  s.rows()[0].text = "push it now";
  await s.tick();
  state.writeTextFile = write;
  s.c.letAllRowsGo();
  word = "idle";
  const next = await herdrStarts({ ...Object.fromEntries(Object.keys(s.c).filter((k) => /^(loadKept|keep|takeKept|let)/.test(k) && typeof s.c[k] === "function").map((k) => [k, s.c[k]])) });
  next.cx.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  await next.tick();
  assert.deepEqual(sent, []);
  Date.now = () => realNow() + WRITE_HELD_MS;
  await new Promise((r) => setTimeout(r, 200));
  await next.tick(); await next.tick();
  assert.deepEqual([sent, files()], [["push it now"], []]);
});
