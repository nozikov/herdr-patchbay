import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionCards, buildSessionsBoard, SAID_MAX } from "../lib/parked.js";
import { boardContext } from "../lib/board-cards.js";

const CFG = { worlds: [{ id: "w1", hue: 10, projects: [{ id: "p1", name: "Proj" }] }] };
const s = (id, over = {}) => ({ id, name: id, state: "idle", projectId: "p1", worldId: "w1", lastAt: 1000, ...over });
const board = (sessions, opts) => buildSessionsBoard(sessionCards(sessions, CFG), opts);
const col = (b, id) => b.columns.find((c) => c.id === id);
const ids = (c) => c.cards.map((x) => x.id);

test("the stacks read left to right by how much a session waits for you: idle, working, blocked, waiting, done", () => {
  assert.deepEqual(board([]).columns.map((c) => c.id), ["idle", "working", "others", "mine", "done"]);
});

test("a parked waiting session stands in mine and carries the lock", () => {
  const b = board([s("a", { state: "waiting", parked: { at: 5, reason: "r" } })]);
  assert.deepEqual(ids(col(b, "mine")), ["a"]);
  assert.equal(col(b, "mine").cards[0].parked.reason, "r");
  assert.equal(col(b, "others").count, 0);
});

test("a parked idle or working session stands in others", () => {
  const b = board([s("a", { parked: { at: 5, reason: "" } }), s("b", { state: "working", parked: { at: 6, reason: "" } })]);
  assert.deepEqual(ids(col(b, "others")), ["a", "b"]);
});

test("a waiting agent stands in mine longest first; a finished unread one in done freshest first", () => {
  const b = board([s("d1", { state: "done", lastAt: 10 }), s("w1", { state: "waiting", lastAt: 50 }), s("d2", { state: "done", lastAt: 20 }), s("w2", { state: "waiting", lastAt: 5 })]);
  assert.deepEqual(ids(col(b, "mine")), ["w2", "w1"]);
  assert.deepEqual(ids(col(b, "done")), ["d2", "d1"]);
});

test("a blocked session with news from the trackers stands above the others; news is kept only on a blocked session", () => {
  const b = board([s("a", { parked: { at: 10, reason: "" } }), s("b", { parked: { at: 30, reason: "" }, news: "2 comments" }), s("c", { news: "x" })]);
  assert.deepEqual(ids(col(b, "others")), ["b", "a"]);
  assert.equal(col(b, "others").cards[0].news, "2 comments");
  assert.equal(col(b, "idle").cards[0].news, undefined);
});

test("idle is laid out by days like Free in Status: today open, other days folded unless toggled; sleeping ones stay out of the days and are counted", () => {
  const now = new Date(2026, 10, 30, 12).getTime();
  const at = (days) => new Date(2026, 10, 30 - days, 9).getTime();
  const sessions = [s("t", { lastAt: at(0) }), s("y", { lastAt: at(1) }), s("o", { lastAt: at(9) }), s("z", { state: "sleeping", lastAt: at(0) })];
  const idle = col(board(sessions, { now }), "idle");
  assert.deepEqual(idle.days.map((d) => [d.day, d.open, d.rows.map((x) => x.id)]), [["today", true, ["t"]], ["yesterday", false, ["y"]], ["older", false, ["o"]]]);
  assert.deepEqual(idle.more, { asleep: 1 });
  assert.equal(idle.count, 4);
  const toggled = col(board(sessions, { now, days: new Set(["day:yesterday", "day:today"]) }), "idle");
  assert.deepEqual(toggled.days.map((d) => d.open), [false, true, false]);
  assert.equal(col(board(sessions, { now, query: "t" }), "idle").days, null, "a search shows a flat list");
});

test("a session without lastAt does not break the order", () => {
  const b = board([s("a", { state: "done", lastAt: undefined }), s("b", { state: "done", lastAt: 7 }), s("c", { state: "done", lastAt: null })]);
  assert.deepEqual(ids(col(b, "done")), ["b", "a", "c"]);
  assert.equal(sessionCards([s("a", { lastAt: null })], CFG)[0].since, 0);
});

test("sleeping sessions are folded and counted, search opens them", () => {
  const sessions = [s("a", { state: "sleeping", name: "zed" }), s("b"), s("c", { state: "lost" })];
  const folded = col(board(sessions), "idle");
  assert.deepEqual(ids(folded), ["b"]);
  assert.equal(folded.more.asleep, 2);
  assert.equal(folded.count, 3);
  const found = board(sessions, { query: "zed" });
  assert.deepEqual(ids(col(found, "idle")), ["a"]);
  assert.equal(found.searching, true);
  assert.equal(col(board(sessions, { expanded: new Set(["idle"]) }), "idle").more.asleep, 0);
});

test("search matches the block reason", () => {
  const b = board([s("a", { parked: { at: 1, reason: "Waiting for Review" } }), s("b")], { query: "review" });
  assert.deepEqual(ids(col(b, "others")), ["a"]);
  assert.equal(col(b, "idle").count, 0);
});

test("the world filter keeps one world", () => {
  const b = board([s("a"), s("b", { worldId: "w2" }), s("c", { worldId: undefined })], { world: "w2" });
  assert.deepEqual(ids(col(b, "idle")), ["b"]);
  assert.deepEqual(ids(col(board([s("c", { worldId: undefined })], { world: "other" }), "idle")), ["c"]);
});

test("archived sessions make no cards; a bare session (an agent terminal without a known conversation) does", () => {
  const cards = sessionCards([s("a", { archived: true }), s("b", { bare: true }), s("c")], CFG);
  assert.deepEqual(cards.map((x) => x.id), ["b", "c"]);
});

test("the task card's lock shows when any session of the task is blocked, with the most recently blocked one's reason", () => {
  const sessions = [s("loud", { tab: "t1", task: "AB-1", state: "waiting", lastAt: 9000 }),
    s("old", { tab: "t2", task: "AB-1", parked: { at: 100, reason: "раньше" } }), s("new", { tab: "t3", task: "AB-1", parked: { at: 200, reason: "позже" } })];
  const found = boardContext(null, { config: CFG, index: null, sessions }).byTask("AB-1");
  assert.deepEqual([found.session.id, found.parked], ["loud", { at: 200, reason: "позже" }]);
  assert.equal(boardContext(null, { config: CFG, index: null, sessions: [sessions[0]] }).byTask("AB-1").parked, null);
});

test("cards go through JSON unchanged and carry branch, said, notes", () => {
  const cards = sessionCards([s("a", { branch: "br", said: "hi", notes: [{ at: 1, text: "n" }] })], CFG);
  assert.deepEqual(JSON.parse(JSON.stringify(cards)), cards);
  assert.equal(cards[0].branch, "br");
  assert.equal(cards[0].said, "hi");
  assert.deepEqual(cards[0].notes, [{ at: 1, text: "n" }]);
  assert.equal(cards[0].closed, false);
});

test("a parked waiting card keeps its ask line, a parked idle card has no words", () => {
  const cards = sessionCards([s("a", { state: "waiting", question: "Which one?", parked: { at: 5, reason: "r" } }), s("b", { outcome: "Finished it", parked: { at: 6, reason: "" } })], CFG);
  assert.equal(cards[0].words, "Which one?");
  assert.equal(cards[1].words, null);
});

test("a parked done session stands in others", () => {
  const b = board([s("a", { state: "done", outcome: "shipped", parked: { at: 5, reason: "" } })]);
  assert.deepEqual(ids(col(b, "others")), ["a"]);
  assert.equal(col(b, "mine").count, 0);
  assert.equal(sessionCards([s("a", { state: "done", outcome: "shipped" })], CFG)[0].words, "shipped");
  assert.equal(b.columns.flatMap((c) => c.cards)[0].words, null);
});

const saidCard = (said) => sessionCards([s("a", { said })], CFG)[0].said;

test("said is cut to SAID_MAX code points ending with an ellipsis, shorter and null stay", () => {
  assert.equal(SAID_MAX, 4000);
  assert.equal(saidCard("x".repeat(4000)), "x".repeat(4000));
  const cut = saidCard("x".repeat(4001));
  assert.equal(Array.from(cut).length, SAID_MAX);
  assert.equal(cut.endsWith("…"), true);
  assert.equal(saidCard(null), null);
});

test("said is not split inside an emoji at the boundary", () => {
  const cut = saidCard(`${"x".repeat(3998)}😀😀😀`);
  assert.equal(cut, `${"x".repeat(3998)}😀…`);
  assert.equal(Array.from(cut).length, SAID_MAX);
});
