export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export const starOf = (record) => (num(record?.starredAt) > 0 ? { star: true } : {});

export function withRecord(store, id, change) {
  const own = store?.records ?? {};
  const base = Object.hasOwn(own, id) ? own[id] : { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
  return { ...store, records: { ...own, [id]: { ...base, ...change } } };
}
