import { oneLine } from "./state-lines.js";

export const MISSED_KEEP_MS = 86400000;
export const MISSED_MAX = 20;
const SHOWN_CHARS = 400;
const HEAD = "Reports that may not have reached you in the last 24 hours (the computer was busy, or you were not free in time):";

const fresh = (list, now) => (Array.isArray(list) ? list : []).filter((item) => now - item.at < MISSED_KEEP_MS);

export const withMissed = (list, item, now) => [...fresh(list, now), item].slice(-MISSED_MAX);

export function missedLines(list, { worldId, asker, now }) {
  const mine = fresh(list, now).filter((item) => item.worldId === worldId && (asker.coordinator || (item.to && item.to === asker.card?.id)));
  return mine.length ? [HEAD, ...mine.map((item) => `  ${oneLine(item.text, SHOWN_CHARS)}`)] : null;
}
