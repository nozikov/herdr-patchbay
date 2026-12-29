import { isCoordinator } from "./session-blocks.js";
import { asksItself } from "./state.js";

export const REPORT_RETRY_MS = 5000;
export const REPORT_KEEP_MS = 600000;
export const REPORT_SEND_WAIT_MS = 2000;
export const ANSWER_TRY_MS = 30000;
export const BUNDLE_MAX = 8;
export const bundleText = (entries) => entries.map((entry) => entry.text).join("\n\n");
const ASKING_IN_A_DIALOG = "blocked";
export const waitsOutTurn = (entry, status) => (status === "working" ? !entry.blockOf : status === ASKING_IN_A_DIALOG && !entry.ask);

export const silentIsBusy = (target) => target.state === "working" || asksItself(target);

export const REPORT_CHARS_MAX = 2000;
const STATE_WORDS = new Map([["done", "Done"], ["stuck", "Stuck"]]);
export const reportState = (state) => (STATE_WORDS.has(state) ? state : null);

function whole(card, words) {
  const over = words.length - REPORT_CHARS_MAX;
  if (over <= 0) return words;
  return `${words.slice(0, REPORT_CHARS_MAX)}\n[Cut here: ${over} more characters did not fit. hc read ${card.address} shows the session.]`;
}

function withState(words, state) {
  const word = STATE_WORDS.get(state);
  return word && !new RegExp(`^${word}\\b`, "i").test(words) ? `${word}: ${words}` : words;
}

export function reportText(card, text, projectName, state = null) {
  const words = String(text ?? "").split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
  return `[${projectName || "no project"} / ${card.name}] ${withState(whole(card, words), state)}`;
}

export function coordinatorFor(cards, worldId) {
  return (cards ?? []).filter((card) => !card.closed && card.address && card.worldId === worldId && isCoordinator(card))
    .sort((a, b) => (b.since ?? 0) - (a.since ?? 0))[0] ?? null;
}

export const ownerLeads = (card, target) => card?.star === true && (!target || isCoordinator(target));

export function heldByCleanSlate(slates, { card, target, worldId, now }) {
  return (slates ?? []).some((slate) => now < slate.until
    && (slate.id === card?.startedFrom || (target ? target.address === slate.address : slate.worldId === worldId)));
}

export function reportTarget(cards, card, worldId) {
  const parent = (cards ?? []).find((item) => !item.closed && item.address && item.id === card?.startedFrom) ?? null;
  return parent ?? coordinatorFor(cards, worldId);
}
