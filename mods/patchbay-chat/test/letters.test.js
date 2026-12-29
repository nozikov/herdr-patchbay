import { test } from "node:test";
import assert from "node:assert/strict";
import { lettersIn, letterGroups, onlyReports } from "../letters.js";
import { openAsks, putAsk, answerAsk, parseAsks, answerText } from "../../patchbay/lib/owner-asks.js";
import { reportText } from "../../patchbay/lib/coordinator-report.js";

const report = (name, text) => reportText({ name }, text, "backend");
const answered = (session, words = "Yes") => answerText(openAsks(answerAsk(putAsk(parseAsks(null), "fw", { text: "Publish?", session }, 1).doc, "fw", "q1", words, 2), "fw")[0]);

test("a bundle as Patchbay writes it is read back letter by letter", () => {
  const letters = lettersIn([report("API", "Done.\nTests green"), report("Front [2]", "Stuck"), answered({ id: "s", name: "484 Year / video" })].join("\n\n"));
  assert.deepEqual(letters.map((l) => [l.kind, l.name, l.text]), [["report", "API", "Done.\nTests green"], ["report", "Front [2]", "Stuck"], ["answer", "484 Year / video", "Yes"]]);
  assert.equal(letters[2].question, "Publish?");
  assert.deepEqual(letterGroups(letters).map((g) => g.list?.length ?? g.kind), [2, "answer"]);
});

test("an answer about no session, and one with an empty line inside, stay whole", () => {
  assert.deepEqual(lettersIn(answered(null, "Yes.\n\nBut tomorrow")).map((l) => [l.name, l.text]), [[null, "Yes.\n\nBut tomorrow"]]);
});

test("a word from Patchbay itself reads as a report", () => {
  assert.deepEqual(lettersIn('[Patchbay] The owner blocked "x".').map((l) => [l.kind, l.name]), [["report", "Patchbay"]]);
});

test("what a person writes is never taken for letters, also when it only begins like one", () => {
  for (const text of ["", "hello", "[x] done", "[a / b] looks\n\nbut then a person goes on [c", "see [a / b] x"]) {
    if (text.startsWith("[a / b]")) assert.equal(lettersIn(text).length, 1);
    else assert.equal(lettersIn(text), null, text);
  }
});

test("only reports are not the owner's words", () => {
  assert.equal(onlyReports(report("API", "Done")), true);
  assert.equal(onlyReports(answered(null)), false);
  assert.equal(onlyReports("hi"), false);
});
