const SESSIONS_KEPT = 200;

export function firstUnseen(items, seenId) {
  if (!seenId) return null;
  const i = (items || []).findIndex((it) => it.id === seenId);
  return i < 0 || i + 1 >= items.length ? null : items[i + 1].id;
}

export function remember(map, session, id, at, max = SESSIONS_KEPT) {
  if (!session || !id) return map ?? {};
  const next = { ...map, [session]: { id, at } };
  const keys = Object.keys(next);
  if (keys.length <= max) return next;
  keys.sort((a, b) => next[b].at - next[a].at);
  return Object.fromEntries(keys.slice(0, max).map((k) => [k, next[k]]));
}
