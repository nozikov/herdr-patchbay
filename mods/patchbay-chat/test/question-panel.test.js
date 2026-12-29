import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adapterFor } from "../agents/index.js";
import { matches, plan, newAnswer, withPick, withOther } from "../questions.js";
import { actsFor, runActs, fits } from "../answer-run.js";

const FIX = new URL("./fixtures/screens/", import.meta.url);
const screen = (name) => readFileSync(new URL(`claude-panel-${name}.txt`, FIX), "utf8");
const ad = adapterFor("claude");
const read = (name) => ad.questions.read(screen(name));

const asked = (id, ...questions) => ({ id, questions });
const q = (text, header, labels, multi = false) => ({ text, header, multi, options: labels.map((label) => ({ label })) });
const colour = asked("colour", q("Which colour do you prefer?", "Colour", ["Red", "Green", "Blue"]));
const fruits = asked("fruits", q("Which fruits do you like?", "Fruits", ["Apple", "Banana", "Cherry"], true));
const size = q("Pick a size?", "Size", ["Small", "Medium", "Large"]);
const shape = q("Pick a shape?", "Shape", ["Circle", "Square"]);
const toppings = q("Pick toppings?", "Toppings", ["Cheese", "Olives"], true);
const three = asked("three", size, shape, toppings);
const cache = asked("cache", q("Which of these approaches should the cache layer of the session store use when the database is slow to answer and the queue keeps growing without any limit at all?",
  "Cache", ["Use Redis with a write-behind queue and a bounded retry budget per key", "Keep everything in process memory", "Write straight through to the database", "Do not cache"]));
const OWN = "Something entirely different, namely a very long answer of my own that cannot possibly fit on one line of this narrow terminal window at all";
const persistence = asked("persistence", q("Which persistence technology should the new lending service rely on?", "Persistence layer", ["PostgreSQL with logical replication enabled and a read replica", "Oracle"]),
  q("Pick toppings?", "Toppings", ["Cheese from a small farm in the mountains", "Olives marinated with herbs and lemon"], true));

test("each recorded dialog is read and matches its question only", () => {
  for (const [name, ask, step] of [["single", colour, 0], ["multi", fruits, 0], ["steps", three, 0], ["step2", three, 1], ["multi-step", three, 2],
    ["wrapped", cache, 0], ["low", cache, 0], ["low-bottom", cache, 0], ["tiny", cache, 0], ["narrow", persistence, 0]]) {
    const d = read(name);
    assert.ok(d, name);
    ask.questions.forEach((question, i) => assert.equal(matches(d, question), i === step, `${name} against question ${i}`));
  }
});

test("a tab bar broken over two lines is still one row of tabs", () => {
  assert.deepEqual([read("tabs-wrapped").steps, read("tabs-wrapped").submits, read("tabs-wrapped").untouched], [4, true, true]);
});

test("the form opens only on an untouched dialog at its first question", () => {
  assert.equal(fits(ad, screen("single"), colour), true);
  assert.equal(fits(ad, screen("multi"), fruits), true);
  assert.equal(fits(ad, screen("steps"), three), true);
  assert.equal(fits(ad, screen("tiny"), cache), true);
  assert.equal(fits(ad, screen("revisit"), persistence), false);
  assert.equal(fits(ad, screen("step2"), three), false);
});

test("a digit picks, a list cut by a low window included; the own answer's row is reached by arrows", () => {
  assert.deepEqual(plan(ad, screen("single"), colour, 0, { type: "pick", index: 2 }), ["3"]);
  assert.deepEqual(plan(ad, screen("tiny"), cache, 0, { type: "pick", index: 3 }), ["4"]);
  assert.deepEqual(plan(ad, screen("single"), colour, 0, { type: "other" }), ["down", "down", "down"]);
  assert.deepEqual(plan(ad, screen("own"), three, 1, { type: "other" }), ["ctrl+u"]);
});

test("a choice of several with hidden options is left to the terminal", () => {
  assert.equal(fits(ad, screen("multi-tiny"), fruits), false);
  assert.equal(plan(ad, screen("multi-tiny"), fruits, 0, { type: "tick", index: 1, on: true }), null);
  assert.equal(fits(ad, screen("multi-low-submit"), fruits), false);
});

test("one choice of several is sent by its Submit row, never before the ticks are the wanted ones", () => {
  assert.deepEqual(plan(ad, screen("multi"), fruits, 0, { type: "submit", want: [] }), ["down", "down", "down", "down"]);
  assert.equal(plan(ad, screen("multi"), fruits, 0, { type: "submit", want: [1] }), null);
  assert.deepEqual(plan(ad, screen("multi-onsubmit"), fruits, 0, { type: "submit", want: [] }), ["enter"]);
  assert.deepEqual(plan(ad, screen("multi-low-submit"), fruits, 0, { type: "submit", want: [] }), ["enter"]);
});

test("a choice of several among other questions goes on by Tab", () => {
  assert.deepEqual(plan(ad, screen("multi-tick"), three, 2, { type: "submit", want: [0] }), ["tab"]);
  assert.equal(plan(ad, screen("multi-tick"), three, 2, { type: "submit", want: [1] }), null);
  assert.equal(plan(ad, screen("multi-next"), three, 2, { type: "submit", want: [0] }), null, "the owner's own words are on the screen");
});

test("the review is sent only when its headers and answers are the form's", () => {
  const send = (name, ask, answers) => plan(ad, screen(name), ask, ask.questions.length - 1, { type: "submit", answers });
  assert.deepEqual(send("review", three, ["Medium", "triangle", "Cheese"]), ["enter"]);
  assert.equal(send("review", three, ["Medium", "triangle", "Olives"]), null);
  assert.equal(send("review", asked("other", size, shape, { ...toppings, header: "Sauces" }), ["Medium", "triangle", "Cheese"]), null);
  assert.deepEqual(send("review-wrapped", persistence, [OWN, "Cheese from a small farm in the mountains"]), ["enter"]);
  assert.equal(send("review-unanswered", persistence, [OWN, "Cheese from a small farm in the mountains"]), null);
});

test("no keys for a screen whose footer or frame is not the dialog's", () => {
  const text = screen("single");
  assert.equal(ad.questions.read(text.replace("esc to cancel", "esc to cancel · n to add notes ·")), null);
  assert.equal(ad.questions.read(text.replace("  ↑/↓ to navigate · enter to select · esc to cancel", "")), null);
  assert.equal(ad.questions.read(text.replace("  Ask · Colour", "  Colour")), null);
  assert.equal(ad.questions.read(`${text}\n❯ typed below the dialog`), null);
});

function terminalShowing(...names) {
  const io = { reads: 0, keysSent: [] };
  io.read = async () => screen(names[Math.min(io.reads++, names.length - 1)]);
  io.keys = async (list) => { io.keysSent.push(list); };
  io.type = async (words) => { io.keysSent.push(["type", words]); };
  return io;
}

test("one choice of several is answered once: ticks, the Submit row, one Enter and nothing after", async () => {
  const st = withPick(newAnswer(fruits), 0, 1);
  const ticked = (name, ...from) => from.reduce((s, label) => s.replace(`[ ] ${label}`, `[✔] ${label}`), screen(name));
  const screens = [screen("multi"), screen("multi"), ticked("multi", "Banana"), ticked("multi", "Banana"), ticked("multi-onsubmit", "Banana")];
  const io = { reads: 0, keysSent: [] };
  io.read = async () => screens[Math.min(io.reads++, screens.length - 1)];
  io.keys = async (list) => { io.keysSent.push(list); };
  const r = await runActs(io, ad, fruits, actsFor(ad, st, fruits));
  assert.equal(r.stopped, null);
  assert.deepEqual(io.keysSent, [["2"], ["down", "down", "down", "down"], ["enter"]]);
});

test("a Submit row the cursor did not reach gets no Enter", async () => {
  const io = terminalShowing("multi");
  const r = await runActs(io, ad, fruits, [{ type: "submit", step: 0, want: [] }]);
  assert.equal(r.stopped, 0);
  assert.equal(io.keysSent.some((k) => k.includes("enter")), false);
});

test("an own answer: the arrows, then the words, when the row is empty under the cursor", async () => {
  const st = { ...withOther(newAnswer(colour), 0, "teal"), own: [true] };
  const onRow = screen("single").replace("❯ 1. Red", "  1. Red").replace("  4. Type something else", "❯ 4. Type something else");
  const screens = [screen("single"), onRow];
  const io = { reads: 0, sent: [] };
  io.read = async () => screens[Math.min(io.reads++, screens.length - 1)];
  io.keys = async (list) => { io.sent.push(list); };
  io.type = async (words) => { io.sent.push(["type", words]); };
  const r = await runActs(io, ad, colour, actsFor(ad, st, colour));
  assert.equal(r.stopped, null);
  assert.deepEqual(io.sent, [["down", "down", "down"], ["type", "teal"]]);
});
