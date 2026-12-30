import { updateWord } from "./update-word.js";
import { daysWithOwn } from "./status-days.js";
import { priorityOf } from "./priority.js";
import { remembered } from "./memo.js";
import { markOf } from "./world-mark.js";
import { asksRest } from "./owner-asks-count.js";
import { FOLDED } from "./folded.js";
import { pluralForm } from "./i18n.js";

export { FOLDED };

const FENCE_LINE = /^\s*```/;
const TABLE_SEPARATOR_ROW = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const HEADING_QUOTE_OR_LIST_MARK = /^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/;
const LINK_OR_IMAGE = /!?\[([^\]]*)\]\([^)]*\)/g;
const EMPHASIS_OUTSIDE_WORDS_AND_PATHS = /(?<![\w/*~])(\*\*|__|\*|_|~~)(?=[^\s/*])([^]*?[^\s/*])\1(?![\w/*~]|\.\w)/g;

export function plainLine(md) {
  const text = String(md ?? "").split("\n")
    .filter((l) => !FENCE_LINE.test(l) && !TABLE_SEPARATOR_ROW.test(l))
    .map((l) => l.replace(HEADING_QUOTE_OR_LIST_MARK, "").replace(/\|/g, " "))
    .join(" ")
    .replace(LINK_OR_IMAGE, "$1")
    .replace(/`+/g, "")
    .replace(EMPHASIS_OUTSIDE_WORDS_AND_PATHS, "$2")
    .replace(/\s+/g, " ").trim();
  return text || null;
}

const lineOf = remembered(plainLine);

function cardLine(s) {
  if (s.state === "done" || (s.state === "seen" && s.outcome && !s.question)) return lineOf(s.outcome) ? { kind: "outcome", line: lineOf(s.outcome) } : null;
  if (s.waitingFor === "permission") return s.command ? { kind: "command", line: s.command } : { kind: "permission", line: null };
  if (s.waitingFor === "subagent") return { kind: "subagent", line: null };
  return lineOf(s.question) ? { kind: "question", line: lineOf(s.question) } : null;
}

const waitsLive = (r) => r.state === "waiting" || asksRest(r);
const waitingGroupRows = (status) => status?.groups?.find((g) => g.id === "waiting")?.rows ?? [];

export function waitingRows(status) {
  return waitingGroupRows(status).filter(waitsLive);
}

export function nextTarget(status, shownId = null) {
  const rows = waitingGroupRows(status).filter((r) => r.tab);
  const i = rows.findIndex((r) => r.sessionId === shownId);
  const after = [...rows.slice(i + 1), ...rows.slice(0, i + 1)];
  return after.find(waitsLive) ?? null;
}

function helpersLine(s, t) {
  const n = (s.children ?? []).filter((c) => c?.state === "working").length;
  return n ? { kind: "helpers", line: t("status.helpers", { n }) } : null;
}

function stoppedLine(s, t) {
  if (s.asleep.cut) return { kind: "stopped", line: t("asleep.cut") };
  return { kind: "stopped", line: [t("asleep.stopped"), lineOf(s.outcome)].filter(Boolean).join(t("sep")) };
}

const updateLine = (update, t) => ({ kind: "update", line: t(updateWord(update), { to: update.to }) });

function asleepLine(s, t) {
  if (s.asleep.update) return updateLine(s.asleep.update, t);
  return s.asleep.stopped ? stoppedLine(s, t) : null;
}

function ownLine(s, t) {
  const asleep = s.asleep ? asleepLine(s, t) : null;
  if (asleep) return asleep;
  if (s.bare) return s.program?.name && s.name !== s.program.name ? {kind: "program", line: s.program.name} : null;
  if (s.state === "waiting" || s.state === "done" || s.state === "seen") return cardLine(s);
  if (s.state === "working") return s.activity ? { kind: "activity", line: t(`chat.doing.${s.activity.key}`, s.activity.params) } : helpersLine(s, t);
  if (s.state === "idle") return lineOf(s.outcome) ? { kind: "outcome", line: lineOf(s.outcome) } : null;
  return null;
}

export const leftWords = (n, t) => t(`chat.left.${pluralForm(n, t("lang.code"))}`, { n });

const STILL_ASKS = new Set(["question", "permission", "command", "subagent"]);

export function rowLine(s, t) {
  const own = ownLine(s, t);
  if (!s.commands || STILL_ASKS.has(own?.kind)) return own;
  return { kind: "outcome", line: [leftWords(s.commands, t), own?.line].filter(Boolean).join(t("sep")) };
}

export function placer(config) {
  const places = new Map();
  const worlds = new Map();
  for (const w of config?.worlds ?? []) {
    worlds.set(w.id, { project: w.name || w.id, ...markOf(w) });
    for (const p of w.projects ?? []) places.set(p.id, { project: p.name || p.id, ...markOf(w) });
  }
  return (s) => (s.coordinates == null ? places.get(s.projectId) : worlds.get(s.coordinates)) ?? { project: null, hue: null };
}

const asksField = (s) => (s.asks ? { asks: s.asks.n } : {});

function baseRow(s, place) {
  return { ...(s.program ? { program: s.program } : {}), sessionId: s.id, tab: s.tab ?? null, state: s.state, name: s.name, ...place(s), projectId: s.projectId ?? null,
    worldId: s.worldId ?? null, ...(s.coordinates != null ? { coordinates: s.coordinates } : {}), shown: s.shown === true, since: asksRest(s) ? s.asks.at : s.lastAt, dismissable: s.state === "done", ...asksField(s), ...(s.parked ? { parked: s.parked } : {}), ...(s.asleep ? { asleep: s.asleep } : {}), ...(s.star ? { star: true } : {}), ...priorityOf(s) };
}


export function buildStatus(sessions, config, { order = "oldest", t = (key) => key, hold = null, by = "state", unfolded = [], now = Date.now() } = {}) {
  const { buckets, sleeping } = statusBuckets(sessions, config, t, { hold });
  const groups = statusGroups(buckets, order);
  const open = new Set(unfolded);
  return { count: buckets.waiting.filter(waitsLive).length, groups: by === "project" ? projectGroups(groups, t, open) : withDays(groups, now, open), sleeping };
}

function withDays(groups, now, open) {
  return groups.map((g) => {
    const days = g.id === "free" ? daysWithOwn(g.rows, now, open) : null;
    return days ? { ...g, days } : g;
  });
}

const OTHER_PROJECT = "other";
const ROW_ORDER = ["waiting", "done", "working", "free"];
const oldest = (rows) => (rows.length ? Math.min(...rows.map((r) => r.since)) : null);
const newest = (rows) => Math.max(...rows.map((r) => r.since));

function projectKey(r) {
  if (r.coordinates != null) return `w:${r.coordinates}`;
  return r.projectId != null && r.project != null ? r.projectId : OTHER_PROJECT;
}

function projectOf(projects, r, t) {
  const key = projectKey(r);
  if (!projects.has(key)) {
    projects.set(key, { key, project: key === OTHER_PROJECT ? t("sidebar.other") : r.project, ...markOf(key === OTHER_PROJECT ? null : r),
      waiting: [], done: [], working: [], free: [] });
  }
  return projects.get(key);
}

const TIER_PENDING = 0;
const TIER_ACTIVE = 1;
const TIER_FREE = 2;

const activeTier = (active) => (active ? TIER_ACTIVE : TIER_FREE);

function shapeProject(p, unfolded) {
  const pending = [...p.waiting, ...p.done];
  const inSight = p.free.filter((r) => r.shown);
  const hidden = p.free.filter((r) => !r.shown);
  const open = unfolded.has(p.key);
  const rows = [...pending, ...p.working, ...inSight];
  const all = [...pending, ...p.working, ...p.free];
  const tier = pending.length ? TIER_PENDING : activeTier(p.working.length + inSight.length);
  return { id: "project", key: p.key, project: p.project, ...markOf(p), rows, folded: hidden, unfolded: open, total: all.length,
    waitsSince: oldest(pending.filter(waitsLive)), tier, pendingSince: oldest(pending), latest: newest(all) };
}

function projectGroups(groups, t, unfolded) {
  const projects = new Map();
  for (const id of ROW_ORDER) for (const r of groups.find((g) => g.id === id)?.rows ?? []) projectOf(projects, r, t)[id].push(r);
  const shaped = [...projects.values()].map((p) => shapeProject(p, unfolded));
  shaped.sort((a, b) => a.tier - b.tier || (a.pendingSince ?? 0) - (b.pendingSince ?? 0) || b.latest - a.latest);
  return shaped.map(({ tier: _t, pendingSince: _p, latest: _l, ...g }) => g);
}

export const HELD_GROUPS = new Set(["waiting", "done"]);

export function groupOfState(state) {
  if (FOLDED.has(state)) return null;
  return state === "idle" || state === "seen" ? "free" : state;
}

export const groupOf = (s) => (asksRest(s) ? "waiting" : groupOfState(s.state));

const heldHere = (s, hold) => HELD_GROUPS.has(hold?.group) && s.id === hold.id;

function statusBuckets(sessions, config, t, { hold }) {
  const hide = config?.sidebar?.hidePreviews === true;
  const place = placer(config);
  const buckets = { waiting: [], working: [], done: [], free: [] };
  let sleeping = 0;
  for (const s of sessions) {
    if (s.archived) continue;
    if (FOLDED.has(s.state)) { sleeping++; continue; }
    const held = !s.asks && heldHere(s, hold);
    const group = held ? hold.group : groupOf(s);
    if (!Object.hasOwn(buckets, group)) continue;
    const row = statusRow(s, place, hide ? null : lineFor(s, t), t);
    buckets[group].push(held ? { ...row, held: true } : row);
  }
  return { buckets, sleeping };
}

const lineFor = (s, t) => (asksRest(s) && s.blocking !== true ? { kind: "question", line: lineOf(s.asks.text) } : rowLine(s, t));

const PARAGRAPHS = /\n[ \t]*\n/;

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s+/m;

function plainParagraph(p) {
  if (!LIST_ITEM.test(p)) return lineOf(p);
  return p.split("\n").map(plainLine).filter(Boolean).join("\n") || null;
}

export function plainText(md) {
  const paragraphs = String(md ?? "").split(PARAGRAPHS).map(plainParagraph).filter(Boolean);
  return paragraphs.length ? paragraphs.join("\n\n") : null;
}

export function fullText(s, t) {
  if (s.bare) return null;
  if (s.state === "working") return rowLine(s, t)?.line ?? null;
  if (s.waitingFor === "permission") return s.command ?? plainText(s.said);
  if (s.state === "waiting" || s.state === "seen") return plainText(s.said) ?? lineOf(s.question) ?? lineOf(s.outcome);
  return plainText(s.said) ?? lineOf(s.outcome);
}

function statusRow(s, place, l, t) {
  const live = s.state === "working" && l?.kind === "activity" ? l.line : null;
  const shown = live ? helpersLine(s, t) : l;
  const row = { ...baseRow(s, place), line: shown?.line ?? null, lineKind: shown?.kind ?? null, blocking: s.blocking === true };
  return s.state === "working" ? { ...row, turnAt: s.turnAt ?? 0, live } : row;
}

function statusGroups(buckets, order) {
  const byAge = order === "newest" ? (a, b) => b.since - a.since : (a, b) => a.since - b.since;
  const latest = (a, b) => b.since - a.since;
  const sorters = {
    waiting: (a, b) => Number(b.blocking) - Number(a.blocking) || byAge(a, b),
    done: latest,
    working: latest,
    free: latest,
  };
  const groups = [];
  for (const id of ["waiting", "done", "working", "free"]) {
    const rows = buckets[id].sort(sorters[id]);
    for (const r of rows) delete r.blocking;
    if (rows.length) groups.push({ id, rows });
  }
  return groups;
}
