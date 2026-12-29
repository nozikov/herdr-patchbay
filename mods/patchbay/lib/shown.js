import { markRead } from "./store.js";
import { HELD_GROUPS, groupOfState } from "./status-tree.js";

const markedWhileOpen = (record, openedAt) => (record?.unreadAt ?? 0) > openedAt;

export function leave(store, prev, now) {
  const records = store?.records ?? {};
  if (!Object.hasOwn(records, prev.id) || markedWhileOpen(records[prev.id], prev.openedAt)) return store;
  return markRead(store, prev.id, now);
}

export function holdFor(id, state, now) {
  const group = groupOfState(state);
  return { id, group: HELD_GROUPS.has(group) ? group : null, openedAt: now };
}
