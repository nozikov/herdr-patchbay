import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Conversation, turnEnds, spokenBy } from "../conversation.js";
import { result } from "./log-rows.mjs";

const FIX = new URL("../../patchbay/test/fixtures/", import.meta.url);

function jsonRecords(text) {
  const out = [];
  let off = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) out.push({ off, kind: "line", data: line });
    off += Buffer.byteLength(line) + 1;
  }
  return out;
}
const basic = () => jsonRecords(readFileSync(new URL("claude-basic.jsonl", FIX), "utf8"));
const fed = (recs, kind = "claude") => { const c = new Conversation(kind); c.feed(recs); return c; };
const person = (id, words) => ({ type: "person", id, ...words });
const call = (id, off, step) => ({ type: "call", id, off, step });
const asks = (id, item) => ({ type: "question", id, item });
const STEP = (doing) => ({ kind: "tool", lines: [{ key: "tool.used", params: { name: "x" } }], doing: { key: doing } });

test("ids come from byte offsets, so an earlier page added before the held records leaves their items' ids as they were", () => {
  const recs = basic();
  const whole = fed(recs), later = fed(recs.slice(3));
  const byId = new Map(whole.items.map((x) => [x.id, x]));
  assert.ok(later.items.length > 0);
  for (const x of later.items) assert.deepEqual(byId.get(x.id), x, x.id);
});

test("an agent without an adapter reads nothing and has no task news", () => {
  const c = fed(basic(), "nobody");
  assert.deepEqual(c.items, []);
  assert.equal(c.tasks, null);
  assert.notEqual(fed([]).tasks, null);
});

test("the conversation's items, as the rows read them: the person's and the agent's messages, a tools row, an ask", () => {
  const c = new Conversation("claude");
  c.apply([person("u1", { text: "hi", at: 1000, images: 2, files: ["/a.png"] }), person("u2", { text: "from t3", from: "t3", at: 1100 }),
    { type: "reply", id: "a1", text: "hello", at: 2000 }, call("c1", 50, STEP("doing.read")), asks("k1", { kind: "ask", id: "q60", text: "Which?", call: "k1", questions: [] })]);
  assert.deepEqual(c.items, [
    { kind: "user", id: "u1", text: "hi", from: undefined, at: 1000, images: 2, files: ["/a.png"] },
    { kind: "user", id: "u2", text: "from t3", from: "t3", at: 1100, images: 0 },
    { kind: "agent", id: "a1", text: "hello", at: 2000 },
    { kind: "tools", id: "t50", steps: [{ id: "c1", kind: "tool", lines: [{ key: "tool.used", params: { name: "x" } }], count: 1 }] },
    { kind: "ask", id: "q60", text: "Which?", call: "k1", questions: [] },
  ]);
  c.apply([person("u3", { text: "" })]);
  assert.equal(c.items.length, 5, "a message with neither words nor pictures is no item");
});

test("a message typed while the agent worked and taken in mid-turn is part of that turn, not the start of a new one", () => {
  const c = new Conversation("claude");
  c.apply([person("u1", { text: "go", at: 1000 }), call("c1", 10, STEP("doing.read")), person("u2", { text: "also this", at: 1500, midTurn: true })]);
  assert.equal(c.turns.length, 1);
  assert.equal(c.turns[0].last, "u2");
  assert.deepEqual(c.doing, { key: "doing.read" }, "the turn's call is still open");
  c.apply([person("u3", { text: "next", at: 3000 })]);
  assert.equal(c.turns.length, 2);
  assert.equal(c.doing, null, "a new turn: the calls of the turn before are over");
  assert.deepEqual(c.unanswered(), []);
});

test("a stretch of thinking is a step in the row, never an open call, so the status row keeps saying it thinks", () => {
  const c = new Conversation("claude");
  c.apply([{ type: "thinking", on: true }, { type: "thought", off: 20, ms: 2400 }]);
  assert.deepEqual(c.doing, { key: "doing.thinking" });
  assert.deepEqual(c.unanswered(), []);
  assert.deepEqual(c.items[0].steps[0], { id: "think20", kind: "think", lines: [{ key: "tool.thought", params: { secs: 2 } }], count: 1 });
  c.apply([{ type: "thought", off: 30, ms: 0 }, { type: "thought", off: 40, ms: Number.NaN }]);
  assert.equal(c.items[0].steps.length, 1, "no duration, no step");
});

test("the newest open call is what the agent does; calls never answered (a killed turn) do not pile up", () => {
  const c = new Conversation("claude");
  c.apply([call("c1", 1, STEP("doing.read")), call("c2", 2, { ...STEP("doing.wait"), waiting: true })]);
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.wait" }, true]);
  c.apply([{ type: "result", id: "c2", off: 3 }]);
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.read" }, false]);
  for (let i = 0; i < 260; i++) c.apply([call(`k${i}`, 10 + i, STEP("doing.read"))]);
  assert.equal(c.unanswered().length, 50);
  c.apply([{ type: "result", id: "c1", off: 900 }, { type: "result", id: "k100", off: 901 }]);
  const [oldest, kept] = ["c1", "k100"].map((id) => c.items[0].steps.find((s) => s.id === id));
  assert.deepEqual([oldest.out, kept.out], [undefined, 901], "the oldest go first");
});

test("the agent's question is closed once its call has a result: dismissed, unless it was answered", () => {
  const c = new Conversation("claude");
  const q1 = { kind: "ask", id: "q1", call: "k1" }, q2 = { kind: "ask", id: "q2", call: "k2", closed: "answered" };
  c.apply([asks("k1", q1), asks("k2", q2)]);
  assert.equal(q1.closed, undefined);
  c.apply([{ type: "result", id: "k1", off: 5 }, { type: "result", id: "k2", off: 6 }]);
  assert.deepEqual([q1.closed, q2.closed], ["dismissed", "answered"]);
});

test("a results record: the calls it names are done, and the launch's model goes on its step", () => {
  const c = new Conversation("claude");
  c.apply([call("c1", 1, STEP("doing.read")), call("c2", 2, STEP("doing.grep"))]);
  c.feedOne(result(9, ["c1", "c2"], { launched: { model: "opus", agent: "a7" } }));
  assert.equal(c.items[0].steps[0].out, 9);
  assert.equal(c.items[0].steps[0].model, "opus");
  assert.equal(c.doing, null);
  c.apply([call("k2", 20, STEP("doing.read"))]);
  c.feedOne(result(30, [], { failed: true, launched: {} }));
  assert.deepEqual(c.doing, { key: "doing.read" }, "a record that names no call closes nothing");
});

test("the agent's words lose Herdr's tag lines and its <no-reply> marks", () => {
  assert.equal(spokenBy('<hc reply-to="u1"/>\nDone.\n<no-reply>\n</no-reply>\n'), "Done.");
});

test("turnEnds: the newest turn gets its footer once the agent stops without finishing it (idle or done), and a NaN end is no end", () => {
  const turn = (over) => ({ turns: [{ start: 5, end: 9, last: "a1", done: false, tokens: new Map([["m", 4], ["n", 3]]), ...over }] });
  for (const status of ["idle", "done"]) assert.deepEqual(turnEnds(turn({}), status).get("a1"), { ms: 4, tokens: 7 }, status);
  for (const status of ["working", "blocked"]) assert.equal(turnEnds(turn({}), status).size, 0, status);
  assert.equal(turnEnds(turn({ end: Number.NaN }), "idle").size, 0);
  assert.equal(turnEnds(turn({ start: Number.NaN }), "idle").size, 0);
});
