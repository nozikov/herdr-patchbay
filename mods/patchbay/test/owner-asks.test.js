import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseAsks, serializeAsks, putAsk, changeAsk, withdrawAsk, dismissAsk, answerAsk, takeBack, answerFailed, answerDelivered,
  openAsks, dismissedAsks, sharedAsks, answerText, askLines, ASKS_MAX, DISMISSED_SHOWN_MS,
} from "../lib/owner-asks.js";

const EMPTY = parseAsks(null);
const VIDEO = { id: "s1", name: "484 Year video", address: "t9", project: "video" };
const ask = (over = {}) => ({ text: "Publish the video?", why: "25 seconds, texts are ready.", options: ["Yes", "Not yet"], session: VIDEO, ...over });
const put = (doc, over, at = 1000, world = "fw") => putAsk(doc, world, ask(over), at);
const idsOf = (doc, world = "fw") => openAsks(doc, world).map((a) => a.id);

test("a question gets the next number of its world, and a new one stands last", () => {
  const one = put(EMPTY);
  const two = put(one.doc, { text: "Merge the template?" }, 2000);
  assert.deepEqual([one.id, two.id], ["q1", "q2"]);
  assert.deepEqual(idsOf(two.doc), ["q1", "q2"]);
  assert.equal(put(two.doc, {}, 3000, "sh").id, "q1");
});

test("the same question about the same session is not put twice, however it is spaced, cased or ended", () => {
  const one = put(EMPTY);
  const again = put(one.doc, { text: "  publish the  VIDEO " }, 2000);
  assert.deepEqual([again.id, again.already], ["q1", true]);
  assert.equal(again.doc, one.doc);
  assert.equal(put(one.doc, { session: { ...VIDEO, id: "s2", name: "Other", address: "t10" } }, 2000).id, "q2");
});

test("a session that got a new id after /clear is still the same session by its terminal", () => {
  const one = put(EMPTY);
  assert.equal(put(one.doc, { session: { ...VIDEO, id: "s1-new" } }, 2000).already, true);
});

test("a number is never used again, so an old «q1» in the conversation cannot mean a new question", () => {
  const one = put(EMPTY);
  const gone = withdrawAsk(one.doc, "fw", "q1").doc;
  assert.deepEqual(idsOf(gone), []);
  assert.equal(put(gone, {}, 2000).id, "q2");
});

test("a changed question keeps its place, its age and what was not named", () => {
  const two = put(put(EMPTY).doc, { text: "Merge?" }, 2000);
  const r = changeAsk(two.doc, "fw", "q1", { text: "Publish it today?" });
  const [first] = openAsks(r.doc, "fw");
  assert.deepEqual([first.id, first.text, first.at, first.options], ["q1", "Publish it today?", 1000, ["Yes", "Not yet"]]);
  assert.match(changeAsk(two.doc, "fw", "q9", { text: "x" }).error, /q9/);
});

test("a question whose answer is on its way is not changed under the owner", () => {
  const doc = answerAsk(put(EMPTY).doc, "fw", "q1", "Yes", 5000);
  assert.match(changeAsk(doc, "fw", "q1", { text: "Another?" }).error, /answered/);
});

test("the list holds ASKS_MAX questions of a world and then says so", () => {
  let doc = EMPTY;
  for (let i = 0; i < ASKS_MAX; i += 1) doc = put(doc, { text: `Question ${i}?` }).doc;
  assert.match(put(doc, { text: "One more?" }).error, /at most/);
});

test("an answered question leaves the list only when the answer is delivered; one that did not go stays with the reason", () => {
  const sent = answerAsk(put(EMPTY).doc, "fw", "q1", " Yes ", 5000);
  assert.deepEqual(openAsks(sent, "fw")[0].answer, { text: "Yes", at: 5000 });
  const failed = answerFailed(sent, "fw", "q1", { reason: "gone", answeredAt: openAsks(sent, "fw")[0].answer.at });
  assert.deepEqual(openAsks(failed, "fw")[0].answer, { text: "Yes", at: 5000, failed: "gone" });
  assert.equal(openAsks(takeBack(failed, "fw", "q1"), "fw")[0].answer, undefined);
  const done = answerDelivered(sent, "fw", "q1", 5000);
  assert.deepEqual(idsOf(done), []);
  assert.deepEqual(dismissedAsks(done, "fw", 6000), []);
});

test("an answer given again while the first was being typed is not taken for delivered", () => {
  const second = answerAsk(put(EMPTY).doc, "fw", "q1", "No", 7000);
  assert.equal(answerDelivered(second, "fw", "q1", 5000), second);
});

test("an empty answer and an answer to a question that is gone change nothing", () => {
  const { doc } = put(EMPTY);
  assert.equal(answerAsk(doc, "fw", "q1", "  ", 5000), doc);
  assert.equal(answerAsk(doc, "fw", "q7", "Yes", 5000), doc);
  assert.equal(dismissAsk(doc, "xx", "q1", 5000), doc);
});

test("a dismissed question is remembered for the coordinator for a while, and is said back when it is asked again", () => {
  const doc = dismissAsk(put(EMPTY).doc, "fw", "q1", 5000);
  assert.deepEqual(idsOf(doc), []);
  assert.deepEqual(dismissedAsks(doc, "fw", 6000).map((a) => a.text), ["Publish the video?"]);
  assert.deepEqual(dismissedAsks(doc, "fw", 5000 + DISMISSED_SHOWN_MS + 1), []);
  const again = put(doc, {}, 6000);
  assert.equal(again.dismissedAt, 5000);
  assert.equal(again.doc, doc);
  assert.equal(put(doc, {}, 5000 + DISMISSED_SHOWN_MS + 1).id, "q2");
});

test("the file survives a round trip, and a broken or foreign file is an empty list", () => {
  const { doc } = put(EMPTY);
  assert.deepEqual(parseAsks(serializeAsks(doc)), doc);
  assert.deepEqual(parseAsks('{"worlds":[1]}'), EMPTY);
  assert.deepEqual(parseAsks('{"worlds":{"fw":{"next":3,"open":[{"id":1},null],"dismissed":"x"}}}').worlds.fw, { next: 3, open: [], dismissed: [] });
});

test("only worlds with open questions are published, without what the owner dismissed", () => {
  const doc = dismissAsk(put(put(EMPTY).doc, {}, 1000, "sh").doc, "sh", "q1", 2000);
  assert.deepEqual(Object.keys(sharedAsks(doc)), ["fw"]);
  assert.deepEqual(sharedAsks(doc).fw.map((a) => a.id), ["q1"]);
});

test("the answer goes with the question and its session, so a bare «yes» cannot be taken for another", () => {
  const [q] = openAsks(answerAsk(put(EMPTY).doc, "fw", "q1", "Yes", 5000), "fw");
  assert.equal(answerText(q), "[Owner's answer to q1 / 484 Year video] Publish the video?\nYes");
  assert.equal(answerText({ ...q, session: null }), "[Owner's answer to q1] Publish the video?\nYes");
});

test("patchbay-state lists the open questions and the dismissed ones", () => {
  const doc = dismissAsk(put(put(EMPTY).doc, { text: "Merge?", session: null }, 2000).doc, "fw", "q2", 3000);
  const text = askLines(doc, "fw", 61000).join("\n");
  assert.match(text, /Questions waiting for the owner 1/);
  assert.match(text, /q1 "Publish the video\?" about "484 Year video" \(t9\), 1 min/);
  assert.match(text, /q2 "Merge\?"/);
  assert.equal(askLines(EMPTY, "fw", 1), null);
});

test("patchbay-state does not say that an answer is on its way when it did not get through", () => {
  const session = { id: "s1", name: "API", address: "t5" };
  const answered = answerAsk(putAsk(parseAsks(null), "fw", { text: "Port?", session, to: "session" }, 1000).doc, "fw", "q1", "8080", 2000);
  assert.match(askLines(answered, "fw", 3000).join("\n"), /the answer is on its way to that session/);
  const failed = answerFailed(answered, "fw", "q1", { reason: "the session is closed", answeredAt: 2000 });
  const text = askLines(failed, "fw", 3000).join("\n");
  assert.match(text, /did not get through to that session \(the session is closed\): "8080"/);
  assert.doesNotMatch(text, /on its way/);
});
