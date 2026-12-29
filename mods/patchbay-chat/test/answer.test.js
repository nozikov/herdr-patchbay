import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { adapterFor } from "../agents/index.js";
import { Conversation } from "../conversation.js";
import { newAnswer, withPick, withOther } from "../questions.js";
import { actsFor, runActs, ownWords, fits } from "../answer-run.js";

const FIX = new URL("./fixtures/", import.meta.url);
const screen = (name) => readFileSync(new URL(`screens/${name}.txt`, FIX), "utf8");
const asRecords = (text) => text.split("\n").reduce((acc, data) => {
  if (data.trim()) acc.out.push({ off: acc.off, kind: "line", data });
  acc.off += Buffer.byteLength(data) + 1;
  return acc;
}, { off: 0, out: [] }).out;
const conv = new Conversation("claude");
conv.feed(asRecords(readFileSync(new URL("claude-ask.jsonl", FIX), "utf8")));
const asks = conv.items.filter((x) => x.kind === "ask");
const askFor = (text) => asks.find((a) => a.questions[0]?.text === text);
const ask = askFor("Which colour do you prefer?");
const askMulti = askFor("Which fruits do you like?");
const ask3 = askFor("Pick a size?");
const ad = adapterFor("claude");
const asStillOpen = (a) => ({ ...a, closed: undefined });

const shapeStepTextRowEmpty = (cursorRow) => screen("claude-ask-other").replace("❯ 3. triangle", "  3. Type something.")
  .replace(["  1. Circle", "  2. Square", "  3. Type something."][cursorRow], (l) => `❯${l.slice(1)}`);
const TOPPINGS_STEP = ["←  ☒ Size  ☒ Shape  ☐ Toppings  ✔ Submit  →", "", "Pick toppings?", "", "❯ 1. [ ] Cheese", "         melty",
  "  2. [ ] Olives", "         salty", "  3. [ ] Type something", "     Submit"];
function toppingsStep(ticked = [false, false]) {
  const s = screen("claude-ask-steps"), rule = s.split("\n").find((l) => /^─{10,}$/.test(l));
  const head = s.slice(0, s.indexOf(rule) + rule.length);
  const body = TOPPINGS_STEP.map((l) => l.replace(/^(.) (\d)\. \[ \]/, (m, c, n) => `${c} ${n}. [${ticked[n - 1] ? "✔" : " "}]`));
  return [head, ...body, rule, "  4. Chat about this", "", "Enter to select · Tab/Arrow keys to navigate · Esc to cancel", ""].join("\n");
}

const OUR_ANSWERS = ["Medium", "Triangle Big", "Cheese"];
const reviewOfOurAnswers = screen("claude-ask-review").replace('<hc from="t7r">Triangle Big</hc>', "Triangle Big").replace("Cheese, ham", "Cheese");

function terminalShowing(screens, { type = true, fail = false } = {}) {
  const io = { reads: 0, keysSent: [], typed: [] };
  io.read = async () => screens[Math.min(io.reads++, screens.length - 1)];
  io.keys = async (list) => { if (fail) throw new Error("hc"); io.keysSent.push(list); };
  if (type) io.type = async (text) => { io.typed.push(text); };
  return io;
}

test("a key is sent only after a read that matches", async () => {
  const io = terminalShowing([screen("claude-ask-single")]);
  const r = await runActs(io, ad, ask, [{ type: "pick", index: 1 }]);
  assert.equal(io.reads, 1); assert.equal(r.sent.length, 1); assert.equal(r.stopped, null);
});
test("a dialog that changed sends nothing more", async () => {
  const io = terminalShowing([screen("claude-ask-steps"), screen("claude-permission")]);
  const r = await runActs(io, ad, ask3, [{ type: "pick", index: 0 }, { type: "next" }]);
  assert.equal(r.sent.length, 1); assert.equal(r.stopped, 1);
});
test("an unreadable screen sends nothing", async () => {
  const r = await runActs(terminalShowing([null]), ad, ask, [{ type: "submit" }]);
  assert.deepEqual(r, { sent: [], stopped: 0 });
});
test("a failing hc stops the run", async () => {
  const r = await runActs(terminalShowing([screen("claude-ask-single")], { fail: true }), ad, ask, [{ type: "pick", index: 1 }]);
  assert.deepEqual(r, { sent: [], stopped: 0 });
});

test("actsFor: one single-select question is its pick, an own answer the text row then the words", () => {
  assert.deepEqual(actsFor(ad, withPick(newAnswer(ask), 0, 2), ask), [{ type: "pick", step: 0, index: 2 }]);
  const own = { ...withOther(newAnswer(ask), 0, "  Deep\npurple "), own: [true] };
  assert.deepEqual(actsFor(ad, own, ask), [{ type: "other", step: 0 }, { type: "type", step: 0, text: "Deep purple" }]);
  assert.equal(actsFor(ad, newAnswer(ask), ask), null, "a form not answered became acts");
  assert.equal(actsFor(ad, { ...withOther(newAnswer(ask), 0, "teal"), own: [false] }, ask), null, "words left from an own answer given up (own off) became an answer");
});
test("actsFor: a multi-select is a tick per option, as wanted, then to the review and its confirm", () => {
  const st = withPick(withPick(newAnswer(askMulti), 0, 0), 0, 2);
  assert.deepEqual(actsFor(ad, st, askMulti), [
    { type: "tick", step: 0, index: 0, on: true }, { type: "tick", step: 0, index: 1, on: false }, { type: "tick", step: 0, index: 2, on: true },
    { type: "submit", step: 0, want: [0, 2] }, { type: "confirm", step: 0, answers: ["Apple, Cherry"] }]);
});
test("actsFor: an own answer in a multi-select is not typed from the chat, as what Enter does on its text row was not recorded", () => {
  const st = withPick(withPick(newAnswer(askMulti), 0, 0), 0, 2);
  assert.equal(actsFor(ad, { ...withOther(st, 0, "kiwi"), own: [true] }, askMulti), null);
});
test("actsFor: three questions: single picks advance by themselves, the last step's ticks, the review", () => {
  let st = withPick(newAnswer(ask3), 0, 1);
  st = { ...withOther(st, 1, "Triangle Big"), own: [false, true, false] };
  st = withPick(st, 2, 0);
  assert.deepEqual(actsFor(ad, st, ask3), [
    { type: "pick", step: 0, index: 1 }, { type: "other", step: 1 }, { type: "type", step: 1, text: "Triangle Big" },
    { type: "tick", step: 2, index: 0, on: true }, { type: "tick", step: 2, index: 1, on: false },
    { type: "submit", step: 2, want: [0] }, { type: "confirm", step: 2, answers: ["Medium", "Triangle Big", "Cheese"] }]);
});
test("ownWords: one line, trimmed, not empty, at most 500 characters", () => {
  assert.equal(ownWords(" a\n\nb  "), "a b");
  assert.equal(ownWords(" \n "), null);
  assert.equal(ownWords("x".repeat(500)), "x".repeat(500));
  assert.equal(ownWords("x".repeat(501)), null);
});

test("three questions answered: every act re-planned from its own read", async () => {
  const io = terminalShowing([screen("claude-ask-steps"), shapeStepTextRowEmpty(0), shapeStepTextRowEmpty(2), toppingsStep(), toppingsStep([true, false]), toppingsStep([true, false]), reviewOfOurAnswers]);
  let st = withPick(newAnswer(ask3), 0, 1);
  st = { ...withOther(st, 1, "Triangle Big"), own: [false, true, false] };
  st = withPick(st, 2, 0);
  const r = await runActs(io, ad, ask3, actsFor(ad, st, ask3));
  assert.equal(r.stopped, null);
  assert.equal(io.reads, 7);
  assert.deepEqual(io.keysSent, [["2"], ["down", "down"], ["1"], ["tab"], ["enter"]]);
  assert.deepEqual(io.typed, ["Triangle Big"]);
});
test("the words are typed only into the matched dialog's empty text row", async () => {
  const typed = [{ type: "type", step: 1, text: "Triangle Big" }];
  for (const s of [shapeStepTextRowEmpty(0), screen("claude-ask-other"), screen("claude-permission"), null]) {
    const io = terminalShowing([s]);
    assert.deepEqual(await runActs(io, ad, ask3, typed), { sent: [], stopped: 0 });
    assert.deepEqual(io.typed, []);
  }
  assert.deepEqual(await runActs(terminalShowing([shapeStepTextRowEmpty(2)], { type: false }), ad, ask3, typed), { sent: [], stopped: 0 }, "something was sent with no way to type");
  const io = terminalShowing([shapeStepTextRowEmpty(2)]);
  assert.equal((await runActs(io, ad, ask3, typed)).stopped, null);
  assert.deepEqual(io.typed, ["Triangle Big"]);
});
test("a tick already as wanted presses nothing", async () => {
  const io = terminalShowing([toppingsStep([true, false])]);
  const r = await runActs(io, ad, ask3, [{ type: "tick", step: 2, index: 0, on: true }, { type: "tick", step: 2, index: 1, on: false }]);
  assert.deepEqual(r, { sent: [], stopped: null });
  assert.equal(io.reads, 2);
});
test("the review not reached: the confirm sends no second tab", async () => {
  const io = terminalShowing([toppingsStep([true, false]), toppingsStep([true, false])]);
  const r = await runActs(io, ad, ask3, [{ type: "submit", step: 2, want: [0] }, { type: "confirm", step: 2, answers: OUR_ANSWERS }]);
  assert.deepEqual(r, { sent: [["tab"]], stopped: 1 });
});
test("to the review only from the last step, the confirm only on the review", async () => {
  assert.deepEqual(await runActs(terminalShowing([screen("claude-ask-review")]), ad, ask3, [{ type: "submit", step: 2, want: [0] }]), { sent: [], stopped: 0 });
  assert.deepEqual(await runActs(terminalShowing([reviewOfOurAnswers]), ad, ask3, [{ type: "confirm", step: 2, answers: OUR_ANSWERS }]), { sent: [["enter"]], stopped: null });
});
test("one multi-select question: ticks, Tab to the review, Enter", async () => {
  const st = withPick(newAnswer(askMulti), 0, 1);
  const multi = screen("claude-ask-multi"), ticked = multi.replace("  2. [ ] Banana", "  2. [✔] Banana");
  const review = screen("claude-ask-review").replace(/ ● Pick a size\?[\s\S]*?(?=\nReady)/, " ● Which fruits do you like?\n   → Banana\n")
    .replace("☒ Size  ☒ Shape  ☒ Toppings", "☒ Fruits");
  const io = terminalShowing([multi, multi, ticked, ticked, review]);
  const r = await runActs(io, ad, askMulti, actsFor(ad, st, askMulti));
  assert.deepEqual(r, { sent: [["2"], ["tab"], ["enter"]], stopped: null });
});

test("fits: the dialog of the ask, at its first step, nothing else", () => {
  assert.equal(fits(ad, screen("claude-ask-single"), ask), true);
  assert.equal(fits(ad, screen("claude-ask-steps"), ask3), true);
  assert.equal(fits(ad, screen("claude-ask-other"), ask3), false);
  assert.equal(fits(ad, screen("claude-ask-review"), ask3), false);
  assert.equal(fits(ad, screen("claude-ask-single"), ask3), false);
  assert.equal(fits(ad, screen("claude-permission"), ask), false);
  assert.equal(fits(ad, null, ask), false);
  assert.equal(fits(ad, screen("claude-ask-single"), { ...ask, questions: [] }), false);
  assert.equal(fits({}, screen("claude-ask-single"), ask), false);
});

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { answerKey } = await import("../chat/answer.js");
const { answering } = await import("../chat/shared.js");

function chatOn(status, over = {}) {
  const c = Object.create(Chat.prototype);
  let value = "";
  const box = { value: () => value, set_value(v) { value = v; }, set_rows() {}, focus() {} };
  Object.assign(c, { tk: uiOf(null), conv: { items: [asStillOpen(ask3)] }, addr: "t1", kind: "claude", phase: "ready", box, files: [], ans: null, ...over });
  c.status = () => status;
  c.sizeBox = () => {};
  return c;
}
const cx = () => { const out = { notified: 0, spawned: [] }; out.notify = () => { out.notified++; }; out.spawn = (fn) => { out.spawned.push(fn(out)); }; out.sleep = async () => {}; out.stop_propagation = () => {}; return out; };
const settle = async (x) => { await Promise.all(x.spawned); };
const key = (k, m = {}) => ({ key: k, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...m } });

test("answerTick: a matching screen opens the form, keeps the choices, and stops at once when not blocked", async () => {
  const reads = [];
  state.hc = async (args) => { reads.push(args); return { code: 0, stdout: screen("claude-ask-steps") }; };
  const c = chatOn("blocked"), x = cx();
  c.answerTick(x); await settle(x);
  assert.deepEqual(reads, [["read", "t1", "--lines", "60"]]);
  assert.equal(c.ans.id, ask3.id);
  c.ans = withPick(c.ans, 0, 2);
  c.answerTick(x); await settle(x);
  assert.equal(reads.length, 1, "a second read came within a second");
  c.ansAt = 0; c.answerTick(x); await settle(x);
  assert.deepEqual(c.ans.picks[0], [2]);
  state.hc = async () => ({ code: 0, stdout: screen("claude-permission") });
  c.ansAt = 0; c.answerTick(x); await settle(x);
  assert.equal(c.ans, null, "the form stayed over another screen");
  c.ans = newAnswer(ask3);
  c.status = () => "working";
  c.answerTick(x);
  assert.equal(c.ans, null);
  state.hc = null;
});
test("answerTick: never a read while an act runs, never a throw", async () => {
  let n = 0;
  state.hc = async () => { n++; throw new Error("down"); };
  const c = chatOn("blocked", { ansBusy: true }), x = cx();
  c.answerTick(x); await settle(x);
  assert.equal(n, 0);
  c.ansBusy = false; c.answerTick(x); await settle(x);
  assert.equal(n, 1); assert.equal(c.ans, null);
  state.hc = null;
});
test("answerTick: a spawn that throws at once leaves no read under way, so the next tick reads", async () => {
  const reads = [];
  state.hc = async (args) => { reads.push(args); return { code: 0, stdout: screen("claude-ask-steps") }; };
  const c = chatOn("blocked"), x = cx();
  const spawn = x.spawn;
  x.spawn = () => { throw new Error("gone"); };
  c.answerTick(x);
  assert.equal(c.ansReading, false);
  x.spawn = spawn;
  c.ansAt = 0; c.answerTick(x); await settle(x);
  assert.equal(reads.length, 1);
  assert.equal(c.ans.id, ask3.id);
  state.hc = null;
});
test("answerAct: a stopped run leaves the note and the old row, and the form does not come back", async () => {
  const sent = [];
  state.hc = async (args) => { sent.push(args); return { code: 0, stdout: screen("claude-permission") }; };
  const c = chatOn("blocked", { ans: withPick(withPick(withPick(newAnswer(ask3), 0, 0), 1, 0), 2, 0) }), x = cx();
  c.answerAct({ type: "submit" }, x); await settle(x);
  assert.equal(sent.filter((a) => a[0] !== "read").length, 0);
  assert.equal(c.ans, null);
  assert.equal(c.ansNote.text, c.tk.text.answerLost);
  state.hc = async () => ({ code: 0, stdout: screen("claude-ask-steps") });
  c.ansAt = 0; c.answerTick(x); await settle(x);
  assert.equal(c.ans, null);
  state.hc = null;
});
test("answerAct: a one-question pick goes as its key, after a read, and the form closes", async () => {
  const calls = [];
  state.hc = async (args) => { calls.push(args); return { code: 0, stdout: screen("claude-ask-single") }; };
  const c = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: withPick(newAnswer(ask), 0, 1) }), x = cx();
  c.answerAct({ type: "pick", index: 1 }, x);
  assert.equal(c.ansBusy, true);
  c.answerAct({ type: "pick", index: 2 }, x);
  await settle(x);
  assert.deepEqual(calls, [["read", "t1", "--lines", "60"], ["keys", "t1", "2"]]);
  assert.equal(c.ans, null); assert.equal(c.ansBusy, false); assert.equal(c.ansNote ?? null, null);
  state.hc = null;
});
test("the box is the own answer's field; with it empty, digits and Enter answer the form", () => {
  const c = chatOn("blocked", { ans: newAnswer(ask3) }), x = cx();
  const s = { list: [] };
  assert.equal(answerKey(c, s, key("2"), x), true);
  assert.deepEqual(c.ans.picks[0], [1]);
  assert.equal(answerKey(c, s, key("2", { platform: true }), x), false);
  assert.equal(answerKey(c, s, key("enter"), x), true);
  assert.equal(c.ans.step, 1);
  assert.equal(answerKey(c, s, key("3"), x), true);
  assert.equal(c.ans.own[1], true);
  c.box.set_value("Triangle Big");
  assert.equal(answerKey(c, s, key("enter"), x), true);
  assert.equal(c.ans.other[1], "Triangle Big");
  assert.equal(c.box.value(), "");
  c.ans = { ...c.ans, own: [false, false, false] };
  c.box.set_value("hello");
  assert.equal(answerKey(c, s, key("enter"), x), false, "the form took Enter from a box with words while the own answer is not chosen");
  assert.equal(answerKey(c, s, key("1"), x), false, "the form took a digit from a box with words while the own answer is not chosen");
  c.box.set_value("");
  assert.equal(answerKey(c, { list: [{ name: "x" }] }, key("1"), x), false, "the form took a digit while the \"/\" list is open");
  c.ans = { ...c.ans, folded: true };
  assert.equal(answerKey(c, s, key("1"), x), false, "a folded form took a digit");
  const free = chatOn("free", { ans: newAnswer(ask3) });
  assert.equal(answerKey(free, s, key("1"), x), false, "the form took a digit while the agent is not blocked");
});
test("one single-select question, an own answer: arrows to the text row, then the words (Enter answers it)", async () => {
  const st = withOther(newAnswer(ask), 0, "Deep purple");
  const there = screen("claude-ask-single").replace("❯ 1. Red", "  1. Red").replace("  4. Type something.", "❯ 4. Type something.");
  const io = terminalShowing([screen("claude-ask-single"), there]);
  const r = await runActs(io, ad, ask, actsFor(ad, st, ask));
  assert.deepEqual(r, { sent: [["down", "down", "down"], ["type", "Deep purple"]], stopped: null });
  assert.deepEqual(io.typed, ["Deep purple"]);
});

test("a review whose answers are not the form's gets no Enter; ticks that differ get no Tab", async () => {
  let st = withPick(newAnswer(ask3), 0, 1);
  st = withOther(st, 1, "Triangle Big");
  st = withPick(st, 2, 0);
  const acts = actsFor(ad, st, ask3);
  const io = terminalShowing([screen("claude-ask-steps"), shapeStepTextRowEmpty(0), shapeStepTextRowEmpty(2), toppingsStep(), toppingsStep([true, false]), toppingsStep([true, false]), screen("claude-ask-review")]);
  const r = await runActs(io, ad, ask3, acts);
  assert.deepEqual([r.stopped, r.sent.at(-1)], [6, ["tab"]]);
  const tab = await runActs(terminalShowing([toppingsStep([true, true])]), ad, ask3, [{ type: "submit", step: 2, want: [0] }]);
  assert.deepEqual(tab, { sent: [], stopped: 0 });
});
test("a ticked own answer in the terminal: no form and no keys", async () => {
  const ham = screen("claude-ask-multi").replace("  4. [ ] Type something", "  4. [✔] ham");
  assert.equal(fits(ad, ham, askMulti), false);
  const r = await runActs(terminalShowing([ham]), ad, askMulti, actsFor(ad, withPick(newAnswer(askMulti), 0, 1), askMulti));
  assert.deepEqual(r, { sent: [], stopped: 0 });
});
test("own words that the agent's box would run as a command should the dialog close between the read and the words, or that hold control characters, are not typed", () => {
  assert.equal(ownWords("/clear"), null);
  assert.equal(ownWords("  !rm -rf x"), null);
  assert.equal(ownWords("a\u0007b"), null);
  assert.equal(ownWords("a\u001b[2Jb"), null);
  assert.equal(ownWords("a\tb\r\nc"), "a b c");
  assert.equal(ownWords("use /tmp"), "use /tmp");
});
test("a stale screen after a middle single-select pick: no second digit", async () => {
  const io = terminalShowing([screen("claude-ask-steps"), screen("claude-ask-steps")]);
  const r = await runActs(io, ad, ask3, [{ type: "pick", step: 0, index: 1 }, { type: "pick", step: 1, index: 0 }]);
  assert.deepEqual(r, { sent: [["2"]], stopped: 1 });
});

const later = () => { const out = cx(); out.spawn = (fn) => { out.held = fn; }; out.go = () => out.held(out); return out; };
test("a spawn that throws leaves no run held", () => {
  state.hc = async () => ({ code: 0, stdout: screen("claude-ask-single") });
  const c = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: withPick(newAnswer(ask), 0, 1) }), x = cx();
  x.spawn = () => { throw new Error("gone"); };
  c.answerAct({ type: "submit" }, x);
  assert.equal(c.ansBusy, false);
  assert.equal(answering.has("t1"), false);
  state.hc = null;
});
test("one run per terminal, whichever copy of the chat starts it", async () => {
  const calls = [];
  state.hc = async (args) => { calls.push(args); return { code: 0, stdout: screen("claude-ask-single") }; };
  const one = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: withPick(newAnswer(ask), 0, 1) });
  const two = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: withPick(newAnswer(ask), 0, 2) });
  const x1 = later(), x2 = later();
  one.answerAct({ type: "submit" }, x1);
  two.answerAct({ type: "submit" }, x2);
  assert.equal(x2.held, undefined);
  await x1.go();
  assert.deepEqual(calls.filter((a) => a[0] === "keys"), [["keys", "t1", "2"]]);
  assert.equal(answering.has("t1"), false);
  state.hc = null;
});
test("reads do not overlap", async () => {
  let n = 0, release;
  state.hc = () => { n++; return new Promise((r) => { release = () => r({ code: 0, stdout: screen("claude-ask-steps") }); }); };
  const c = chatOn("blocked"), x = cx();
  c.answerTick(x);
  c.ansAt = 0; c.answerTick(x);
  assert.equal(n, 1);
  release(); await settle(x);
  c.ansAt = 0; c.answerTick(x);
  assert.equal(n, 2);
  release(); await settle(x);
  state.hc = null;
});
test("digits only choose, unknown digits are typed, Enter answers; folded keeps the box's words", () => {
  const c = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: newAnswer(ask) }), x = cx();
  let acted = 0;
  c.answerAct = () => { acted++; };
  const s = { list: [] };
  c.enterAt = 0;
  assert.equal(answerKey(c, s, key("2"), x), true);
  assert.deepEqual([c.ans.picks[0], acted, c.enterAt], [[1], 0, 0]);
  assert.equal(answerKey(c, s, key("9"), x), false);
  assert.equal(answerKey(c, s, key("enter"), x), true);
  assert.equal(acted, 1);
  c.ans = { ...withOther(newAnswer(ask), 0, ""), own: [true], folded: true };
  c.box.set_value("my words");
  assert.equal(answerKey(c, s, key("enter"), x), false);
  assert.equal(c.box.value(), "my words");
});
test("another agent shown: the note, the refusal and the form go; a run ending later leaves no note", async () => {
  state.hc = async () => ({ code: 0, stdout: screen("claude-ask-single") });
  const c = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: withPick(newAnswer(ask), 0, 1) }), x = later();
  c.answerAct({ type: "submit" }, x);
  c.addr = "t2";
  await x.go();
  assert.equal(c.ansNote ?? null, null);
  const d = chatOn("blocked", { ansNote: { text: "x", until: Date.now() + 9999 }, ansOff: "z", ans: newAnswer(ask3) });
  d.answerTick(cx());
  d.addr = "t9";
  d.answerTick(cx());
  assert.deepEqual([d.ansNote, d.ansOff, d.ans], [null, null, null]);
  state.hc = null;
});
test("an own answer in a multi-select: the needs-you note, not «the question changed»", () => {
  const multi = { ...asStillOpen(askMulti) };
  const c = chatOn("blocked", { conv: { items: [multi] }, ans: withOther(withPick(newAnswer(askMulti), 0, 0), 0, "kiwi") });
  c.answerAct({ type: "submit" }, cx());
  assert.equal(c.ansNote.text, c.tk.text.needsYou);
});

test("actsFor: how the dialog moves is the adapter's questions.flow; no flow, no acts", () => {
  const st = withPick(newAnswer(ask), 0, 2);
  assert.equal(typeof ad.questions.flow, "object");
  assert.equal(actsFor({ questions: { ...ad.questions, flow: undefined } }, st, ask), null);
  assert.equal(actsFor(null, st, ask), null);
  const staysReviewsJoinsWithPlus = { questions: { ...ad.questions, flow: { advances: () => false, reviews: () => true, join: (l) => l.join(" + ") } } };
  assert.deepEqual(actsFor(staysReviewsJoinsWithPlus, st, ask), [{ type: "pick", step: 0, index: 2 }, { type: "submit", step: 0, want: [2] },
    { type: "confirm", step: 0, answers: ["Blue"] }]);
  const multi = withPick(withPick(newAnswer(askMulti), 0, 0), 0, 2);
  assert.deepEqual(actsFor(staysReviewsJoinsWithPlus, multi, askMulti).at(-1), { type: "confirm", step: 0, answers: ["Apple + Cherry"] });
});

test("actsFor: without a review the last step's pick must answer the dialog by itself, else nothing is sent", () => {
  const st = withPick(newAnswer(ask), 0, 2);
  const flow = (advances) => ({ questions: { ...ad.questions, flow: { advances: () => advances, reviews: () => false, join: (l) => l.join(", ") } } });
  assert.deepEqual(actsFor(flow(true), st, ask), [{ type: "pick", step: 0, index: 2 }]);
  assert.equal(actsFor(flow(false), st, ask), null);
});
const cutShortByHerdr = () => { throw new Error("`herdr.hc`: hc took longer than 30 s and was stopped"); };
function answeringOne(onKeys) {
  const calls = [];
  let shown = screen("claude-ask-single");
  state.hc = async (args) => {
    calls.push(args);
    return args[0] === "read" ? { code: 0, stdout: shown } : onKeys(calls.filter((a) => a[0] === "keys").length, (next) => { shown = next; });
  };
  const c = chatOn("blocked", { conv: { items: [asStillOpen(ask)] }, ans: withPick(newAnswer(ask), 0, 1) });
  return { c, keys: () => calls.filter((a) => a[0] === "keys") };
}
test("an answer's key cut short that did reach the dialog is not pressed again", async () => {
  const s = answeringOne((_n, show) => { show(screen("claude-empty")); return cutShortByHerdr(); }), x = cx();
  s.c.answerAct({ type: "pick", index: 1 }, x); await settle(x);
  assert.equal(s.keys().length, 1);
  assert.deepEqual([s.c.ans, s.c.ansNote ?? null], [null, null]);
  state.hc = null;
});
test("an answer's key cut short with the dialog unchanged is pressed once more; cut short again, the note says the computer is busy", async () => {
  const x = cx();
  const once = answeringOne((n) => (n === 1 ? cutShortByHerdr() : { code: 0, stdout: "" }));
  once.c.answerAct({ type: "pick", index: 1 }, x); await settle(x);
  assert.equal(once.keys().length, 2);
  assert.equal(once.c.ansNote ?? null, null);
  const never = answeringOne(cutShortByHerdr);
  never.c.answerAct({ type: "pick", index: 1 }, x); await settle(x);
  assert.equal(never.keys().length, 2);
  assert.equal(never.c.ansNote.text, never.c.tk.text.answerUnsure);
  state.hc = null;
});
test("a screen that did not answer in time leaves the open form as it is", async () => {
  const c = chatOn("blocked", { ansAddr: "t1", ans: withPick(newAnswer(ask3), 0, 0) }), kept = c.ans, x = cx();
  state.hc = async () => cutShortByHerdr();
  c.answerTick(x); await settle(x);
  assert.equal(c.ans, kept);
  state.hc = null;
});
