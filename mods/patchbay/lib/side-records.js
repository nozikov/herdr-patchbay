export const SIDE_LIMITS = { title: 48, quote: 600 };

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v : "");
const num = (v) => (Number.isFinite(v) ? v : 0);
const collapse = (v) => str(v).replace(/\s+/g, " ").trim();

const firstPoints = (v, n) => Array.from(v).slice(0, n).join("");

export const quoteCut = (v) => firstPoints(str(v).trim(), SIDE_LIMITS.quote).trim();

function cleanRecord(e) {
  if (!isObj(e) || !str(e.id) || !str(e.conv) || !str(e.parent)) return null;
  return { id: e.id, conv: e.conv, parent: e.parent, agent: str(e.agent), title: firstPoints(collapse(e.title), SIDE_LIMITS.title),
    quote: quoteCut(e.quote), createdAt: num(e.createdAt), cutAt: num(e.cutAt), usedAt: num(e.usedAt) };
}

export function parseSideRecords(src) {
  let raw;
  try { raw = JSON.parse(src); } catch { return { version: 1, branches: [] }; }
  const list = isObj(raw) && Array.isArray(raw.branches) ? raw.branches : [];
  return { version: 1, branches: list.map(cleanRecord).filter(Boolean) };
}

export const serializeSideRecords = (doc) => `${JSON.stringify(doc, null, 1)}\n`;

export function titleOf(quote, text) {
  const q = collapse(quote);
  if (q) return `«${firstPoints(q, SIDE_LIMITS.title - 2)}»`;
  return firstPoints(collapse(text), SIDE_LIMITS.title);
}

const has = (doc, id) => doc.branches.some((b) => b.id === id);

export function addRecord(doc, rec) {
  const clean = cleanRecord(rec);
  return !clean || has(doc, clean.id) ? doc : { ...doc, branches: [...doc.branches, clean] };
}

export function touchRecord(doc, id, usedAt) {
  if (!has(doc, id)) return doc;
  return { ...doc, branches: doc.branches.map((b) => (b.id === id ? { ...b, usedAt } : b)) };
}

export const removeRecord = (doc, id) => (has(doc, id) ? { ...doc, branches: doc.branches.filter((b) => b.id !== id) } : doc);

const ofParent = (doc, parent) => doc.branches.filter((b) => b.parent === parent).sort((a, b) => b.usedAt - a.usedAt);

export const rowsFor = (doc, parent, busyIds) =>
  ofParent(doc, parent).map((b) => ({ id: b.id, title: b.title, usedAt: b.usedAt, busy: busyIds.has(b.id) }));

export const lastFree = (doc, parent, busyIds) => ofParent(doc, parent).find((b) => !busyIds.has(b.id)) ?? null;
