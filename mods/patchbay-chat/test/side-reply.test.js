import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { SIDE_ACTS } = await import("../chat/shared.js");
const { hasPanel } = await import("../showing.js");

const START = Date.parse("2026-11-11T18:00:00Z");
const QUOTE = "The plan has three steps.";
const BR = { id: "r1", addr: "t51", conv: "c-r1", parent: "p-1", parentAddr: "t7", name: "Board", agent: "claude",
  title: "", quote: QUOTE, startedAt: START, saved: false, resumed: false, rows: [] };
const PANEL = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] },
  { id: "panel", hidden: true, children: [{ id: "panel-body", active: "files", children: [{ id: "files" }, { id: "side" }] }] }] };
const NO_PANEL = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] }] };
const EMPTY = readFileSync(new URL("./fixtures/screens/claude-empty.txt", import.meta.url), "utf8");

beforeEach(() => {
  Object.assign(state, { agents: [], terminals: [], shared: {}, focused: null, layout: null, sets: [], runs: [], hc: null, props: null });
});

function chat(side) {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), side, addr: side ? "t51" : "t7", queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null,
    phase: "ready", kind: "claude", machine: null, conv: null, tail: { start: 0, records: [], path: "/h/.claude/projects/x/p-1.jsonl" },
    wakeUp() {}, width: side ? 380 : 900, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map() });
  if (side) Object.assign(c, { branch: BR, branchTab: "tA" });
  return c;
}
const cx0 = () => {
  const tasks = [];
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() { cx.notified = (cx.notified ?? 0) + 1; }, sleep: async () => {}, timer: { after() {} } };
  return { tasks, cx };
};
function liveHc(calls, sendCode = () => 0) {
  return async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
    if (args[0] === "read") return { code: 0, stdout: EMPTY };
    return { code: args[0] === "send" ? sendCode() : 0, stdout: "", stderr: "boom" };
  };
}
const acts = () => state.shared[SIDE_ACTS]?.acts ?? [];
const sends = (calls) => calls.filter((a) => a[0] === "send").map((a) => a[3]);
const phrase = (text) => `Replying to this earlier message of yours:\n${QUOTE}\n\n${text}`;
const answer = (text) => ({ items: [{ kind: "agent", id: "a1", text, at: START + 1000 }], turns: [] });
const agentBand = (c) => c.rows().find((r) => r.kind === "band" && r.bar.side === "agent");

function mainChat(o = {}) {
  const c = chat(false);
  c.conv = answer("hello");
  state.layout = PANEL;
  state.focused = { tab: "tA", terminal: "t7" };
  Object.assign(c, { shown: true }, o);
  const { cx } = cx0();
  c.watchBranch(cx);
  return c;
}

test("hasPanel: the layout has the right panel and its stack", () => {
  assert.equal(hasPanel(PANEL), true);
  assert.equal(hasPanel(NO_PANEL), false);
  assert.equal(hasPanel(null), false);
});

test("the main copy's band offers a reply in a branch only when it can branch here", () => {
  assert.deepEqual(agentBand(mainChat()).bar.acts, ["copy", "quote", "branch"]);
  assert.deepEqual(agentBand(mainChat({ machine: "m1" })).bar.acts, ["copy", "quote"], "a session on another computer");
  assert.deepEqual(agentBand(mainChat({ tail: { start: 0, records: [] } })).bar.acts, ["copy", "quote"], "no conversation known");
  state.layout = NO_PANEL;
  const c = mainChat();
  state.layout = NO_PANEL;
  c.watchBranch(cx0().cx);
  assert.deepEqual(agentBand(c).bar.acts, ["copy", "quote"], "a layout without the panel");
});

test("an agent without branches offers no reply in a branch", () => {
  const c = mainChat({ kind: "an-agent-without-branches" });
  assert.equal(c.canBranch, false);
  assert.deepEqual(agentBand(c).bar.acts, ["copy", "quote"]);
});

test("a press on the branch icon asks for a reply quoting the answer's first 600 characters", () => {
  const c = mainChat({ conv: answer(`  ${"😀".repeat(900)}\n\n`) });
  const band = agentBand(c);
  const part = c.barLayout(band.bar).parts.find((p) => p.what === "branch");
  c.press = { x: part.x + 2, at: Date.now() };
  c.clickRow(band.id, c.rows(), { notify() {}, timer: { after() {} } });
  const [reply] = acts().filter((a) => a.act === "reply");
  assert.equal(reply.tab, "tA");
  assert.equal(reply.addr, "t7", "the agent the main copy shows");
  assert.equal(Array.from(reply.quote).length, 600);
  assert.equal(reply.quote, "😀".repeat(600));
});

test("the first message into a quoted new branch carries the quote, the next goes as typed", async () => {
  const calls = [];
  state.terminals = [{ address: "t51", status: "idle" }];
  state.hc = liveHc(calls);
  const c = chat(true);
  const { cx, tasks } = cx0();
  c.send({ text: "first", files: [] }, cx);
  await Promise.all(tasks);
  c.send({ text: "second", files: [] }, cx);
  await Promise.all(tasks);
  assert.deepEqual(sends(calls), [phrase("first"), "second"]);
  assert.deepEqual(acts().filter((a) => a.act === "said").map((a) => a.text), ["first", "second"]);
});

test("a quoted first message that waited is wrapped once when it goes, the one typed after it is not", async () => {
  const calls = [];
  state.terminals = [{ address: "t51", status: "working" }];
  state.hc = liveHc(calls);
  const c = chat(true);
  const { cx, tasks } = cx0();
  c.send({ text: "first", files: [] }, cx);
  c.send({ text: "second", files: [] }, cx);
  assert.equal(c.queueOf("t51").length, 2);
  state.terminals = [{ address: "t51", status: "idle" }];
  c.deliver(c.queueOf("t51")[0], cx);
  await Promise.all(tasks);
  c.deliver(c.queueOf("t51")[0], cx);
  await Promise.all(tasks);
  assert.deepEqual(sends(calls), [phrase("first"), "second"]);
});

test("a branch without a quote, or a saved one, sends the words as typed", async () => {
  const calls = [];
  state.terminals = [{ address: "t51", status: "idle" }];
  state.hc = liveHc(calls);
  for (const branch of [{ ...BR, quote: "" }, { ...BR, saved: true }, { ...BR, resumed: true }]) {
    const c = chat(true);
    c.branch = branch;
    const { cx, tasks } = cx0();
    c.send({ text: "plain", files: [] }, cx);
    await Promise.all(tasks);
  }
  assert.deepEqual(sends(calls), ["plain", "plain", "plain"]);
});

test("the quote is seen once: the first owner row shows only the owner's words, also after a reopen", () => {
  for (const branch of [BR, { ...BR, saved: true, resumed: true }]) {
    const c = chat(true);
    c.branch = branch;
    c.conv = { items: [{ kind: "user", id: "u1", text: phrase("what about step two?"), at: START + 1 },
      { kind: "agent", id: "a1", text: "It is the hard one.", at: START + 2 }], turns: [] };
    const user = c.rows().find((r) => r.id === "u1");
    assert.equal(user.text, "what about step two?");
    assert.equal(user.bar.text, "what about step two?");
  }
  const plain = chat(true);
  plain.branch = { ...BR, quote: "" };
  plain.conv = { items: [{ kind: "user", id: "u1", text: phrase("kept"), at: START + 1 }], turns: [] };
  assert.equal(plain.rows().find((r) => r.id === "u1").text, phrase("kept"), "no quote in the branch: nothing is cut");
});

async function sendAll(c, words, cx, tasks) {
  for (const text of words) {
    c.send({ text, files: [] }, cx);
    await Promise.all(tasks);
  }
}

function idleBranch(calls, sendCode) {
  state.terminals = [{ address: "t51", status: "idle" }];
  state.hc = liveHc(calls, sendCode);
  state.shared = { "patchbay.side": { at: 1, branches: { tA: BR } } };
  return chat(true);
}

test("a command typed first in a quoted branch stays a command and the quote waits", async () => {
  const calls = [];
  const c = idleBranch(calls);
  const { cx, tasks } = cx0();
  await sendAll(c, ["/model", "why three?", "and four?"], cx, tasks);
  assert.deepEqual(sends(calls), ["/model", phrase("why three?"), "and four?"]);
});

test("a quoted first message that failed and was removed leaves the quote to the next one", async () => {
  const calls = [];
  let fail = true;
  const c = idleBranch(calls, () => (fail ? 1 : 0));
  const { cx, tasks } = cx0();
  await sendAll(c, ["first"], cx, tasks);
  const failed = c.queueOf("t51")[0];
  assert.ok(failed?.failed);
  c.unqueue(failed);
  fail = false;
  await sendAll(c, ["again", "then"], cx, tasks);
  assert.deepEqual(sends(calls), [phrase("first"), phrase("again"), "then"]);
});

test("a quoted first message taken back into the box leaves the quote to what is sent next", async () => {
  const calls = [];
  const c = idleBranch(calls);
  state.terminals = [{ address: "t51", status: "working" }];
  const { cx, tasks } = cx0();
  c.send({ text: "first", files: [] }, cx);
  let box = "";
  Object.assign(c, { box: { value: () => box, focus() {} }, files: [], setBox(text) { box = text; } });
  c.editQueued(c.queueOf("t51")[0], cx);
  assert.equal(box, "first");
  state.terminals = [{ address: "t51", status: "idle" }];
  await sendAll(c, ["first, edited", "then"], cx, tasks);
  assert.deepEqual(sends(calls), [phrase("first, edited"), "then"]);
});

test("a quoted first message that failed is wrapped once when it is retried", async () => {
  const calls = [];
  let fail = true;
  const c = idleBranch(calls, () => (fail ? 1 : 0));
  const { cx, tasks } = cx0();
  await sendAll(c, ["first"], cx, tasks);
  fail = false;
  c.deliver(c.queueOf("t51")[0], cx);
  await Promise.all(tasks);
  await sendAll(c, ["then"], cx, tasks);
  assert.deepEqual(sends(calls), [phrase("first"), phrase("first"), "then"]);
});

test("an agent's own server gets the quote with the first message too", async () => {
  const c = idleBranch([]);
  const served = [];
  c.daemonSend = async (m) => { served.push(m.text); return { code: 0 }; };
  const { cx, tasks } = cx0();
  await sendAll(c, ["first", "then"], cx, tasks);
  assert.deepEqual(served, [phrase("first"), "then"]);
});

test("the quotes already sent are forgotten once their branch is no longer shown", async () => {
  const c = idleBranch([]);
  const { cx, tasks } = cx0();
  await sendAll(c, ["first"], cx, tasks);
  assert.deepEqual([...c.quoteTaken], ["r1"]);
  state.shared = { "patchbay.side": { at: 2, branches: { tA: { ...BR, id: "r2" } } } };
  c.branch = { ...BR, id: "r2" };
  c.stampBranch({ addr: "t51", kind: "claude", text: "x" });
  assert.deepEqual([...c.quoteTaken], []);
});

test("a queued message edited before it went still records its branch", async () => {
  const calls = [];
  const c = idleBranch(calls);
  state.terminals = [{ address: "t51", status: "working" }];
  const { cx, tasks } = cx0();
  c.send({ text: "first", files: [] }, cx);
  let box = "half typed";
  Object.assign(c, { box: { value: () => box, focus() {} }, files: [], setBox(text) { box = text; } });
  c.editQueued(c.queueOf("t51")[0], cx);
  const [draft] = c.queueOf("t51");
  assert.equal(draft.inBranch?.id, "r1");
  state.terminals = [{ address: "t51", status: "idle" }];
  c.deliver(draft, cx);
  await Promise.all(tasks);
  await sendAll(c, ["first, edited"], cx, tasks);
  assert.deepEqual(sends(calls), [phrase("half typed"), "first, edited"]);
  assert.deepEqual(acts().filter((a) => a.act === "said").map((a) => [a.id, a.text]), [["r1", "half typed"], ["r1", "first, edited"]]);
});

function countedLayout(tree) {
  let reads = 0, held = tree;
  Object.defineProperty(state, "layout", { get() { reads++; return held; }, set(next) { held = next; }, configurable: true, enumerable: true });
  return () => reads;
}

test("a chat that is not shown does not ask Herdr for the layout to decide on the branch icon; shown again, it decides on its next look", () => {
  const c = mainChat({ shown: false });
  const reads = countedLayout(PANEL);
  const { cx } = cx0();
  c.watchBranch(cx);
  c.watchBranch(cx);
  assert.deepEqual([reads(), Boolean(c.canBranch)], [0, false]);
  c.shown = true;
  c.watchBranch(cx);
  assert.equal(c.canBranch, true);
});

test("whether the chat is shown is asked of Herdr after a redraw, which Herdr gives a view that comes into sight, and otherwise once a second", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: START });
  const c = chat(false);
  Object.assign(c, { addr: null, shown: false, placeShown() {}, placeLeave() {}, takeKeys() {}, forgetHeights() {}, paneOf: () => null });
  const reads = countedLayout(PANEL);
  const { cx } = cx0();
  c.watchShown(cx);
  const first = reads();
  assert.ok(first > 0, "the first look asks");
  t.mock.timers.tick(250); c.watchShown(cx);
  t.mock.timers.tick(250); c.watchShown(cx);
  assert.equal(reads(), first, "nothing drawn, not a second gone: no ask");
  c.drawnSinceLook = true;
  t.mock.timers.tick(250); c.watchShown(cx);
  assert.ok(reads() > first, "drawn: asked on the next look");
  const afterDraw = reads();
  t.mock.timers.tick(1000); c.watchShown(cx);
  assert.ok(reads() > afterDraw, "a second gone: asked");
});
