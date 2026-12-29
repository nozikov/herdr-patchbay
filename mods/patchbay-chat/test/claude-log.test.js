import test from "node:test";
import assert from "node:assert/strict";
import { Conversation, turnEnds } from "../conversation.js";

const T0 = Date.parse("2026-01-01T10:00:00Z");
const at = (s) => new Date(T0 + s * 1000).toISOString();
const feed = (...recs) => {
  const c = new Conversation("claude");
  c.feed(recs.map((r, i) => ({ off: i * 10, kind: "line", data: JSON.stringify(r) })));
  return c;
};
const human = (s, content) => ({ type: "user", isSidechain: false, uuid: `h${s}`, timestamp: at(s), message: { role: "user", content } });
const usage = (input, cache, output) => ({ input_tokens: input, cache_read_input_tokens: cache, output_tokens: output });
const asst = (s, id, content, extra = {}) => ({ type: "assistant", isSidechain: false, uuid: `a${s}`, timestamp: at(s),
  message: { id, model: "claude-opus-5-5", stop_reason: "end_turn", content, usage: usage(10, 1000, 5), ...extra } });
const text = (t) => ({ type: "text", text: t });
const kinds = (c) => c.items.map((x) => [x.kind, x.text]);

test("one reply written over several records with the same message id is one row, unless something came between", () => {
  assert.deepEqual(kinds(feed(human(0, "go"), asst(1, "m1", [text("one")]), asst(2, "m1", [text("two")]))),
    [["user", "go"], ["agent", "one\n\ntwo"]]);
  const split = feed(human(0, "go"), asst(1, "m1", [text("one")]),
    asst(2, "m1", [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/a" } }]), asst(3, "m1", [text("two")]));
  assert.deepEqual(kinds(split), [["user", "go"], ["agent", "one"], ["tools", undefined], ["agent", "two"]]);
});

test("a reply is joined only to the one right before it: the same message going on after another's words is a reply of its own", () => {
  const c = feed(human(0, "go"), asst(1, "m1", [text("one")]), asst(2, "m1", [text("two")]), asst(3, "m2", [text("three")]), asst(4, "m1", [text("four")]));
  assert.deepEqual(c.items.slice(1).map((x) => x.text), ["one\n\ntwo", "three", "four"]);
});

test("context used is the newest request's input, cache and output, not a sum: each request carries the whole context again", () => {
  const c = feed(human(0, "go"), asst(1, "m1", [text("one")], { usage: usage(10, 1000, 5) }), asst(2, "m2", [text("x")], { usage: usage(20, 2000, 7) }));
  assert.equal(c.meta.used, 2027);
  assert.deepEqual([...turnEnds(c, "idle").values()], [{ ms: 2000, tokens: 12 }]);
});

test("a turn is finished only when its last message stopped for good (end_turn, a stop sequence); a tool call goes on", () => {
  for (const [stop, done] of [["end_turn", true], ["stop_sequence", true], ["tool_use", false], [null, false]]) {
    const c = feed(human(0, "go"), asst(1, "m1", [text("x")], { stop_reason: stop }));
    assert.equal(c.turn.done, done, String(stop));
  }
});

const ask = asst(1, "m1", [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: { questions: [
  { question: "Colour?", options: [{ label: "Red (recommended)" }, { label: "Green" }] },
  { question: "Size?", options: [{ label: "Big" }, { label: "Small" }] },
  { question: "Name?", options: [{ label: "A" }] }] } }], { stop_reason: "tool_use" });
const answered = (answers) => ({ type: "user", isSidechain: false, uuid: "r", timestamp: at(5),
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: "q1", content: "x" }] },
  toolUseResult: { questions: ask.message.content[0].input.questions, answers } });

test("answers the person wrote, not picked from the options (a (recommended) mark aside), are their own message after the question", () => {
  const c = feed(human(0, "go"), ask, answered({ "Colour?": "Red", "Size?": "Big, Small", "Name?": "Bob the builder" }));
  assert.deepEqual(c.items.map((x) => [x.kind, x.id]), [["user", "u0"], ["ask", "q10"], ["user", "ua20"]]);
  assert.equal(c.items[2].text, "Bob the builder");
  assert.equal(c.questions.get("q1").closed, "answered");
  assert.equal(feed(human(0, "go"), ask, answered({ "Colour?": "Green" })).items.length, 2);
});

test("a whole result line (an answer sent whole, not as ids) closes its call as an ids record would", () => {
  const read = asst(1, "m1", [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/a" } }], { stop_reason: "tool_use" });
  assert.equal(feed(human(0, "go"), read).unanswered().length, 1);
  const result = { type: "user", isSidechain: false, uuid: "r", timestamp: at(2), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "x" }] } };
  assert.equal(feed(human(0, "go"), read, result).unanswered().length, 0);
});

test("a picture's source names only an absolute path as a file; its markers leave the words", () => {
  const c = feed(human(0, [text("look [Image #1]"), text("[Image: source: /tmp/a.png]"), text("[Image: source: rel/b.png]"), { type: "image" }]));
  assert.deepEqual(c.items[0].files, ["/tmp/a.png"]);
  assert.equal(c.items[0].text, "look");
  assert.equal(c.items[0].images, 1);
});

test("a message typed while the agent worked is the person's, taken in mid-turn; one from a hook is not", () => {
  const queued = (prompt, origin) => ({ type: "attachment", isSidechain: false, uuid: "q", timestamp: at(3),
    attachment: { type: "queued_command", commandMode: "prompt", prompt, ...(origin ? { origin } : {}) } });
  assert.deepEqual(kinds(feed(human(0, "go"), queued("and the docs"))), [["user", "go"], ["user", "and the docs"]]);
  assert.deepEqual(kinds(feed(human(0, "go"), queued("x", { kind: "hook" }))), [["user", "go"]]);
});
