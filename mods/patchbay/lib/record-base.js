export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export const starOf = (record) => (num(record?.starredAt) > 0 ? { star: true } : {});

export const talkOf = (record) => (record?.talk === true ? { talk: true, ...(num(record.talkDoneAt) > 0 ? { talkDoneAt: record.talkDoneAt } : {}) } : {});

export const goodFlags = (flags) => Array.isArray(flags) && flags.length > 0 && flags.every((x) => typeof x === "string");

const FORMER_KEPT = 5;
export const formerIn = (ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && id).slice(-FORMER_KEPT) : []);
const asFormer = (ids) => (ids.length ? { formerIds: ids } : {});
export const formerOf = (record) => asFormer(formerIn([...formerIn(record?.formerIds), record?.parkedFrom]));

export function withFormer(store, id, fromId, before = store) {
  if (!fromId || fromId === id || !store.records?.[id]) return store;
  const ids = [...formerIn(before.records?.[fromId]?.formerIds), ...formerIn(store.records[id].formerIds), fromId];
  return withRecord(store, id, asFormer(formerIn([...new Set(ids)].filter((x) => x !== id))));
}

export function withRecord(store, id, change) {
  const own = store?.records ?? {};
  const base = Object.hasOwn(own, id) ? own[id] : { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
  return { ...store, records: { ...own, [id]: { ...base, ...change } } };
}
