import { cleanIdea } from "./ideas.js";

export const UNDO_MS = 10000;
export const KEPT_MS = 60000;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function cleanRemoved(e) {
  const idea = isObj(e) && Number.isFinite(e.removedAt) ? cleanIdea(e.idea) : null;
  return idea ? { idea, removedAt: e.removedAt } : null;
}

export function parseRemoved(src) {
  let raw;
  try { raw = JSON.parse(src); } catch { return { version: 1, removed: [] }; }
  const list = Array.isArray(raw?.removed) ? raw.removed : [];
  return { version: 1, removed: list.map(cleanRemoved).filter(Boolean) };
}

export const serializeRemoved = (doc) => `${JSON.stringify(doc, null, 1)}\n`;

export const removedSince = (doc, now, ms) => doc.removed.filter((r) => now - r.removedAt < ms);

const only = (doc, removed) => (removed.length === doc.removed.length ? doc : { ...doc, removed });

export const withoutOld = (doc, now) => only(doc, removedSince(doc, now, KEPT_MS));

export const withoutIds = (doc, ids) => only(doc, doc.removed.filter((r) => !ids.includes(r.idea.id)));

const renewed = (doc, offered, now) => ({ ...doc, removed: doc.removed.map((r) => (offered.includes(r.idea.id) ? { ...r, removedAt: now } : r)) });

export function withRemoved(doc, { ideas, offered = [], now }) {
  const rest = withoutIds(withoutOld(renewed(doc, offered, now), now), ideas.map((i) => i.id)).removed;
  return { ...doc, removed: [...ideas.map((idea) => ({ idea, removedAt: now })), ...rest] };
}

export function restoreIdeas(doc, ideas) {
  const known = new Set(doc.ideas.map((i) => i.id));
  const back = ideas.filter((i) => !known.has(i.id));
  return back.length ? { ...doc, ideas: [...doc.ideas, ...back].sort((a, b) => b.at - a.at) } : doc;
}
