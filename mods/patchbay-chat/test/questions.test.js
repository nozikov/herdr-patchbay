import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adapterFor } from "../agents/index.js";
import { Conversation } from "../conversation.js";
import { norm, matches, plan, newAnswer, withPick, withOther, ready, answered } from "../questions.js";

const FIX = new URL("./fixtures/", import.meta.url);
const screen = (name) => readFileSync(new URL(`screens/${name}.txt`, FIX), "utf8");
const jRecordsAtByteOffsets = (text) => text.split("\n").reduce((acc, data) => {
  if (data.trim()) acc.out.push({ off: acc.off, kind: "line", data });
  acc.off += Buffer.byteLength(data) + 1;
  return acc;
}, { off: 0, out: [] }).out;
const conv = new Conversation("claude");
conv.feed(jRecordsAtByteOffsets(readFileSync(new URL("claude-ask.jsonl", FIX), "utf8")));
const asks = conv.items.filter((x) => x.kind === "ask");
const askFor = (text) => asks.find((a) => a.questions[0]?.text === text);
const ask = askFor("Which colour do you prefer?");
const askMulti = askFor("Which fruits do you like?");
const ask3 = askFor("Pick a size?");
const ad = adapterFor("claude");
const RECORDED_REVIEW_AS_SHOWN = ["Medium", "<hc from=\"t7r\">Triangle Big</hc>", "Cheese, ham"];

test("the recorded dialogs are read", () => {
  const d = ad.questions.read(screen("claude-ask-single"));
  assert.equal(matches(d, ask.questions[0]), true);
  assert.equal(ad.questions.read(screen("claude-permission")), null);
  assert.equal(ad.questions.read(screen("claude-empty")), null);
  assert.equal(ad.questions.read(screen("claude-ask-multi")).multi, true);
});
test("no keys for another question, another step, or an unread screen", () => {
  const other = { ...ask, questions: [{ ...ask.questions[0], text: "Something else entirely?" }] };
  assert.equal(plan(ad, screen("claude-ask-single"), other, 0, { type: "pick", index: 0 }), null);
  assert.equal(plan(ad, screen("claude-ask-steps"), ask3, 2, { type: "pick", index: 0 }), null);
  assert.equal(plan(ad, null, ask, 0, { type: "pick", index: 0 }), null);
  assert.equal(plan(ad, screen("claude-permission"), ask, 0, { type: "submit" }), null);
});
test("two options that start alike never match, as a clipped screen cannot tell them apart", () => {
  const q = { text: "Pick", header: "", multi: false, options: [{ label: "Use the first approach with caching" }, { label: "Use the first approach with caching and a queue" }] };
  assert.equal(matches({ question: "Pick", options: ["Use the first approach with…", "Use the first approach with…"], cursor: 0, step: 0, steps: 1, multi: false, ticked: [], review: false }, q), false);
});
test("a long question or option clipped on screen matches on its first 40 or 24 characters; a difference within them does not", () => {
  const long = "Which of these approaches should the cache layer use for the session store?";
  const q = { text: long, multi: false, options: [{ label: "Redis" }, { label: "Memory" }] };
  const d = (question) => ({ question, options: ["Redis", "Memory"], cursor: 0, step: 0, steps: 1, multi: false, ticked: [false, false], review: false });
  assert.equal(matches(d(`${long.slice(0, 40)}…`), q), true);
  assert.equal(matches(d(`${long.slice(0, 39)}`), q), false);
  assert.equal(matches(d(`Which of these approaches should the DB${long.slice(39)}`), q), false);
  const option = { ...q, options: [{ label: "Use Redis with a write-behind queue" }, { label: "Memory" }] };
  assert.equal(matches({ ...d(long), options: ["Use Redis with a write-b…", "Memory"] }, option), true);
  assert.equal(matches({ ...d(long), options: ["Use Redis with a wrote-b…", "Memory"] }, option), false);
});
test("the keys for a pick are the adapter's", () => {
  assert.deepEqual(plan(ad, screen("claude-ask-single"), ask, 0, { type: "pick", index: 1 }), ad.questions.keys.pick(1, ad.questions.read(screen("claude-ask-single"))));
});

test("the dialogs' shapes: question, options without the text row, cursor, steps, ticks", () => {
  const single = ad.questions.read(screen("claude-ask-single"));
  assert.deepEqual({ ...single }, { question: "Which colour do you prefer?", options: ["Red", "Green", "Blue"], cursor: 0, step: 0, steps: 1, multi: false, ticked: [false, false, false], review: false, submits: false, typed: "", ownTicked: false, asked: [], answers: [] });
  const multi = ad.questions.read(screen("claude-ask-multi"));
  assert.deepEqual([multi.question, multi.options, multi.cursor, multi.steps, multi.ticked, multi.submits], ["Which fruits do you like?", ["Apple", "Banana", "Cherry"], 0, 1, [false, false, false], true]);
  const steps = ad.questions.read(screen("claude-ask-steps"));
  assert.deepEqual([steps.question, steps.options, steps.step, steps.steps], ["Pick a size?", ["Small", "Medium", "Large"], 0, 3]);
  const other = ad.questions.read(screen("claude-ask-other"));
  assert.deepEqual([other.question, other.options, other.cursor, other.step], ["Pick a shape?", ["Circle", "Square"], 2, 1]);
  const review = ad.questions.read(screen("claude-ask-review"));
  assert.deepEqual([review.review, review.step, review.steps, review.cursor, review.asked], [true, 3, 3, 0, ["Pick a size?", "Pick a shape?", "Pick toppings?"]]);
  assert.equal(ad.questions.read(screen("claude-interrupted")), null);
});
test("earlier questions in the scrollback are not the dialog", () => {
  assert.equal(matches(ad.questions.read(screen("claude-ask-multi")), ask.questions[0]), false);
  assert.equal(matches(ad.questions.read(screen("claude-ask-multi")), askMulti.questions[0]), true);
  assert.equal(matches(ad.questions.read(screen("claude-ask-other")), ask3.questions[1]), true);
  assert.equal(matches(ad.questions.read(screen("claude-ask-other")), askMulti.questions[0]), false);
});
test("norm drops case, spacing and a trailing (recommended)", () => {
  assert.equal(norm("  Use   Redis (Recommended) "), "use redis");
  assert.equal(norm("A\nB"), "a b");
});
test("the keys for each act", () => {
  assert.deepEqual(plan(ad, screen("claude-ask-single"), ask, 0, { type: "pick", index: 2 }), ["3"]);
  assert.deepEqual(plan(ad, screen("claude-ask-single"), ask, 0, { type: "other" }), ["down", "down", "down"]);
  assert.deepEqual(plan(ad, screen("claude-ask-multi"), askMulti, 0, { type: "toggle", index: 1 }), ["2"]);
  assert.deepEqual(plan(ad, screen("claude-ask-multi"), askMulti, 0, { type: "pick", index: 1 }), ["2"]);
  assert.deepEqual(plan(ad, screen("claude-ask-multi"), askMulti, 0, { type: "other" }), ["down", "down", "down"]);
  assert.deepEqual(plan(ad, screen("claude-ask-steps"), ask3, 0, { type: "next" }), ["tab"]);
  assert.deepEqual(plan(ad, screen("claude-ask-other"), ask3, 1, { type: "back" }), ["left"]);
  assert.deepEqual(plan(ad, screen("claude-ask-review"), ask3, 2, { type: "submit", answers: RECORDED_REVIEW_AS_SHOWN }), ["enter"]);
});
test("no keys that could land in the wrong place", () => {
  assert.equal(plan(ad, screen("claude-ask-other"), ask3, 1, { type: "pick", index: 0 }), null, "a digit went with the cursor in the typed answer's row, where it would be typed");
  assert.equal(plan(ad, screen("claude-ask-single"), ask, 0, { type: "toggle", index: 0 }), null, "a single-select dialog got a tick");
  assert.equal(plan(ad, screen("claude-ask-single"), ask, 0, { type: "pick", index: 3 }), null, "an index out of range got a key");
  assert.equal(plan(ad, screen("claude-ask-steps"), ask3, 0, { type: "submit" }), null, "a submit went before the last step");
  assert.equal(plan(ad, screen("claude-ask-single"), ask, 0, { type: "submit" }), null, "one question, with no Submit tab, got a key to a review");
  const changed = { ...ask3, questions: ask3.questions.map((q, i) => (i === 1 ? { ...q, text: "Pick a colour?" } : q)) };
  assert.equal(plan(ad, screen("claude-ask-review"), changed, 2, { type: "submit", answers: RECORDED_REVIEW_AS_SHOWN }), null, "the review of other questions was submitted");
  assert.equal(plan(ad, screen("claude-ask-review"), ask3, 2, { type: "pick", index: 0 }), null, "a pick went on the review");
  assert.equal(plan(ad, screen("claude-ask-single"), { ...ask, questions: [] }, 0, { type: "pick", index: 0 }), null, "an ask without questions got a key");
  assert.equal(matches(ad.questions.read(screen("claude-ask-single")), undefined), false);
  assert.equal(plan(ad, screen("claude-ask-single"), ask, 0, { type: "jump" }), null, "an unknown act got a key");
  assert.equal(adapterFor("codex").questions, null);
  assert.equal(plan(adapterFor("codex"), screen("claude-ask-single"), ask, 0, { type: "pick", index: 0 }), null, "an agent without the questions capability got a key");
});
test("two steps that both match the screen are ambiguous", () => {
  const twin = { ...ask, questions: [ask.questions[0], ask.questions[0]] };
  assert.equal(plan(ad, screen("claude-ask-single"), twin, 0, { type: "pick", index: 0 }), null);
});

test("the form: a single-select pick replaces, a multi-select pick toggles, ready needs every step", () => {
  let s = newAnswer(ask3);
  assert.deepEqual(s, { id: ask3.id, step: 0, picks: [[], [], []], other: ["", "", ""], own: [false, false, false], folded: false, multi: ask3.questions.map((q) => Boolean(q.multi)) });
  assert.deepEqual(s.multi, [false, false, true]);
  s = withPick(withPick(s, 0, 0), 0, 2);
  assert.deepEqual(s.picks[0], [2]);
  s = withPick(withPick(withPick(s, 2, 0), 2, 1), 2, 0);
  assert.deepEqual(s.picks[2], [1]);
  assert.equal(ready(s, ask3), false);
  s = withOther(s, 1, "triangle");
  assert.deepEqual([s.picks[1], s.other[1]], [[], "triangle"]);
  assert.equal(ready(s, ask3), true);
  assert.deepEqual(withPick(s, 1, 0).other[1], "");
  assert.equal(ready(withOther(s, 1, "  "), ask3), false);
  assert.equal(ready(newAnswer({ ...ask, questions: [] }), { ...ask, questions: [] }), false);
});

const edited = (name, ...pairs) => pairs.reduce((s, [from, to]) => s.replace(from, to), screen(name));
test("the preview dialog was never recorded: not read, no keys", () => {
  const shapedAsTheFindingsDescribeIt = edited("claude-ask-single", ["  4. Type something.\n", ""], ["  5. Chat about this", "  Chat about this"], ["↑/↓ to navigate · Esc", "↑/↓ to navigate · n to add notes · Esc"]);
  assert.equal(ad.questions.read(shapedAsTheFindingsDescribeIt), null);
  assert.equal(plan(ad, shapedAsTheFindingsDescribeIt, ask, 0, { type: "pick", index: 0 }), null);
});
test("no digit from the chat-about row", () => {
  const s = edited("claude-ask-single", ["❯ 1. Red", "  1. Red"], ["  5. Chat about this", "❯ 5. Chat about this"]);
  assert.equal(ad.questions.read(s).cursor, -1);
  assert.equal(plan(ad, s, ask, 0, { type: "pick", index: 0 }), null);
  const m = edited("claude-ask-multi", ["❯ 1. [ ] Apple", "  1. [ ] Apple"], ["  5. Chat about this", "❯ 5. Chat about this"]);
  assert.equal(plan(ad, m, askMulti, 0, { type: "toggle", index: 0 }), null);
  assert.equal(plan(ad, m, askMulti, 0, { type: "other" }), null);
});
test("an own answer starts from an empty row: typed words are cleared, an empty row needs no key", () => {
  assert.equal(ad.questions.read(screen("claude-ask-other")).typed, "triangle");
  assert.equal(ad.questions.read(screen("claude-ask-single")).typed, "");
  assert.deepEqual(plan(ad, screen("claude-ask-other"), ask3, 1, { type: "other" }), ["ctrl+u"]);
  const there = edited("claude-ask-single", ["❯ 1. Red", "  1. Red"], ["  4. Type something.", "❯ 4. Type something."]);
  assert.deepEqual(plan(ad, there, ask, 0, { type: "other" }), []);
  const away = edited("claude-ask-other", ["❯ 3. triangle", "  3. triangle"], ["  1. Circle", "❯ 1. Circle"]);
  assert.deepEqual(plan(ad, away, ask3, 1, { type: "other" }), ["down", "down", "ctrl+u"]);
});
test("clearing the own answer keeps a single-select pick", () => {
  const s = withOther(withPick(newAnswer(ask), 0, 1), 0, "");
  assert.deepEqual(s.picks[0], [1]);
  assert.deepEqual(withOther(withPick(newAnswer(ask), 0, 1), 0, "x").picks[0], []);
});
test("answered: a pick, or «Other…» chosen with words; words of an «Other…» given up are no answer", () => {
  const s = withOther(newAnswer(ask), 0, "teal");
  assert.equal(answered(s, 0), true);
  assert.equal(answered({ ...s, own: [false] }, 0), false);
  assert.equal(ready({ ...s, own: [false] }, ask), false);
  assert.equal(answered({ ...newAnswer(ask), own: [true] }, 0), false);
  assert.equal(withPick(s, 0, 1).own[0], false);
});
test("tick: an option made ticked or unticked, nothing when the screen shows it so", () => {
  const m = screen("claude-ask-multi");
  assert.deepEqual(plan(ad, m, askMulti, 0, { type: "tick", index: 1, on: true }), ["2"]);
  assert.deepEqual(plan(ad, m, askMulti, 0, { type: "tick", index: 1, on: false }), []);
  assert.deepEqual(plan(ad, m.replace("[ ] Banana", "[✔] Banana"), askMulti, 0, { type: "tick", index: 1, on: false }), ["2"]);
  assert.equal(plan(ad, screen("claude-ask-single"), ask, 0, { type: "tick", index: 1, on: true }), null);
});

test("the review's answers are read per question; a wrapped or missing one reads as null", () => {
  assert.deepEqual(ad.questions.read(screen("claude-ask-review")).answers, RECORDED_REVIEW_AS_SHOWN);
  const wrapped = edited("claude-ask-review", ["   → Medium", "   → Medium\n     and more"]);
  assert.deepEqual(ad.questions.read(wrapped).answers, [null, RECORDED_REVIEW_AS_SHOWN[1], RECORDED_REVIEW_AS_SHOWN[2]]);
});
test("the review's Enter only when its answers are the form's", () => {
  const r = screen("claude-ask-review");
  assert.equal(plan(ad, r, ask3, 2, { type: "submit" }), null);
  assert.equal(plan(ad, r, ask3, 2, { type: "submit", answers: ["Medium", "Triangle Big", "Cheese"] }), null);
  assert.equal(plan(ad, r, ask3, 2, { type: "submit", answers: RECORDED_REVIEW_AS_SHOWN.slice(0, 2) }), null);
  const wrapped = edited("claude-ask-review", ["   → Medium", "   → Medium\n     and more"]);
  assert.equal(plan(ad, wrapped, ask3, 2, { type: "submit", answers: RECORDED_REVIEW_AS_SHOWN }), null);
});
test("a multi-select whose text row holds words or is ticked: no keys at all", () => {
  const ham = edited("claude-ask-multi", ["  4. [ ] Type something", "  4. [✔] ham"]);
  assert.equal(ad.questions.read(ham).ownTicked, true);
  for (const act of [{ type: "tick", index: 1, on: true }, { type: "toggle", index: 1 }, { type: "submit", want: [] }]) {
    assert.equal(plan(ad, ham, askMulti, 0, act), null);
  }
  assert.equal(plan(ad, edited("claude-ask-multi", ["  4. [ ] Type something", "  4. [ ] ham"]), askMulti, 0, { type: "tick", index: 1, on: true }), null);
  assert.equal(plan(ad, edited("claude-ask-multi", ["  4. [ ] Type something", "  4. [✔] Type something"]), askMulti, 0, { type: "tick", index: 1, on: true }), null);
});
test("Tab from a multi-select step only when its ticks are exactly the wanted ones", () => {
  const m = edited("claude-ask-multi", ["  2. [ ] Banana", "  2. [✔] Banana"]);
  assert.deepEqual(plan(ad, m, askMulti, 0, { type: "submit", want: [1] }), ["tab"]);
  assert.equal(plan(ad, m, askMulti, 0, { type: "submit", want: [0, 1] }), null);
  assert.equal(plan(ad, m, askMulti, 0, { type: "submit", want: [] }), null);
  assert.equal(plan(ad, m, askMulti, 0, { type: "submit" }), null);
});

test("a question too long for one line is read without the bar Claude Code draws beside it", () => {
  const d = ad.questions.read(screen("claude-ask-wrapped"));
  assert.equal(d.question.includes("│"), false);
  assert.equal(d.question.startsWith("Какую константу зала выдачи"), true);
  assert.equal(d.question.endsWith("читателя при сохранении в базу."), true);
  assert.deepEqual(d.options, ["RD", "CH", "MU"]);
  assert.equal(d.steps, 2);
});
