import { norm } from "./board-base.js";
import { boardContext, reviewItems, mineItems, issueItems } from "./board-cards.js";
import { finishedUnread } from "./unread.js";

export const TRACKER_DEFAULTS = {
  freshDays: 14, refresh: 15, staleDays: 30, cap: 8,
  columns: { doing: ["В работе", "Аналитика", "In Progress"], todo: ["Ready to Dev", "Проанализировать", "Backlog", "To Do"], blocked: ["Blocked"] },
};

export const DEPENDS_HEADINGS = ["Зависит от", "Depends on"];
export const EPIC_TITLE_WORDS = ["Эпик", "Epic"];

export const OTHER = "other";
export const COLUMNS = ["todo", "doing", "mine", "review"];
const ESTIMATE_STATUSES = new Set(["проанализировать", "backlog"]);
const PARENT_TYPES = new Set(["epic", "story", "эпик", "история"]);

function hostsOf(config) {
  const gitlab = [];
  try {
    const u = new URL(String(config?.trackers?.gitlab?.url ?? ""));
    const path = u.pathname.replace(/\/+$/, "").toLowerCase();
    if (path) gitlab.push(u.hostname.toLowerCase() + path);
    gitlab.push(u.hostname.toLowerCase());
  } catch {}
  return { gitlab, github: ["github.com"] };
}

export function repoIndex(config, remotes) {
  const byRemote = new Map();
  const entries = (config?.worlds ?? []).flatMap((w) => (w.projects ?? []).map((p) => ({ w, p })));
  const add = (folder, w, p) => {
    const remote = remotes?.[folder];
    if (!remote) return;
    const k = norm(remote);
    if (!byRemote.has(k)) byRemote.set(k, { projectId: p.id, worldId: w.id, folder });
  };
  for (const { w, p } of entries) add(p.folder, w, p);
  for (const { w, p } of entries) for (const f of p.repos ?? []) add(f, w, p);
  return { byRemote, prefixWorld: new Map(), hosts: hostsOf(config) };
}

export function markSeen(snapshot, now) {
  return {
    at: now,
    mrs: Object.fromEntries((snapshot?.mrs ?? []).map((m) => [m.id, { head: m.head, notes: m.notes }])),
    issues: (snapshot?.issues ?? []).map((i) => i.key),
  };
}

export const queryWords = (query) => String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);

export function cardMatches(card, words) {
  const text = [card.key, card.taskKey, card.title, card.meta?.status, ...(card.mrs ?? []).map((m) => m.label)].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

export function buildBoard(snapshot, { config, index, sessions, now, world = null, expanded = new Set(), query = "" }) {
  const words = queryWords(query);
  const tr = config?.trackers ?? {};
  const T = { ...TRACKER_DEFAULTS, ...tr, columns: { ...TRACKER_DEFAULTS.columns, ...tr.columns }, estimate: ESTIMATE_STATUSES, parentTypes: PARENT_TYPES, search: words.length > 0, words };
  const B = boardContext(snapshot, { config, index, sessions });
  const mine = mineItems(B, now, T);
  const items = [...reviewItems(B, now, T), ...mine.items, ...issueItems(B, mine.mineKeys, T)];
  return { since: B.since, ...summaryOf(items.filter((x) => !x.unmapped)), searching: T.search, columns: columnsOf(items, world, expanded, T) };
}

export function summaryOf(items) {
  const shown = items.filter((x) => !x.hide);
  return {
    summary: {
      mrs: shown.filter((x) => x.col === "review" && x.fresh).length,
      comments: shown.reduce((n, x) => n + (x.fresh ? x.comments : 0), 0),
      tasks: shown.filter((x) => x.card.kind === "issue" && x.fresh).length,
    },
    badge: shown.filter((x) => x.fresh).length,
  };
}

const inWorld = (x, world) => world == null || (world === OTHER ? x.card.worldId == null : x.card.worldId === world);
const byShown = (a, b) => (a.card.dim ? 1 : 0) - (b.card.dim ? 1 : 0) || (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || b.t - a.t;

function foundColumn(id, mine, words) {
  const cards = mine.filter((x) => cardMatches(x.card, words)).sort(byShown).map((x) => x.card);
  return { id, count: cards.length, cards, more: { fresh: 0, old: 0, blocked: 0, rest: 0 } };
}

export function columnsOf(items, world, expanded, T) {
  return COLUMNS.map((id) => {
    const mine = items.filter((x) => x.col === id && inWorld(x, world));
    if (T.search) return foundColumn(id, mine, T.words);
    const more = { fresh: 0, old: 0, blocked: 0, rest: 0 };
    for (const x of mine) if (x.hide) more[x.hide]++;
    const cards = mine.filter((x) => !x.hide).sort(byShown).map((x) => x.card);
    const open = expanded.has?.(id);
    const kept = open ? cards.concat(mine.filter((x) => x.hide).sort(byShown).map((x) => ({ ...x.card, hidden: x.hide }))) : cards.slice(0, T.cap);
    more.fresh = open ? 0 : cards.length - kept.length;
    return { id, count: cards.length, cards: kept, more };
  });
}

export const cardHasNews = (card) => Boolean(card.fresh) || finishedUnread(card);

export function boardWorlds(whole, worlds, otherName) {
  const cards = whole.columns.flatMap((c) => c.cards);
  const has = new Set(cards.map((x) => x.worldId ?? OTHER));
  const news = new Set(cards.filter(cardHasNews).map((x) => x.worldId ?? OTHER));
  const out = worlds.filter((w) => has.has(w.id)).map((w) => ({ id: w.id, name: w.name, news: news.has(w.id), ...(w.pic ? { pic: w.pic } : {}) }));
  if (has.has(OTHER)) out.push({ id: OTHER, name: otherName, news: news.has(OTHER) });
  return out;
}
