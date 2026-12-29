import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { emptyList } = await import("../ui/list.js");
const { BINDINGS } = await import("../binding.js");
const { Conversation } = await import("../conversation.js");
const { adapterFor } = await import("../agents/index.js");
const screen = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");

beforeEach(() => {
  Object.assign(state, { agents: [], terminals: [], shared: {}, focused: null, layout: null, sets: [], runs: [], hc: null, exec: null, hits: [], inRenderer: false });
});

const STARTED = "Thu Nov 12 16:12:19 2026\n";
const STARTED_MS = Date.UTC(2026, 10, 12, 16, 12, 19);

function locateWith({ app, name, screenPrints = "", findPrints = "", python3Prints = () => "", bindings = null, boot = 10, argv = [app], age = "01:00:00" }) {
  const calls = [], opened = [];
  state.shared = { "patchbay.sessions": { boot }, ...(bindings ? { [BINDINGS]: bindings } : {}) };
  state.hc = async (args) => (args[0] === "get"
    ? { code: 0, stdout: JSON.stringify({ state: "live", status: { app }, foreground: { pid: 42, name, argv, cwd: "/r" } }) }
    : { code: 0, stdout: args[0] === "read" ? screenPrints : "" });
  state.exec = async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "sh") return { stdout: args[2] === "chat" ? findPrints : "" };
    if (cmd === "python3") return { stdout: python3Prints(args[3]) };
    if (cmd === "env") return { stdout: STARTED };
    if (cmd === "ps") return { stdout: age };
    return { stdout: "" };
  };
  const c = Object.create(Chat.prototype);
  const cx = { spawn: (f) => f(cx), notify() {}, sleep: async () => {} };
  Object.assign(c, { addr: "t1", dflts: {}, cmdsFor: null, opened: new Set(), results: new Map(), enterDraft() {},
    set: (p) => { c.phase = p; }, tail: { open: (p) => { opened.push(p); return true; } } });
  return { c, cx, calls, opened, run: () => c.locate(cx) };
}
const finds = (calls) => calls.filter((c) => c[0] === "sh" && c[1][2] === "chat");

test("locate claude: FIND's path opens; no binding consulted or written, no python", async () => {
  const s = locateWith({ app: "claude-code", name: "claude", findPrints: "/l/s1.jsonl\n", bindings: { t1: { pid: 42, boot: 10, id: "x", path: "/x.jsonl", manual: false } } });
  await s.run();
  assert.deepEqual(s.opened, ["/l/s1.jsonl"]);
  assert.equal(s.c.phase, "finding");
  assert.equal(s.calls.some((c) => c[0] === "python3" || c[0] === "env"), false);
  assert.equal((state.sets ?? []).some(([k]) => k === BINDINGS), false);
});

test("locate claude: pending opens an empty chat, ready", async () => {
  const s = locateWith({ app: "claude-code", name: "claude", findPrints: "pending" });
  await s.run();
  assert.equal(s.c.conv.kind, "claude");
  assert.equal(s.c.conv.items.length, 0);
  assert.equal(s.c.phase, "ready");
  assert.deepEqual(s.opened, []);
});

test("locate claude: no path: none, no choices read", async () => {
  const s = locateWith({ app: "claude-code", name: "claude", findPrints: "" });
  await s.run();
  assert.equal(s.c.phase, "none");
  assert.equal(s.calls.some((c) => c[0] === "python3"), false);
  assert.equal(s.c.choices, undefined);
});

test("locate: an agent started seconds ago has its log still to come: the chat goes on opening, unless the person asked for the picker", async () => {
  for (const [picking, phase] of [[null, "finding"], [true, "none"]]) {
    const s = locateWith({ app: "codex", name: "codex", findPrints: "", argv: ["codex", "resume"], age: "00:02" });
    Object.assign(s.c, { picking, phase: "finding" });
    await s.run();
    assert.equal(s.c.phase, phase);
  }
});

test("a Codex with no log yet and a screen that asks: the chat notes it, and forgets it once the screen moved on", async () => {
  const asking = locateWith({ app: "codex", name: "codex", screenPrints: "> 1. Sign in with ChatGPT\n" });
  await asking.run();
  assert.equal(asking.c.phase, "ready");
  assert.equal(asking.c.askingAt, "t1");
  const moved = locateWith({ app: "codex", name: "codex", screenPrints: "› Ask Codex to do anything\n" });
  moved.c.askingAt = "t1";
  await moved.run();
  assert.equal(moved.c.askingAt, null);
});

test("an empty chat whose agent asks in its terminal shows the open-the-terminal notice instead of asking for the first message", () => {
  const draw = (askingAt) => {
    const seen = [];
    const c = Object.create(Chat.prototype);
    Object.assign(c, { addr: "t1", askingAt, tail: {}, notice: (_tk, title) => { seen.push(title); return null; }, notFound: () => { seen.push("asks"); return null; } });
    emptyList(c, uiOf(null));
    return seen;
  };
  assert.deepEqual(draw("t1"), ["asks"]);
  assert.deepEqual(draw("t2"), [uiOf(null).text.empty]);
});

test("locate codex: id:<x> is looked up, and the binding is written", async () => {
  const s = locateWith({ app: "codex", name: "codex", findPrints: "id:s1", python3Prints: (a) => (a === "s1" ? "/c/s1.jsonl\n" : "") });
  await s.run();
  assert.deepEqual(s.opened, ["/c/s1.jsonl"]);
  assert.equal(s.c.phase, "finding");
  assert.deepEqual(state.shared[BINDINGS].t1, { pid: 42, boot: 10, id: "s1", path: "/c/s1.jsonl", manual: false }, "the id is the log's file stem (sessionOfPath)");
});

test("locate codex: no path, a new conversation: an empty chat, ready, the folder's conversations read for the header's link", async () => {
  const row = { id: "s1", path: "/x/s1.jsonl", title: "T" };
  const s = locateWith({ app: "codex", name: "codex", findPrints: "", python3Prints: (a) => (a === "/r" ? JSON.stringify([row]) : "") });
  await s.run();
  assert.deepEqual(s.calls.filter((c) => c[0] === "python3").map((c) => c[1][3]), ["/r"]);
  assert.deepEqual(s.c.choices, [row]);
  assert.equal(s.c.phase, "ready");
  assert.equal(s.c.conv.items.length, 0);
  assert.deepEqual(s.opened, []);
});

test("locate codex: no path: the picker for a process that continues a conversation, on the person's ask, and when a sent message brought no log", async () => {
  const cases = [{ argv: ["codex", "resume"] }, { edit: (c) => { c.picking = true; } }, { edit: (c) => { c.freshSent = Date.now() - 60000; } }];
  for (const { argv, edit } of cases) {
    const s = locateWith({ app: "codex", name: "codex", findPrints: "", ...(argv ? { argv } : {}) });
    edit?.(s.c);
    await s.run();
    assert.equal(s.c.phase, "none");
  }
});

test("locate codex: no path: a message just sent from the empty chat keeps it; «write the first message» beats a continuing process", async () => {
  const sent = locateWith({ app: "codex", name: "codex", findPrints: "" });
  sent.c.freshSent = Date.now();
  await sent.run();
  assert.equal(sent.c.phase, "ready");
  const asked = locateWith({ app: "codex", name: "codex", findPrints: "", argv: ["codex", "resume"] });
  asked.c.picking = false;
  await asked.run();
  assert.equal(asked.c.phase, "ready");
});

test("locate codex: the picker gives way to the empty chat and back (startFresh, changeConversation)", async () => {
  const s = locateWith({ app: "codex", name: "codex", findPrints: "", argv: ["codex", "resume"] });
  s.c.wakeUp = () => {};
  await s.run();
  assert.equal(s.c.phase, "none");
  s.c.startFresh(s.cx);
  await s.run();
  assert.equal(s.c.phase, "ready");
  s.c.tail.path = null;
  s.c.changeConversation(s.cx);
  assert.equal(s.c.picking, true);
  await s.run();
  assert.equal(s.c.phase, "none");
});

test("locate codex: a manual binding opens its path without FIND", async () => {
  const s = locateWith({ app: "codex", name: "codex", findPrints: "/never.jsonl", bindings: { t1: { pid: 42, boot: 10, id: "b1", path: "/b/b1.jsonl", manual: true } } });
  await s.run();
  assert.equal(finds(s.calls).length, 0);
  assert.deepEqual(s.opened, ["/b/b1.jsonl"]);
});

test("locate codex: a binding from before a reload is restored", async () => {
  const old = { pid: 42, boot: STARTED_MS + 60000, id: "s1", path: "/c/s1.jsonl", manual: false };
  const s = locateWith({ app: "codex", name: "codex", findPrints: "/c/s1.jsonl", bindings: { t1: old }, boot: STARTED_MS + 120000 });
  await s.run();
  assert.equal(s.calls.some((c) => c[0] === "env"), true);
  assert.deepEqual(state.shared[BINDINGS].t1, { ...old, boot: STARTED_MS + 120000, startedAt: STARTED_MS });
  assert.deepEqual(s.opened, ["/c/s1.jsonl"]);
});

test("locate codex: a binding of a reused PID is not restored", async () => {
  const old = { pid: 42, boot: STARTED_MS + 60000, id: "s1", path: "/c/s1.jsonl", manual: false, startedAt: STARTED_MS - 5000 };
  const s = locateWith({ app: "codex", name: "codex", findPrints: "", bindings: { t1: old }, boot: STARTED_MS + 120000 });
  await s.run();
  assert.deepEqual(state.shared[BINDINGS].t1, old);
});

test("locate: an app the chat does not know is unsupported", async () => {
  const s = locateWith({ app: "nosuchagent", name: "nosuchagent", findPrints: "/x.jsonl" });
  await s.run();
  assert.equal(s.c.phase, "unsupported");
  assert.equal(finds(s.calls).length, 0);
});

test("locate: a Claude that never reported its status (no app, the process named by its version) is still Claude, known by the program it runs", async () => {
  const s = locateWith({ app: null, name: "2.1.332", argv: ["claude", "--resume", "s1"], findPrints: "/l/s1.jsonl\n" });
  await s.run();
  assert.notEqual(s.c.phase, "unsupported");
  assert.deepEqual(s.opened, ["/l/s1.jsonl"]);
});

test("locate: a terminal hc cannot reach for now (its machine offline) is not ended, it is looked at again later; one not found is ended", async () => {
  const s = locateWith({ app: "claude-code", name: "claude", findPrints: "/l/s1.jsonl" });
  s.c.phase = "ready";
  state.hc = async () => ({ code: 1, stdout: "", stderr: "connection refused" });
  await s.run();
  assert.equal(s.c.phase, "ready");
  state.hc = async () => ({ code: 0, stdout: JSON.stringify({ error: "timeout" }) });
  await s.run();
  assert.equal(s.c.phase, "ready");
  state.hc = async () => ({ code: 1, stdout: "", stderr: "error: not_found" });
  await s.run();
  assert.equal(s.c.phase, "ended");
});

test("locate: mid-restart the shell is in front, which is only a moment and never «unsupported», before or during the terminal's read", async () => {
  const { restarting } = await import("../chat/shared.js");
  const s = locateWith({ app: null, name: "zsh" });
  const gets = [];
  state.hc = async (args) => { gets.push(args); restarting.add("t1"); return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { pid: 42, name: "zsh" } }) }; };
  try {
    await s.run();
    assert.equal(gets.length, 1);
    assert.equal(s.c.phase, undefined);
    await s.run();
    assert.equal(gets.length, 1);
    assert.equal(s.c.phase, undefined);
  } finally { restarting.delete("t1"); }
});

test("locate: a conversation already showing keeps showing while its log is missing a moment", async () => {
  const s = locateWith({ app: "claude-code", name: "claude", findPrints: "" });
  Object.assign(s.c, { phase: "ready" });
  s.c.tail.path = "/l/s1.jsonl";
  await s.run();
  assert.equal(s.c.phase, "ready");
});

test("locate: a new foreground process's start is ps's elapsed time and a second before now; until ps answers it is now, and an answer for an older process is dropped", async () => {
  const s = locateWith({ app: "claude-code", name: "claude", findPrints: "/l/s1.jsonl" });
  const plain = state.exec;
  let answer;
  state.exec = (cmd, args) => (cmd === "ps" ? new Promise((r) => { answer = () => r({ stdout: "   00:07\n" }); }) : plain(cmd, args));
  const before = Date.now();
  await s.run();
  assert.equal(s.c.fgPid, 42);
  assert.ok(s.c.fgSince >= before);
  answer();
  await new Promise((r) => setImmediate(r));
  assert.ok(Math.abs(s.c.fgSince - (Date.now() - 8000)) < 200);
  s.c.fgPid = null;
  await s.run();
  const since = s.c.fgSince;
  s.c.fgPid = 7;
  answer();
  await new Promise((r) => setImmediate(r));
  assert.equal(s.c.fgSince, since);
});

test("locate: no app, foreground claude-code: a Claude chat", async () => {
  const s = locateWith({ app: null, name: "claude-code", findPrints: "/l/s1.jsonl" });
  await s.run();
  assert.equal(finds(s.calls).length, 1);
  assert.equal(s.c.kind, "claude");
  assert.equal(s.c.phase, "finding");
});

function shownReadyIdleChatOnScreen(kind, scr) {
  const calls = [];
  state.agents = [{ address: "t1", status: "idle" }];
  state.hc = async (args) => { calls.push(args); return { code: 0, stdout: scr }; };
  const c = Object.create(Chat.prototype);
  Object.assign(c, { addr: "t1", kind, shown: true, phase: "ready", queues: new Map(), hint: null });
  return { c, calls, cx: { notify() {} } };
}

test("readHint: Claude free reads its box; Codex never reads the screen", async () => {
  const a = shownReadyIdleChatOnScreen("claude", screen("claude-draft"));
  await a.c.readHint(a.cx);
  assert.equal(a.c.hint, "half a thought about the");
  assert.equal(a.calls.some((x) => x[0] === "read"), true);
  const b = shownReadyIdleChatOnScreen("codex", screen("claude-draft"));
  await b.c.readHint(b.cx);
  assert.equal(b.calls.some((x) => x[0] === "read"), false);
  assert.equal(b.c.hint, null);
});

test("readHint: Claude draws its suggestion a moment after its turn ends, so it is looked for during 12 s after the agent is free, at most every 1.5 s", async () => {
  const a = shownReadyIdleChatOnScreen("claude", screen("claude-draft"));
  await a.c.readHint(a.cx);
  await a.c.readHint(a.cx);
  assert.equal(a.calls.filter((x) => x[0] === "read").length, 1);
  a.c.hintAt -= 1501;
  await a.c.readHint(a.cx);
  assert.equal(a.calls.filter((x) => x[0] === "read").length, 2);
  a.c.hintAt -= 1501;
  a.c.hintSince -= 12001;
  await a.c.readHint(a.cx);
  assert.equal(a.calls.filter((x) => x[0] === "read").length, 2);
});

test("readHint: never while the agent works, while a message waits or while the chat is hidden; the hint goes", async () => {
  for (const change of [() => { state.agents = [{ address: "t1", status: "working" }]; }, (h) => h.c.queues.set("t1", [{ id: "m1" }]), (h) => { h.c.shown = false; }]) {
    const h = shownReadyIdleChatOnScreen("claude", screen("claude-draft"));
    await h.c.readHint(h.cx);
    assert.equal(h.c.hint, "half a thought about the");
    change(h);
    h.c.hintAt = 0;
    await h.c.readHint(h.cx);
    assert.equal(h.calls.filter((x) => x[0] === "read").length, 1);
    assert.equal(h.c.hint, null);
  }
});

test("readHint: only one line, of at most 200 characters, is a hint", async () => {
  const two = shownReadyIdleChatOnScreen("claude", screen("claude-draft").replace("❯ half a thought about the", "❯ half a thought\n  about the"));
  await two.c.readHint(two.cx);
  assert.equal(two.c.hint, null);
  const long = shownReadyIdleChatOnScreen("claude", screen("claude-draft").replace("half a thought about the", "x".repeat(201)));
  await long.c.readHint(long.cx);
  assert.equal(long.c.hint, null);
  const most = shownReadyIdleChatOnScreen("claude", screen("claude-draft").replace("half a thought about the", "x".repeat(200)));
  await most.c.readHint(most.cx);
  assert.equal(most.c.hint, "x".repeat(200));
});

test("header: the Change link only for Codex with a manual binding", () => {
  const hitsOf = (kind, manual) => {
    state.shared = { [BINDINGS]: { t1: { manual } } };
    const c = Object.create(Chat.prototype);
    Object.assign(c, { addr: "t1", kind });
    state.hits = []; state.inRenderer = true;
    try { c.header(uiOf(null)); } finally { state.inRenderer = false; }
    return state.hits.length;
  };
  const base = hitsOf("codex", false);
  assert.equal(hitsOf("claude", true), base);
  assert.equal(hitsOf("codex", true), base + 1);
});

test("render none: Codex gets the picker, Claude the not-found notice", () => {
  const draw = (kind) => {
    const seen = [];
    const c = Object.create(Chat.prototype);
    Object.assign(c, { addr: "t1", kind, phase: "none", queues: new Map(), width: 900, target: () => "t1",
      header: () => null, statusRow: () => null, restartRow: () => null, footer: () => null,
      conversationPicker: () => { seen.push("picker"); return null; }, notice: (_tk, title) => { seen.push(["notice", title]); return null; } });
    c.render({ notify() {}, timer: { after() {} } });
    return { seen, T: c.tk.text };
  };
  assert.deepEqual(draw("codex").seen, ["picker"]);
  const r = draw("claude");
  assert.deepEqual(r.seen, [["notice", r.T.notFound]]);
});

async function deliverWhileWorkingWithSendNowOnScreen(kind) {
  const calls = [];
  state.agents = [{ address: "t1", status: "working" }];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: [kind] } }) };
    if (args[0] === "read") return { code: 0, stdout: "esc to interrupt\n  ctrl+enter to send now\n" };
    return { code: 0, stdout: "" };
  };
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), addr: "t1", queues: new Map(), sentAt: new Map(), note: null });
  let task = null;
  const cx = { spawn: (fn) => { task = fn(cx); }, notify() {}, sleep: async () => {} };
  c.deliver({ id: "m1", addr: "t1", machine: null, kind, text: "hi", files: [] }, cx, true);
  await task;
  return calls;
}

test("deliver Send now: Claude presses ctrl+enter when its screen offers it; Codex never", async () => {
  assert.deepEqual((await deliverWhileWorkingWithSendNowOnScreen("claude")).filter((a) => a[0] === "keys"), [["keys", "t1", "ctrl+enter"]]);
  assert.deepEqual((await deliverWhileWorkingWithSendNowOnScreen("codex")).filter((a) => a[0] === "keys"), []);
});

test("sendTo: the side copy's message is Claude's (gated like Claude)", () => {
  state.agents = [{ address: "t9", status: "idle" }];
  const c = Object.create(Chat.prototype);
  Object.assign(c, { kind: "claude", queues: new Map(), deliver() {} });
  assert.equal(c.sendTo("t9", "x", { notify() {} }).kind, "claude");
});

async function stripOverOneBackgroundSubagent(kind, tailOut) {
  const calls = [];
  state.exec = async (...a) => { calls.push(a); return { stdout: tailOut }; };
  const at = new Date().toISOString();
  const tracker = adapterFor("claude").tasks();
  tracker.feed({ type: "assistant", isSidechain: false, timestamp: at, message: { id: "m1", stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "tu1", name: "Agent", input: { description: "job", subagent_type: "general-purpose" } }] } });
  tracker.results({ calls: ["tu1"], launched: { model: "claude-sonnet-5-5", agent: "ag1" } });
  const conv = new Conversation(kind);
  conv.tasks = tracker;
  const c = Object.create(Chat.prototype);
  Object.assign(c, { kind, conv, addr: "t1", phase: "ready", tail: { path: "/c/s1.jsonl" }, subOpen: new Set(["/c/s1.jsonl"]), subAct: new Map() });
  assert.equal(c.subagents().length, 1, "a running background subagent is in the strip");
  await c.readActivity({ notify() {} });
  return { calls, c };
}

test("readActivity: Claude tails the subagent's own log and shows its newest step", async () => {
  const step = { type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "/a/main.js" } }] } };
  const { calls, c } = await stripOverOneBackgroundSubagent("claude", `${JSON.stringify(step)}\n`);
  assert.deepEqual(calls.map(([cmd, args]) => [cmd, args[2], args[3]]), [["sh", "tail", "/c/s1/subagents/agent-ag1.jsonl"]]);
  assert.ok(c.subAct.get("tu1"), "its activity is stored");
});

test("readActivity: Codex reads no subagent logs, even with a running task in the strip: the adapter, not the tracker, decides whether a subagent's log is read", async () => {
  const { calls, c } = await stripOverOneBackgroundSubagent("codex", "");
  assert.equal(calls.length, 0);
  assert.equal(c.subAct.size, 0);
});

const stepRecord = (path) => `${JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: path } }] } })}\n`;
const wordsRecord = `${JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Looking." }] } })}\n`;

test("readActivity: a read with nothing to say (the newest record is words, no step) keeps the last step, so the line does not blink back to the task's type", async () => {
  const { c } = await stripOverOneBackgroundSubagent("claude", stepRecord("/a/main.js"));
  const before = c.subAct.get("tu1");
  assert.ok(before);
  state.exec = async () => ({ stdout: wordsRecord });
  c.subActAt = 0;
  await c.readActivity({ notify() {} });
  assert.deepEqual(c.subAct.get("tu1"), before);
});

test("readActivity: at most every 1.5 s, and a strip closed while a read is under way stores nothing (a stale read is dropped)", async () => {
  const { calls, c } = await stripOverOneBackgroundSubagent("claude", stepRecord("/a/main.js"));
  await c.readActivity({ notify() {} });
  assert.equal(calls.length, 1);
  c.subAct = new Map();
  c.subActAt = 0;
  state.exec = async () => { c.subOpen.clear(); return { stdout: stepRecord("/a/other.js") }; };
  await c.readActivity({ notify() {} });
  assert.equal(c.subAct.size, 0);
});

test("readActivity: the strip closed, nothing is read and the stored lines go", async () => {
  const { calls, c } = await stripOverOneBackgroundSubagent("claude", stepRecord("/a/main.js"));
  let notified = 0;
  c.subOpen.clear();
  c.subActAt = 0;
  await c.readActivity({ notify() { notified++; } });
  assert.equal(calls.length, 1);
  assert.equal(c.subAct.size, 0);
  assert.equal(notified, 1);
});

test("codex continues: only a process started with resume or fork goes on with an old conversation", () => {
  const ad = adapterFor("codex");
  assert.equal(ad.continues(["codex"]), false);
  assert.equal(ad.continues(["codex", "--no-daemon", "-m", "gpt"]), false);
  assert.equal(ad.continues(["codex", "resume", "--last"]), true);
  assert.equal(ad.continues(["/bin/codex", "--no-daemon", "fork"]), true);
  assert.equal(ad.continues(undefined), false);
});
