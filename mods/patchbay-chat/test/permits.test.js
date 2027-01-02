import "./stubs/hooks.mjs";
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { Conversation } from "../conversation.js";
import { withPick } from "../questions.js";
import { uiOf } from "../lib.js";

const { answerMethods, answerKey } = await import("../chat/answer.js");
const { pressed, permitRuns } = await import("../chat/shared.js");
const { openAsk, formShown } = await import("../ui/question-form.js");
const { permitCode } = await import("../ui/permit-form.js");
const { adapterFor } = await import("../agents/index.js");
const { daemonMethods } = await import("../chat/daemon.js");

const FIX = new URL("./fixtures/", import.meta.url);
const screen = (name) => readFileSync(new URL(`screens/${name}.txt`, FIX), "utf8");
const permit = (name) => screen(`claude-permit-${name}`);
const LOG_LINES = readFileSync(new URL("claude-permits.jsonl", FIX), "utf8").trim().split("\n");
const WORKING = screen("claude-empty");
const GAP = 1000;
const tick = (ms) => mock.timers.tick(ms);
mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });

beforeEach(() => {
  pressed.clear();
  permitRuns.clear();
  state.hc = null;
});

function cxOf() {
  const jobs = [], cx = { notified: 0, notify() { cx.notified++; }, stop_propagation() {}, sleep: async (ms) => { tick(ms); },
    spawn(fn) { jobs.push(Promise.resolve().then(() => fn(cx))); }, async settled() { while (jobs.length) await jobs.shift(); } };
  return cx;
}

function terminal(...screens) {
  const calls = [];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "read") return { code: 0, stdout: screens.length > 1 ? screens.shift() : screens[0] };
    return { code: 0, stdout: "" };
  };
  return { calls, keys: () => calls.filter((a) => a[0] === "keys"), show: (...next) => { screens.splice(0, screens.length, ...next); } };
}

function chatOn(over = {}) {
  const conv = new Conversation("claude");
  let off = 0;
  const at = new Map();
  for (const data of LOG_LINES) { conv.feed([{ off, kind: "line", data }]); at.set(off, data); off += data.length + 1; }
  const c = { kind: "claude", addr: "t1", conv, shown: true, side: null, ans: null, tk: uiOf(null), status: () => "blocked", box: { value: () => "" }, drafts: new Map(), queues: new Map(),
    tail: { path: "/log", results: async (offs) => new Map(offs.map((o) => [o, at.get(o)])) }, ...over };
  for (const part of [daemonMethods, answerMethods]) Object.assign(c, { ...part, ...over });
  return c;
}

async function looked(c, cx) {
  tick(GAP);
  c.answerTick(cx);
  await cx.settled();
}
const choose = (c, i) => { c.ans = withPick(c.ans, 0, i); };
const submit = async (c, cx) => { c.answerAct({ type: "submit" }, cx); await cx.settled(); };

test("a permission dialog on the screen is a form with the agent's options in their order and nothing chosen", async () => {
  terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  const ask = formShown(c);
  assert.equal(ask.questions[0].options.length, 4);
  assert.deepEqual(c.ans.picks, [[]]);
  assert.equal(ask.questions[0].code[0], 'python3 -c "print(6*7)" > /tmp/pb-perm-note.txt');
});

test("a choice alone sends nothing; the button sends its one key after a fresh read, and the form goes when the dialog is gone", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  choose(c, 3);
  await cx.settled();
  assert.equal(term.keys().length, 0);
  term.show(permit("bash"), WORKING);
  await submit(c, cx);
  assert.deepEqual(term.keys(), [["keys", "t1", "4"]]);
  assert.equal(formShown(c), null);
  assert.equal(c.ansNote ?? null, null);
});

test("no key of the keyboard answers it: neither a digit nor Enter", async () => {
  terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  for (const key of ["1", "4", "enter"]) assert.equal(answerKey(c, { list: [] }, { key, modifiers: {} }, cx), false);
  assert.deepEqual(c.ans.picks, [[]]);
});

test("another request, an unread screen or none at all: nothing is pressed and it is said calmly", async () => {
  for (const after of [permit("pair"), WORKING, "", permit("bash").replace("access to /tmp", "access to /")]) {
    pressed.clear(); permitRuns.clear();
    const term = terminal(permit("bash"));
    const c = chatOn(), cx = cxOf();
    await looked(c, cx);
    choose(c, 0);
    term.show(after);
    await submit(c, cx);
    assert.equal(term.keys().length, 0);
    assert.equal(c.ansNote.text, c.tk.text["permit.changed"]);
  }
});

test("a double press, and the same chat open twice, press once", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), twin = chatOn(), cx = cxOf();
  await looked(c, cx); await looked(twin, cx);
  choose(c, 0); choose(twin, 0);
  term.show(permit("bash"), permit("bash"), WORKING);
  c.answerAct({ type: "submit" }, cx);
  c.answerAct({ type: "submit" }, cx);
  twin.answerAct({ type: "submit" }, cx);
  await cx.settled();
  assert.equal(term.keys().length, 1);
});

test("the next request, opened by the answer, is never pressed for the one before", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  choose(c, 0);
  term.show(permit("bash"), permit("pair"));
  await submit(c, cx);
  assert.equal(term.keys().length, 1);
  await looked(c, cx);
  assert.equal(formShown(c).questions[0].code[0], 'python3 -c "print(1)" > /tmp/pb-perm-a.txt');
  assert.deepEqual(c.ans.picks, [[]], "the choice does not go over to the next request");
});

test("a request that stays after its key is not pressed again, by this chat or another: only the terminal is left", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  choose(c, 0);
  await submit(c, cx);
  assert.equal(c.ansNote.text, c.tk.text.answerUnsure);
  assert.equal(formShown(c), null);
  await looked(c, cx);
  const twin = chatOn();
  await looked(twin, cx);
  assert.equal(formShown(c) ?? formShown(twin), null);
  assert.equal(term.keys().length, 1);
});

test("an answer Herdr cut short before the key may be given again after its time, one cut short after it may not", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), cx = cxOf(), dead = { ...cx, spawn() {} };
  await looked(c, cx);
  choose(c, 0);
  c.answerAct({ type: "submit" }, dead);
  await submit(c, cx);
  assert.equal(term.keys().length, 0, "the first may still be going");
  tick(60000);
  await looked(c, cx);
  term.show(permit("bash"), WORKING);
  await submit(c, cx);
  assert.equal(term.keys().length, 1);
});

test("hc that never answers after the key holds the request as pressed", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  choose(c, 0);
  const answer = state.hc;
  state.hc = (args) => (args[0] === "keys" ? (term.calls.push(args), new Promise(() => {})) : answer(args));
  c.answerAct({ type: "submit" }, cx);
  await new Promise((r) => setTimeout(r, 5));
  tick(120000);
  const twin = chatOn(), other = cxOf();
  await looked(twin, other);
  assert.equal(formShown(twin), null);
  assert.equal(term.keys().length, 1);
});

test("a read that took long is not trusted: the screen may have changed since", async () => {
  const term = terminal(permit("bash"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  choose(c, 0);
  state.hc = async (args) => { term.calls.push(args); tick(5000); return { code: 0, stdout: permit("bash") }; };
  await submit(c, cx);
  assert.equal(term.keys().length, 0);
  assert.equal(c.ansNote.text, c.tk.text["permit.slow"]);
});

test("a command seen in part and not in the log is shown as such and answered only in the terminal", async () => {
  const term = terminal(permit("long-low"));
  const c = chatOn({ conv: new Conversation("claude") }), cx = cxOf();
  await looked(c, cx);
  assert.equal(formShown(c).permit.complete, false);
  choose(c, 0);
  await submit(c, cx);
  assert.equal(term.keys().length, 0);
});

test("the choice stays while the clock runs, and goes with the dialog, another session or the end of waiting", async () => {
  const clock = (t) => permit("bash").replace("\n Do you want", `\n ⚠ Claude Code will automatically block this request in ${t}, to avoid holding up\n\n Do you want`);
  const term = terminal(clock("1:36"));
  const c = chatOn(), cx = cxOf();
  await looked(c, cx);
  choose(c, 1);
  term.show(clock("1:35"));
  await looked(c, cx);
  assert.deepEqual(c.ans.picks, [[1]]);
  assert.equal(formShown(c).permit.left, "1:35");
  term.show(WORKING);
  await looked(c, cx);
  assert.equal(openAsk(c)?.permit, undefined);
  term.show(clock("1:30"));
  await looked(c, cx);
  c.status = () => "working";
  await looked(c, cx);
  assert.equal(c.permit, null);
});

test("another agent, a side copy or a hidden chat reads no screen for it", async () => {
  const term = terminal(permit("bash")), cx = cxOf();
  await looked(chatOn({ kind: "pi" }), cx);
  await looked(chatOn({ side: { id: "b" } }), cx);
  await looked(chatOn({ shown: false }), cx);
  assert.equal(term.calls.length, 0);
});

test("a lasting permission names what and where, in the person's language", () => {
  const { wordsFor } = adapterFor("claude").permissions;
  assert.deepEqual(wordsFor("Yes, and don’t ask again for notes — Add Note commands in /Users/me/play"),
    { key: "permit.always", params: { what: "notes — Add Note (/Users/me/play)" } });
  assert.deepEqual(wordsFor("Fetch · from the web-fetch agent"), { key: "permit.page" });
  assert.deepEqual(wordsFor(adapterFor("claude").permissions.read(permit("fetch")).title), { key: "permit.page" });
  assert.deepEqual(wordsFor("Fetch"), { key: "permit.page" });
  assert.deepEqual(wordsFor("Yes, and don't ask again for: python3 *"), { key: "permit.always", params: { what: "python3 *" } });
});

function twins() {
  const command = 'python3 -c "print(6*7)" > /tmp/pb-perm-note.txt', conv = new Conversation("claude"), lines = new Map();
  const add = (data) => { const off = lines.size * 5000; lines.set(off, JSON.stringify(data)); conv.feed([{ off, kind: "line", data: lines.get(off) }]); };
  const call = (id) => add({ type: "assistant", timestamp: "2026-12-25T10:00:00Z", message: { id: `m${id}`, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
  const result = (id) => add({ type: "user", timestamp: "2026-12-25T10:00:01Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "" }] } });
  return { conv, call, result, tail: { path: "/twins", results: async (offs) => new Map(offs.map((o) => [o, lines.get(o)])) } };
}

test("the same command asked again as another call is a new request: its form comes back, with nothing chosen, and is answered once", async () => {
  const term = terminal(permit("bash")), log = twins(), c = chatOn(log), cx = cxOf();
  log.call("one");
  await looked(c, cx);
  choose(c, 0);
  const answer = state.hc;
  state.hc = async (args) => { const r = await answer(args); if (args[0] === "keys" && term.keys().length === 1) { log.result("one"); log.call("two"); } return r; };
  await submit(c, cx);
  assert.equal(term.keys().length, 1);
  await looked(c, cx);
  assert.equal(formShown(c)?.questions[0].options.length, 4);
  assert.deepEqual(c.ans.picks, [[]]);
  choose(c, 3);
  term.show(permit("bash"), WORKING);
  await submit(c, cx);
  assert.deepEqual(term.keys().map((k) => k[2]), ["1", "4"]);
});

test("the answer chosen for one call is not given to the same command of another call", async () => {
  const term = terminal(permit("bash")), log = twins(), c = chatOn(log), cx = cxOf();
  log.call("one");
  await looked(c, cx);
  choose(c, 0);
  log.result("one"); log.call("two");
  await submit(c, cx);
  assert.equal(term.keys().length, 0);
});

test("while the answered call still waits in the log, the same command beside it is not pressed", async () => {
  const term = terminal(permit("bash")), log = twins(), c = chatOn(log), cx = cxOf();
  log.call("one");
  await looked(c, cx);
  choose(c, 0);
  await submit(c, cx);
  log.call("two");
  await looked(c, cx);
  assert.equal(formShown(c), null);
  assert.equal(term.keys().length, 1);
});

test("a long command's wrapped lines keep their height in the opened box, and are not laid over one another", () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  state.calls = [];
  permitCode({ addr: "t1", height: 600, permitOpen: "p" }, uiOf(null), { id: "p", permit: true }, lines);
  const calls = state.calls;
  state.calls = null;
  const beforeMinHeight = calls.flatMap(([name], i) => (name === "min_h" ? [calls[i - 1][0]] : []));
  assert.deepEqual(beforeMinHeight, Array(30).fill("flex_none"));
});
