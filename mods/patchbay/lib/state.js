import { remembered } from "./memo.js";

const FENCE = /```[\s\S]*?(?:```|$)/g;
const TRAILING = /(?:[\s*_`)»"\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{FE0E}\u{FE0F}]|\u{200D}|[0-9#*]\u{FE0F}?\u{20E3})+$/u;

const QUESTION_LEN = 120;

const lastPartOf = (plain) => plain.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean).at(-1) ?? "";

const SENTENCE_START = /[.!?…:;]\s+(?=[\p{Lu}\p{N}«"(])/u;

function fromCleanStart(tail) {
  const sentence = SENTENCE_START.exec(tail);
  if (sentence) return tail.slice(sentence.index + sentence[0].length);
  const space = tail.indexOf(" ");
  return space < 0 ? `…${tail}` : `…${tail.slice(space + 1)}`;
}

function shortened(paragraph) {
  const cps = [...paragraph.replace(/\s+/g, " ")];
  return cps.length > QUESTION_LEN ? fromCleanStart(cps.slice(-(QUESTION_LEN - 1)).join("")) : cps.join("");
}

function readReply(text) {
  const plain = text.replace(FENCE, "");
  const paragraph = lastPartOf(plain);
  return { plain, paragraph, short: shortened(paragraph), question: paragraph.replace(TRAILING, "").endsWith("?") };
}

const NO_REPLY = readReply("");

const partsOf = remembered(readReply);
export const replyParts = (text) => (typeof text === "string" ? partsOf(text) : NO_REPLY);

export const withoutCode = (text) => replyParts(text).plain;
export const lastParagraph = (text) => replyParts(text).paragraph;
export const endsWithQuestion = (text) => replyParts(text).question;

export const DONE_FADE = 15 * 60 * 1000;

const TURN_WORDS = { running: "working", ended: "done" };
const wordFromLog = (input) => (input.lastAt > input.quiet.since ? TURN_WORDS[input.turnState] ?? "idle" : "idle");
const mayOutliveTurn = (input) => input.agent === "codex" || input.commands > 0;
const reportedWord = (input) => (input.live === "working" && input.turnState === "ended" && mayOutliveTurn(input) ? "done" : input.live);
const settledLive = (input) => (input.quiet ? wordFromLog(input) : reportedWord(input));

function stateFromProcessAndAsks(input) {
  const { live, pendingAsk, childBlocked, logExists } = input;
  if (!logExists) return { state: "lost", blocking: false };
  if (live === null || live === undefined) return { state: "sleeping", blocking: false };
  if (live === "blocked" || pendingAsk || childBlocked) return { state: "waiting", blocking: true };
  if (settledLive(input) === "working") return { state: "working", blocking: false };
  return null;
}

const finishedSinceSeen = (input) => (input.finishedAt ?? 0) > input.seenAt
  || (settledLive(input) === "done" && input.seenAt < input.lastAssistantAt);

function stateFromLastReply(input) {
  const { lastAssistantText, lastAssistantAt, lastUserAt, seenAt, unreadAt, dismissedAt, now, highlight } = input;
  const question = lastAssistantAt > lastUserAt && dismissedAt < lastAssistantAt && endsWithQuestion(lastAssistantText);
  if (question) return { state: seenAt < lastAssistantAt || unreadAt > seenAt ? "waiting" : "seen", blocking: false };
  if (unreadAt > seenAt) return { state: "done", blocking: false };
  if (finishedSinceSeen(input)) {
    const fade = highlight === false && Number.isFinite(now) && now - lastAssistantAt >= DONE_FADE;
    return fade ? { state: "seen", blocking: false, faded: true } : { state: "done", blocking: false };
  }
  return { state: "idle", blocking: false };
}

export const restsThoughReportedWorking = (input, { state, blocking }) => input.live === "working" && settledLive(input) !== "working" && state !== "working" && !blocking;

const OWN_ASKS = new Set(["ask", "permission"]);
export const asksItself = (session) => OWN_ASKS.has(session.waitingFor);

const HELPERS_WORKING = { state: "working", blocking: false };

export function sessionState(input) {
  const now = stateFromProcessAndAsks(input);
  if (now) return now;
  const reply = stateFromLastReply(input);
  return input.childWorking === true && reply.state !== "waiting" ? HELPERS_WORKING : reply;
}
