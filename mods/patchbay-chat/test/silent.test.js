import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { SILENT_AFTER_MS } = await import("../silent.js");
const { GONE, SETTLE } = await import("../queue.js");
const { SESSIONS } = await import("../chat/shared.js");
const screen = (name) => readFileSync(new URL(`fixtures/screens/${name}.txt`, import.meta.url), "utf8");

const PROGRAMS = { claude: "claude", codex: "codex", opencode: "opencode", pi: "pi", antigravity: "agy" };
const FREE_SCREEN = { claude: screen("claude-empty"), codex: "› Ask Codex to do anything", opencode: "", pi: "", antigravity: `${"─".repeat(40)}\n>\n${"─".repeat(40)}\n` };
const DIALOG = { claude: "Do you want to proceed?\n ❯ 1. Yes", codex: "✨ Update available!\n› 1. Update now", antigravity: "Allow this command?" };
const STARTED = 1000;

function silent({ kind = "claude", row = { state: "idle" }, reported = false, front = PROGRAMS[kind], look = FREE_SCREEN[kind], waited = true, conv = null } = {}) {
  const calls = [];
  const term = { address: "t1", state: "live", status: null, reported, status_ms: STARTED, foreground: { pid: 7, argv: [front] } };
  state.agents = [];
  state.terminals = [term];
  state.sets = [];
  state.shared = { [SESSIONS]: { rows: row ? [{ address: "t1", ...row }] : [] } };
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify(term) };
    return { code: 0, stdout: args[0] === "read" ? look : "" };
  };
  const c = Object.create(Chat.prototype), tasks = [];
  let words = "hello";
  Object.assign(c, { tk: uiOf(null), addr: "t1", machine: null, kind, phase: "ready", conv, queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null, files: [],
    tail: { path: null }, prunedAt: Date.now(), restartSeen: Infinity, actTick() {}, draftTick() {}, suggestions: () => [], toNewest() {}, placeSeen() {}, sizeBox() {}, draftSigOf: () => "",
    box: { value: () => words, set_value: (v) => { words = v; } } });
  if (waited) c.silentSeen = new Map([["t1", { pid: 7, at: Date.now() - SILENT_AFTER_MS }]]);
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() {}, sleep: async () => {}, timer: { after() {} } };
  const settle = async () => { for (let n = -1; n !== tasks.length;) { n = tasks.length; await Promise.all(tasks); } };
  return { c, cx, term, settle, words: () => words, sends: () => calls.filter((a) => a[0] === "send") };
}

for (const kind of Object.keys(PROGRAMS)) {
  test(`${kind}: an agent Herdr has no state for takes a message at once when it is free, exactly once`, async () => {
    const s = silent({ kind });
    s.c.enter(s.cx);
    await s.settle();
    s.c.sentAt.set("t1", 0);
    s.c.sendTick(s.cx);
    await s.settle();
    assert.deepEqual(s.sends(), [["send", "t1", "--", "hello"]]);
    assert.equal(s.words(), "");
  });

  test(`${kind}: while Patchbay sees it working the message waits its turn, longer than a gone agent's would, then goes once`, async () => {
    const s = silent({ kind, row: { state: "working" } });
    s.c.enter(s.cx);
    s.c.sendTick(s.cx);
    s.c.goneAt.set("t1", Date.now() - GONE - 1);
    s.c.sendTick(s.cx);
    await s.settle();
    assert.deepEqual([s.sends(), s.c.queueOf("t1").map((m) => m.text)], [[], ["hello"]]);
    state.shared[SESSIONS].rows[0].state = "done";
    s.c.sendTick(s.cx);
    s.c.sendTick(s.cx);
    await s.settle();
    assert.deepEqual(s.sends(), [["send", "t1", "--", "hello"]]);
  });

  test(`${kind}: while it waits for an answer nothing is typed over it, the words stay and a line says why`, async () => {
    const s = silent({ kind, row: { state: "waiting", asking: true } });
    s.c.enter(s.cx);
    await s.settle();
    assert.deepEqual([s.sends(), s.c.queueOf("t1"), s.words()], [[], [], "hello"]);
    assert.equal(s.c.note.text, s.c.tk.text["enter.asks"]);
  });
}

for (const [kind, look] of Object.entries(DIALOG)) {
  test(`${kind}: a dialog only the screen shows holds the message instead of typing into it`, async () => {
    const s = silent({ kind, look });
    s.c.enter(s.cx);
    await s.settle();
    assert.deepEqual([s.sends(), s.c.queueOf("t1").length], [[], 1]);
  });
}

test("a question in plain words is not a dialog: the message goes", async () => {
  const s = silent({ row: { state: "waiting" } });
  s.c.enter(s.cx);
  await s.settle();
  assert.equal(s.sends().length, 1);
});

test("«send now» reads the screen of a silent agent first: its permission request looks like work in the log", async () => {
  const s = silent({ row: { state: "working" }, look: DIALOG.claude });
  s.c.enter(s.cx);
  s.c.sendNow(s.c.queueOf("t1")[0], s.cx);
  await s.settle();
  assert.deepEqual(s.sends(), []);
});

test("an agent whose terminal once had a state, from the agent before it, is as silent as one that never had any", async () => {
  const s = silent({ reported: true });
  assert.equal(s.c.status(), "idle");
});

test("a shell in front is no silent agent: no state, not live, nothing typed", async () => {
  const s = silent({ front: "/bin/zsh" });
  assert.deepEqual([s.c.status(), s.c.isLive("t1")], [null, false]);
  s.c.enter(s.cx);
  await s.settle();
  assert.deepEqual([s.sends(), s.words(), s.c.note.text], [[], "hello", s.c.tk.text["enter.noAgent"]]);
});

test("an agent that has just come up may yet report: it is live, not taken for free, and Enter waits for it", async () => {
  const s = silent({ waited: false });
  assert.deepEqual([s.c.status(), s.c.isLive("t1")], [null, true]);
  s.c.enter(s.cx);
  assert.equal(s.c.note.text, s.c.tk.text["enter.starting"]);
  s.c.earlyEnterTick(s.cx);
  await s.settle();
  assert.deepEqual(s.sends(), []);
  s.c.silentSeen.get("t1").at -= SILENT_AFTER_MS;
  s.c.enterAt = 0;
  s.c.earlyEnterTick(s.cx);
  await s.settle();
  assert.deepEqual([s.sends().length, s.c.note], [1, null]);
});

test("the conversation in front tells the turn sooner than the panel; a turn cut before this start is over", () => {
  const turn = (word, lastAt) => ({ tasks: { turn: word, lastAt, state: () => ({ turn: word, tasks: [] }) } });
  assert.equal(silent({ conv: turn("running", STARTED + 1) }).c.status(), "working");
  assert.equal(silent({ conv: turn("ended", STARTED + 1), row: { state: "working" } }).c.status(), "idle");
  assert.equal(silent({ conv: turn("running", STARTED - 1) }).c.status(), "idle");
});

test("Stop is offered for a silent agent only where the key Herdr then presses is known to stop it", () => {
  const working = (kind) => silent({ kind, row: { state: "working" } }).c;
  assert.deepEqual(Object.keys(PROGRAMS).filter((kind) => working(kind).canStop()), ["claude"]);
});

test("a message just sent is not followed by a second one before the log can tell it is working", () => {
  const s = silent();
  s.c.sentAt.set("t1", Date.now());
  s.c.queueOf("t1").push({ id: "m2", addr: "t1", kind: "claude", text: "second", files: [] });
  const went = [];
  s.c.deliver = (m) => went.push(m.id);
  s.c.sendTick(s.cx);
  assert.deepEqual(went, []);
  s.c.sentAt.set("t1", Date.now() - SETTLE);
  s.c.sendTick(s.cx);
  assert.deepEqual(went, ["m2"]);
});
