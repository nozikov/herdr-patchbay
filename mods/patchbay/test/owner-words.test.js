import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerWrote, noteOwner } from "../lib/owner-words.js";
import { parseClaudeLog } from "../lib/claude-log.js";
import { parseCodexLog } from "../lib/codex-log.js";
import { parsePiLog } from "../lib/pi-log.js";
import { antigravityParser } from "../lib/antigravity-log.js";
import { answerText } from "../lib/owner-asks.js";
import { reportText } from "../lib/coordinator-report.js";
import { blockedText, unblockedText } from "../lib/block-news.js";
import { briefWithTail } from "../lib/coordinator-texts.js";
import { cleanSlateNote, cleanSlateFirst } from "../lib/clean-slate-texts.js";

const AT = "2026-12-25T09:48:00.000Z";
const MS = Date.parse(AT);
const CARD = { name: "512 Shelf tour", address: "t5", task: "#512" };

test("plain words, a paste and a skill command are the owner's", () => {
  for (const text of ["продолжай", '<pasted_content id="1">\nтекст\n</pasted_content>', "<command-message>ship</command-message>\n<command-name>/ship</command-name>",
    "[Image #1] и / или", '<hc task="t9">helper finished</hc>\nа теперь дальше', '<hc from="t7">done</hc>\nа теперь дальше']) assert.equal(ownerWrote(text), true, text);
});

test("an answer given on the list «Waits for you» is the owner's word, also inside a bundle of reports", () => {
  const answer = (session) => answerText({ id: "q1", text: "Publish?", session, answer: { text: "Yes" } });
  for (const text of [answer(null), answer({ name: CARD.name }), `${reportText(CARD, "Done.", "app")}\n\n${answer({ name: CARD.name })}`]) {
    assert.equal(ownerWrote(text), true, text);
    assert.equal(ownerWrote(`\n\n<pasted_content id="d">\n${text}\n</pasted_content id="d">\n`), true, text);
  }
});

test("a message another terminal sent is not the owner's, however it is wrapped", () => {
  for (const text of ['<hc from="t3">go on</hc>', '<hc from="t3 lead" reach="hc send t3">go on</hc>', '<hc from="t3">Quote </hc> please\nmore</hc>',
    '<pasted_content id="1">\n<hc from="t3">go on</hc>\n</pasted_content>', '<hc from="t3">one</hc>\n<hc from="t4">two</hc>',
    '<hc from="t3" reply="hc send t3"/>\ngo on', '<hc task="t9">helper finished</hc>', '<hc from="t3">/compact</hc>']) assert.equal(ownerWrote(text), false, text);
});

test("what Patchbay itself types is not the owner's", () => {
  const said = [reportText(CARD, "Done.", "app"), blockedText(CARD, "Думаем", "app"), unblockedText(CARD, "app"), cleanSlateNote("Да?"), cleanSlateFirst(null),
    briefWithTail("Do X.", "Eastley"), briefWithTail("Do X.", "Eastley", { name: "Parent", coordinator: false })];
  for (const text of said) assert.equal(ownerWrote(text), false, text);
});

test("a box that still held older words is judged by who sent it: whose words come last", () => {
  const brief = briefWithTail("Do X.", "Eastley");
  assert.equal(ownerWrote(`${brief} <hc from="t3">go on</hc>`), false);
  assert.equal(ownerWrote(`${brief} <hc from="t3">go on</hc>продолжай`), true);
  assert.equal(ownerWrote('мой черновик <hc from="t3">go on</hc>'), false);
});

test("an interruption, a local command and an agent's notice are nobody's words", () => {
  for (const text of ["[Request interrupted by user]", "<command-name>/clear</command-name>", "<task-notification>x</task-notification>", "", null]) {
    assert.equal(ownerWrote(text), false, String(text));
  }
});

const claude = (...recs) => parseClaudeLog(recs.map((r) => JSON.stringify({ timestamp: AT, ...r })).join("\n"), "s", { partial: true });
const typed = (content, over = {}) => ({ type: "user", origin: { kind: "human" }, message: { role: "user", content }, ...over });
const midTurn = (prompt, kind = "human") => ({ type: "attachment", attachment: { type: "queued_command", commandMode: "prompt", origin: { kind }, prompt } });

test("Claude: the owner's message is timed, also typed while it works", () => {
  assert.equal(claude(typed("go on")).ownerAt, MS);
  assert.equal(claude(typed("start", { timestamp: "2026-12-25T01:00:00Z" }), midTurn("go on")).ownerAt, MS);
  assert.equal(claude(typed("start", { timestamp: "2026-12-25T01:00:00Z" }), midTurn([{ type: "text", text: "go on" }])).ownerAt, MS);
});

test("Claude: another terminal, another agent, a tool's result and an interruption are not timed", () => {
  const start = typed("start", { timestamp: "2026-12-25T01:00:00Z" });
  const old = Date.parse("2026-12-25T01:00:00Z");
  for (const rec of [typed('<hc from="t3">go on</hc>'), midTurn('<hc from="t3">go on</hc>'), midTurn("<agent-message>x</agent-message>", "peer"), midTurn("words of a peer", "peer"),
    typed("words of a peer", { origin: { kind: "peer" } }), typed([{ type: "tool_result", tool_use_id: "a", content: "ok" }]), typed("[Request interrupted by user]"), typed("go on", { isSidechain: true })]) {
    assert.equal(claude(start, rec).ownerAt, old, JSON.stringify(rec));
  }
});

const codex = (text) => parseCodexLog([{ type: "session_meta", payload: { id: "c", cwd: "/w" } },
  { timestamp: AT, type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } }].map((r) => JSON.stringify(r)).join("\n"));
const pi = (text, agent) => parsePiLog([{ type: "session", id: "p", cwd: "/w" }, { type: "message", timestamp: AT, message: { role: "user", content: [{ type: "text", text }] } }]
  .map((r) => JSON.stringify(r)).join("\n"), "p", { agent });
function antigravity(text) {
  const p = antigravityParser("a");
  p.push(JSON.stringify({ type: "USER_INPUT", created_at: AT, step_index: 0, content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>` }));
  return p.facts();
}

test("Codex, Pi, OpenCode and Antigravity tell the owner's words from another terminal's", () => {
  for (const read of [codex, pi, (text) => pi(text, "opencode"), antigravity]) {
    assert.equal(read("go on").ownerAt, MS);
    assert.equal(read('<hc from="t3">go on</hc>').ownerAt, 0);
    assert.equal(read('<hc from="t3">go on</hc>').lastUserAt, MS);
  }
});

test("an answer from the list lifts a block and is not taken for words written in the session's own chat", () => {
  const state = {}, answer = answerText({ id: "q1", text: "Publish?", session: { name: CARD.name }, answer: { text: "Yes" } });
  noteOwner(state, "earlier words", 5);
  noteOwner(state, answer, 9);
  assert.deepEqual([state.ownerAt, state.ownChatAt], [9, 5]);
});
