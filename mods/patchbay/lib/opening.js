import { ownNewTab } from "./new-session.js";

export const NAME_WAIT_MS = 1000;
export const OPENING_LATE_MS = 30000;
export const OPENED_HOLD_MS = 30000;

export function openedTab(spaceList, opening, now) {
  const known = new Set(opening.known);
  const fresh = (spaceList ?? []).filter((s) => opening.space == null || s.id === opening.space)
    .flatMap((s) => s.tabs ?? []).filter((x) => !known.has(x.id));
  const own = ownNewTab(fresh, known, opening.tabName);
  if (own) return own.id;
  const nameless = fresh.filter((x) => !x.named);
  const mayBeOurs = !opening.tabName || now - opening.at >= NAME_WAIT_MS;
  return mayBeOurs ? nameless[0]?.id ?? null : null;
}
