import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cutShort, unsettled, traceIn, landed, seenLines, judge } from "../arrival.js";

const screen = (name) => readFileSync(new URL(`fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const EMPTY = screen("claude-empty");
const withBox = (words) => EMPTY.replace(/^❯[\s\u00a0]*$/m, `❯ ${words}`);
const T0 = Date.parse("2026-12-25T10:00:00.000Z");
const iso = (ms) => new Date(T0 + ms).toISOString();
const WORDS = "Да, давай автономно, пуши и устанавливай";
const user = (text, ms) => JSON.stringify({ type: "user", message: { role: "user", content: text }, timestamp: iso(ms) });
const SENT = { typed: WORDS, at: T0, status: "idle", statusMs: 7, seen: 0 };
const term = (over = {}) => ({ state: "live", status: { app: "claude", state: "idle" }, status_ms: 7, ...over });
const look = (over = {}) => ({ term: term(), screen: EMPTY, trace: "none", ...over });

test("only a call Herdr cut short by its time limit is an unknown end; a program that would not start is a plain failure", () => {
  assert.equal(cutShort(new Error("`herdr.hc`: hc took longer than 30 s and was stopped")), true);
  assert.equal(cutShort("`herdr.exec`: python3 took longer than 15 s on mac2 and was stopped"), true);
  assert.equal(cutShort(new Error("`herdr.hc`: cannot run hc: No such file or directory")), false);
  assert.equal(cutShort(null), false);
});

test("an hc that answered: its core gone or the send cancelled leaves the end unknown; a refusal that typed nothing does not", () => {
  const said = (kind) => ({ code: 1, stdout: JSON.stringify({ error: { kind, message: "x" } }), stderr: "" });
  assert.equal(unsettled(said("unavailable")), true);
  assert.equal(unsettled(said("cancelled")), true);
  for (const kind of ["blocked", "not_found", "finished", "status_mismatch"]) assert.equal(unsettled(said(kind)), false, kind);
  assert.equal(unsettled({ code: 137, stdout: "", stderr: "" }), true);
  assert.equal(unsettled({ code: 1, stderr: "no terminal t9" }), false);
  assert.equal(unsettled({ code: 0, stdout: "{}" }), false);
});

test("the log proves arrival by the same words written after the send: a prompt, one queued mid-turn, one with its text in parts, Antigravity's wrapped one", () => {
  const queued = JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: iso(900), content: WORDS });
  const parts = JSON.stringify({ timestamp: iso(900), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: WORDS }] } });
  const wrapped = JSON.stringify({ step_index: 4, type: "USER_INPUT", created_at: "2026-12-25T10:00:01Z", content: `<USER_REQUEST>\n${WORDS}\n</USER_REQUEST>` });
  for (const line of [user(WORDS, 900), queued, parts, wrapped]) assert.equal(traceIn(`${user("before", -5000)}\n${line}\n`, WORDS, T0), true, line);
  assert.equal(traceIn(user("two\nlines", 5), "two\r\nlines ", T0), true, "line ends differ between what is typed and what is logged");
});

test("the log proves nothing by older equal words, words with no time, the agent's own reply or a tool's output", () => {
  const reply = JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: WORDS }] }, timestamp: iso(900) });
  const codexReply = JSON.stringify({ timestamp: iso(900), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: WORDS }] } });
  const tool = JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: WORDS }] }, timestamp: iso(900) });
  const untimed = JSON.stringify({ type: "last-prompt", lastPrompt: WORDS });
  for (const line of [user(WORDS, -9000), reply, codexReply, tool, untimed, user("another", 900), "{broken"]) assert.equal(traceIn(line, WORDS, T0), false, line);
  assert.equal(traceIn(user("да, но позже", 900), "да", T0), false, "short words are matched whole, never inside others");
  assert.equal(traceIn(user("да", 900), "да", T0), true);
});

test("the open conversation proves arrival the same way: equal words of the person, not older than the send", () => {
  const conv = (item) => ({ items: [{ kind: "user", id: "u1", text: WORDS, at: T0 + 10, ...item }] });
  assert.equal(landed(conv({}), { typed: WORDS, at: T0 }), true);
  assert.equal(landed(conv({ at: T0 - 9000 }), { typed: WORDS, at: T0 }), false);
  assert.equal(landed(conv({ kind: "agent" }), { typed: WORDS, at: T0 }), false);
  assert.equal(landed(conv({ at: 0 }), { typed: WORDS, at: T0 }), false);
  assert.equal(landed(null, { typed: WORDS, at: T0 }), false);
});

test("words found in the log end the doubt: sent", () => {
  assert.equal(judge("claude", SENT, look({ trace: "found" })), "sent");
});

test("the words alone in the agent's box, with no Enter after them: stuck, also when the screen wraps them", () => {
  assert.equal(judge("claude", SENT, look({ screen: withBox(WORDS) })), "stuck");
  assert.equal(judge("claude", SENT, look({ screen: withBox("Да, давай автономно,\n  пуши и устанавливай") })), "stuck");
});

test("a collapsed paste or only a part of the words in the box: there, but not proven whole, so Enter is the person's", () => {
  assert.equal(judge("claude", SENT, look({ screen: withBox("[Pasted text #1 +12 lines]") })), "boxed");
  assert.equal(judge("claude", SENT, look({ screen: withBox("Да, давай автономно,") })), "boxed");
  assert.equal(judge("claude", { ...SENT, typed: "look\n\n/x/a.png" }, look({ screen: withBox("look [Image #1]") })), "boxed");
  assert.equal(judge("claude", SENT, look({ screen: withBox(`${WORDS}, and what someone typed after`) })), "boxed");
});

test("not arrived is said only of an agent that has not stirred since the send, with no trace in its log, its box or on its screen", () => {
  assert.equal(judge("claude", SENT, look()), "absent");
  assert.equal(judge("claude", SENT, look({ screen: withBox("another draft") })), "absent", "someone's own draft held the send");
  assert.equal(judge("claude", SENT, look({ trace: "unread" })), "unsure", "a log that is there but did not open");
  assert.equal(judge("claude", SENT, look({ trace: "nolog" })), "absent", "a conversation with no log yet");
  assert.equal(judge("claude", SENT, look({ term: term({ status_ms: 9 }) })), "unsure");
  assert.equal(judge("claude", SENT, look({ term: term({ status: { state: "working" } }) })), "unsure");
  assert.equal(judge("claude", { ...SENT, statusMs: null }, look({ term: term({ status_ms: null }) })), "unsure", "nothing to compare with");
  assert.equal(judge("claude", SENT, look({ screen: `❯ ${WORDS}\n${EMPTY}` })), "unsure", "its words are on the screen above the box");
  assert.equal(judge("claude", SENT, look({ screen: screen("claude-permission") })), "unsure", "a screen with no box");
});

test("with no log to ask, an agent that stirred and shows the words above its box has them", () => {
  const shown = `❯ ${WORDS}\n${EMPTY}`;
  assert.equal(judge("claude", SENT, look({ trace: "nolog", screen: shown, term: term({ status_ms: 9 }) })), "sent");
  assert.equal(judge("claude", SENT, look({ trace: "nolog", screen: shown })), "unsure");
  assert.equal(judge("claude", SENT, look({ trace: "nolog", term: term({ status_ms: 9 }) })), "unsure", "it may work on something else");
});

test("a command leaves no trace in the log, so it is never called not arrived", () => {
  for (const typed of ["/compact", " /clear", "!git push"]) assert.equal(judge("claude", { ...SENT, typed }, look()), "unsure", typed);
});

test("an agent whose box is not read is judged by its quiet screen", () => {
  assert.equal(judge("codex", SENT, look({ screen: "› Ask Codex to do anything\n" })), "absent");
  assert.equal(judge("codex", SENT, look({ screen: `› ${WORDS}\n` })), "unsure");
});

test("no answer from the terminal at all says nothing yet", () => {
  assert.equal(judge("claude", SENT, look({ term: null })), "silent");
  assert.equal(judge("claude", SENT, look({ screen: null })), "silent");
});

test("lines of the screen that begin with the message, whatever mark stands before them; short words are not looked for", () => {
  assert.equal(seenLines(`❯ ${WORDS}\nother\n> ${WORDS} more`, WORDS), 2);
  assert.equal(seenLines("❯ да", "да"), 0);
});
