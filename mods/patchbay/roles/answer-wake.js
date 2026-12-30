import { shared } from "herdr";
import { boxWords, readsBox } from "../lib/sleep-rules.js";
import { isAbout } from "../lib/owner-asks.js";
import { screenOf } from "../io.js";
import { PENDING } from "./shared.js";
import { postAct } from "./session-acts.js";

export const WAKE_KEEP_MS = 120000;
const WAKE_AGAIN_MS = 35000;
const WAKES_APART_MS = 3000;
const SILENT_READY_MS = 5000;
const READY = new Set(["idle", "done"]);

export function sessionCard(cards, worldId, session) {
  const own = (cards ?? []).filter((card) => card.worldId === worldId), named = own.filter((card) => card.name === session.name);
  return own.find((card) => card.id === session.id) ?? own.find((card) => isAbout({ session }, card)) ?? (named.length === 1 ? named[0] : null);
}

export const isLive = (card) => Boolean(card && !card.closed && card.address);

const isOpening = (card) => (shared(PENDING) ?? []).some((entry) => entry?.parkedFrom === card.id);

export function wakeFor(view, entry, card) {
  const now = Date.now();
  if (now - (entry.wakeAskedAt ?? 0) < WAKE_AGAIN_MS || now - (view.wokeAt ?? 0) < WAKES_APART_MS || isOpening(card)) return;
  if (!entry.wokenAt) Object.assign(entry, { wokenAt: now, until: now + WAKE_KEEP_MS });
  entry.wakeAskedAt = now;
  view.wokeAt = now;
  postAct("wake", card.id);
}

export function isUp(entry, status) {
  if (!entry.wokenAt || READY.has(status)) return true;
  if (status !== null) return false;
  entry.silentAt ??= Date.now();
  return Date.now() - entry.silentAt >= SILENT_READY_MS;
}

export async function boxShown(target) {
  const agent = target.program?.key;
  return !readsBox(agent) || boxWords(agent, await screenOf(target.address)) !== null;
}
