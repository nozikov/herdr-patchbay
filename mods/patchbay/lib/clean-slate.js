import { cleanSlateOffered } from "./coordinator.js";
import { NOTEBOOK_READY } from "./clean-slate-texts.js";
import { endsWithQuestion, lastParagraph } from "./state.js";

export const CLEAN_START_MS = 30000;
export const CLEAN_TURN_MS = 600000;
export const CLEAN_MOVE_TURN_MS = 1200000;
export const CLEAN_REPEATS = 2;
export const CLEAN_ID_MS = 45000;
export const CLEAN_POLL_MS = 1000;
export const CLEAN_READY_MS = 20000;
export const CLEAN_FIRST_MS = 60000;
export const CLEAN_FIRST_RETRY_MS = 5000;
export const CLEAN_FIRST_ABSENT_MAX = 3;
export const CLEAN_FIRST_HELD_MS = 120000;
export const CLEAN_SETTLE_MS = 4000;
export const CLEAN_JUST_WROTE_MS = 5000;
const CLEAN_SENDS_MS = 300000;
export const CLEAN_HOLD_MS = CLEAN_TURN_MS + CLEAN_READY_MS + CLEAN_ID_MS + CLEAN_FIRST_MS + CLEAN_SENDS_MS;
const QUESTION_MAX = 600;

export function cleanSlateRefusal(session) {
  if (!session || session.closed || !session.address || !cleanSlateOffered(session)) return "gone";
  if (session.state === "waiting") return "answerFirst";
  if (session.state === "working") return "working";
  return null;
}

export function cleanSlateArgs(address, text) {
  return ["send", address, "--json", "--", text];
}

function errorOf(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const value = JSON.parse(raw);
    if (typeof value?.error?.kind === "string" && typeof value?.error?.message === "string") {
      return { kind: value.error.kind, message: value.error.message };
    }
  } catch {}
  return null;
}

function fallbackMessage(result) {
  const raw = [result?.stderr, result?.stdout].find((x) => typeof x === "string" && x.trim());
  return raw?.trim() || "send failed";
}

export function sendOutcome(result) {
  if (result?.code === 0) return { ok: true };
  const parsed = errorOf(result?.stdout) ?? errorOf(result?.stderr);
  if (parsed) return { ok: false, ...parsed };
  return { ok: false, kind: "failed", message: fallbackMessage(result) };
}

export function sendBlock(session) {
  if (!session || session.closed) return "gone";
  if (session.state === "waiting") return "answerFirst";
  if (session.state === "working") return "busy";
  return null;
}

export function noteProgress({ session, finishedAt, sentAt, now, sawWork, turnMs = CLEAN_TURN_MS }) {
  if (!session || session.closed) return "gone";
  if (session.state === "waiting") return "answerFirst";
  if (finishedAt > sentAt) return session.state === "working" ? "busy" : "next";
  if (!sawWork && now - sentAt >= CLEAN_START_MS) return "notStarted";
  if (now - sentAt >= turnMs) return "turn";
  return "wait";
}

export function openQuestion(facts, record) {
  const { lastAssistantText = "", lastAssistantAt = 0, lastUserAt = 0 } = facts ?? {};
  const unanswered = lastAssistantAt > lastUserAt && (record?.dismissedAt ?? 0) < lastAssistantAt;
  if (!unanswered || !endsWithQuestion(lastAssistantText)) return null;
  return [...lastParagraph(lastAssistantText)].slice(-QUESTION_MAX).join("");
}

export const answeredAt = (facts, noteAt, sentAt) => (facts?.turnState === "ended" && facts.lastAssistantAt > noteAt && facts.lastUserAt > noteAt && facts.lastAssistantAt >= facts.lastUserAt
  ? Math.max(facts.lastAssistantAt, sentAt + 1) : 0);

const lastLine = (text) => String(text ?? "").split("\n").map((line) => line.trim()).filter(Boolean).at(-1) ?? "";

export function notebookAnswer(facts, noteAt) {
  if (!facts || (facts.lastAssistantAt ?? 0) <= noteAt || facts.lastUserAt > facts.lastAssistantAt) return "wait";
  return lastLine(facts.lastAssistantText).replace(/^[*_`]+|[*_`.]+$/g, "") === NOTEBOOK_READY ? "ready" : "notReady";
}

export const wroteMore = (facts, inputsBefore) => Number.isFinite(inputsBefore) && facts?.inputs > inputsBefore + 1;

export function typedSinceNote(facts, inputsBefore) {
  return Number.isFinite(inputsBefore) && facts?.inputs !== inputsBefore + 1;
}

export function slatesShare(holds, unopened = []) {
  const slates = [...[...(holds?.values() ?? [])].map(({ run: _run, ...slate }) => slate), ...unopened];
  return slates.length ? { slates } : {};
}
