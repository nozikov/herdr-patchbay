import { taskKeyOf } from "./board-base.js";

const lastNoteAt = (notes) => Math.max(0, ...(notes ?? []).map((n) => n.at ?? 0));

export const newsSince = (card) => Math.max(card.parked?.at ?? 0, card.seenAt ?? 0, lastNoteAt(card.notes));

export function trackerNews(card, snap) {
  if (!card?.parked || !card.task || !snap) return null;
  const since = newsSince(card);
  const after = (at) => Number.isFinite(at) && at > since;
  const task = (snap.issues ?? []).some((i) => i.key === card.task && after(i.updatedAt)) ? [card.task] : [];
  const mrs = (snap.mrs ?? []).filter((m) => taskKeyOf(m) === card.task && after(m.updatedAt)).map((m) => `!${m.iid}`);
  const parts = [...task, ...mrs];
  return parts.length ? parts.join(", ") : null;
}

export const withTrackerNews = (cards, snap) => (cards ?? []).map((card) => (card.parked ? { ...card, news: trackerNews(card, snap) } : card));
