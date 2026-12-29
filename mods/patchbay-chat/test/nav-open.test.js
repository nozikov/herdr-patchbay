import "./stubs/hooks.mjs";
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { KEPT_CHARS_MAX } = await import("../chat/kept.js");
const { SESSIONS } = await import("../chat/shared.js");

const STOP = new Error("stop"), MESSAGES = 600;
const ID = { t1: "11111111-1111-4111-8111-111111111111", t2: "22222222-2222-4222-8222-222222222222" };
let home, ran;

const record = (o) => JSON.stringify({ parentUuid: null, isSidechain: false, ...o });
const asked = (text) => record({ type: "user", message: { role: "user", content: text }, uuid: "u", timestamp: "2026-12-22T09:00:00.000Z" });
const answered = (text) => record({ message: { id: text, type: "message", role: "assistant", model: "m", content: [{ type: "text", text }], stop_reason: "end_turn", usage: {} }, type: "assistant", uuid: "a", timestamp: "2026-12-22T09:01:00.000Z" });
const talk = (name) => Array.from({ length: MESSAGES }, (_, i) => `${asked(`${name} question ${i} ${"x".repeat(1500)}`)}\n${answered(`${name} answer ${i}`)}\n`).join("");

before(() => {
  home = mkdtempSync(join(tmpdir(), "chat-nav-open-"));
  mkdirSync(join(home, ".claude/projects/-p"), { recursive: true });
  for (const [addr, id] of Object.entries(ID)) writeFileSync(join(home, `.claude/projects/-p/${id}.jsonl`), talk(addr));
});
after(() => rmSync(home, { recursive: true, force: true }));

beforeEach(() => {
  ran = [];
  Object.assign(state, { focused: null, sets: [], watchFolder: null, agents: [{ address: "t1", status: "idle" }, { address: "t2", status: "idle" }],
    shared: { [SESSIONS]: { boot: 1, rows: Object.entries(ID).map(([address, id]) => ({ address, id, agent: "claude", bare: false })) } },
    exec: async (cmd, args) => {
      const name = args[3] === "words" ? "words" : args[2];
      ran.push(name);
      return ["log", "log-of", "words"].includes(name) ? spawnSync("sh", args, { encoding: "utf8", maxBuffer: 64 << 20, env: { ...process.env, HOME: home } }) : { stdout: "" };
    } });
});

function chatAt(addr) {
  const c = Object.create(Chat.prototype);
  c.initState();
  c.initList();
  const box = { value: () => "", set_value() {}, set_rows() {}, focus() {} };
  Object.assign(c, { side: false, shown: true, box, files: [], queues: new Map(), subAct: new Map(), tk: { text: {} }, drafts: { set() {}, flush() {}, clear() {}, load: async () => ({ text: "", files: [] }) },
    sizeBox() {}, stopNoteBack() {}, publishDebug() {}, readHint: async () => {}, readActivity: async () => {}, diagramsFor: async () => {}, thumbsSoon() {}, locate: async () => {} });
  c.addr = addr;
  c.tasks = [];
  c.cx = { notify() {}, spawn: (fn) => { const p = fn(c.cx); c.tasks.push(p); return p; }, sleep: async () => {} };
  return c;
}

async function opened(c) {
  c.nap = () => Promise.reject(STOP);
  await assert.rejects(c.follow(c.cx), STOP);
  await Promise.all(c.tasks);
}

const reads = (name) => ran.filter((n) => n === name).length;

test("opened from its end: the messages show before the whole log is read for the dots, and then the dots and the search cover all of it", async () => {
  const c = chatAt("t1");
  let seen = null;
  c.locate = async () => { seen ??= [c.phase, reads("words")]; };
  await opened(c);
  assert.deepEqual(seen, ["ready", 0]);
  assert.ok(c.tail.start > 0, "only the end is loaded");
  assert.equal(c.marks().list.length, MESSAGES);
  c.find = { open: true, query: "answer 3 ".trim() };
  assert.equal(c.findHits().length, 111);
});

test("a dot far above the loaded end: its message is read in and shown, nothing between is lost", async () => {
  const c = chatAt("t1");
  await opened(c);
  const [first] = c.marks().list;
  await c.goTo(first.id, c.cx);
  assert.equal(c.anchor.id, first.id);
  assert.deepEqual([c.pinned, c.tail.short, c.marks().list.length], [false, false, MESSAGES]);
  assert.equal(c.conv.items.filter((x) => x.kind === "user").length, MESSAGES);
});

test("a dot pressed while the end's own page is still coming in waits for it, then goes there", async () => {
  const c = chatAt("t1");
  await opened(c);
  const [first] = c.marks().list, texts = c.texts;
  const again = chatAt("t1");
  let going = null;
  again.locate = async () => { again.texts = texts; going ??= again.goTo(first.id, again.cx); };
  await opened(again);
  await going;
  assert.ok(again.conv.items.some((x) => x.id === first.id));
  assert.equal(again.pinned, false);
});

test("back to a session kept in memory: its dots are there at once and its log is not read whole again; another session's place on screen is forgotten", async () => {
  const c = chatAt("t1");
  await opened(c);
  c.workOpen.add("w:a1");
  c.listWas = { rows: [{ id: "u0" }], sizes: [10] };
  c.follow_to("t2");
  assert.deepEqual([c.marks().list.length, c.workOpen.size, c.listWas], [0, 0, null]);
  await opened(c);
  const readBefore = reads("words");
  c.follow_to("t1");
  assert.deepEqual([c.phase, c.marks().list.length, c.workOpen.has("w:a1")], ["ready", MESSAGES, true]);
  await opened(c);
  assert.equal(reads("words"), readBefore);
});

test("texts too large for what may be kept are left out, the conversation itself stays kept", async () => {
  const c = chatAt("t1");
  await opened(c);
  c.texts = { items: [{ kind: "user", id: "u0", text: "x".repeat(KEPT_CHARS_MAX) }], end: 1e9 };
  c.keepSession();
  const entry = c.kept.take("t1");
  assert.equal(entry.view.texts, null);
  assert.ok(entry.chars < KEPT_CHARS_MAX);
});

test("a session changed while the one before was being read whole: the new one's reading starts as that one ends", async () => {
  const c = chatAt("t1");
  await opened(c);
  c.forgetTexts();
  const run = state.exec;
  let moved = false;
  state.exec = async (cmd, args) => {
    const r = await run(cmd, args);
    if (args[3] === "words" && !moved) { moved = true; c.tail.path = c.tail.path.replace(ID.t1, ID.t2); }
    return r;
  };
  c.textsSoon(c.cx);
  while (c.readingTexts) await new Promise((r) => { setTimeout(r, 5); });
  assert.ok(c.texts.items[0].text.startsWith("t2"));
});
