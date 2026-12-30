import { flagsOfUnknownMode, namesItsRights } from "./launch-flags.js";
import { rowLine, placer } from "./status-tree.js";
import { SAID_MAX, cutSaid, isParkedRecord, parkedFlags } from "./parked-store.js";
import { placeOf, UNTITLED } from "./session-merge.js";
import { coordinatedWorld } from "./coordinator.js";
import { resumeOf } from "./history-agents.js";
import { agentProgram } from "./asleep.js";
import { isAsleepRecord, stoppedMark } from "./asleep-store.js";
import { priorityOf } from "./priority.js";
import { freeDays } from "./status-days.js";
import { formerOf, starOf, talkOf } from "./record-base.js";

export const COLUMNS = ["idle", "working", "others", "mine", "done"];
export const SESSIONS_TAB = "sessions";
const ASLEEP = new Set(["sleeping", "lost"]);
const LINE_KEYS = { permission: "queue.permission", subagent: "queue.subagent" };
const OTHER_WORLD = "other";
export { SAID_MAX };

export const isParked = (s) => Boolean(s?.parked);

export function columnOf(s) {
  if (isParked(s) && s.state !== "waiting") return "others";
  if (s.state === "working") return "working";
  if (s.state === "waiting") return "mine";
  return s.state === "done" ? "done" : "idle";
}

export function parkedTip(parked, age, t) {
  const reason = String(parked?.reason ?? "").trim();
  return reason ? t("parked.tip", { reason, age }) : t("parked.tip.bare", { age });
}

function wordsOf(s, t) {
  const l = rowLine(s, t);
  if (!l) return null;
  return l.line ?? (LINE_KEYS[l.kind] ? t(LINE_KEYS[l.kind]) : null);
}

const sinceOf = (s) => (s.parked ? s.parked.at : s.lastAt) ?? 0;
const wordsFor = (s, t) => (s.parked && s.state !== "waiting" ? null : wordsOf(s, t));

const stateFields = (s) => ({ projectId: s.projectId ?? null, ...(s.coordinates != null ? { coordinates: s.coordinates } : {}),
  startedBy: s.startedBy ?? null, startedFrom: s.startedFrom ?? null,
  waitingFor: s.waitingFor ?? null, command: s.command ?? null, address: s.address ?? null, dir: s.dir ?? s.cwd ?? null, ...(s.star ? { star: true } : {}), ...priorityOf(s),
  ...(s.talk ? { talk: true, ...(s.talkDoneAt ? { talkDoneAt: s.talkDoneAt } : {}) } : {}), ...(s.formerIds ? { formerIds: s.formerIds } : {}) });

function cardOf(s, place, t) {
  const parked = s.parked ?? null;
  return { id: s.id, tab: s.tab ?? null, column: columnOf(s), name: s.name, ...place(s), worldId: s.worldId ?? OTHER_WORLD, task: s.task ?? null,
    state: s.state, program: s.program ?? null, parked, ...(parked ? { news: s.news ?? null } : {}), words: wordsFor(s, t), since: sinceOf(s),
    asleep: !parked && ASLEEP.has(s.state), seenAt: s.seenAt ?? 0, branch: s.branch ?? null, said: cutSaid(s.said), notes: s.notes ?? [], closed: false,
    ...(s.rests ? { rests: true } : {}), ...(s.asleep?.stopped ? { stopped: { at: s.asleep.at, cut: s.asleep.cut } } : {}), ...stateFields(s) };
}

export function sessionCards(sessions, config, t = (key) => key) {
  const place = placer(config);
  return (sessions ?? []).filter((s) => !s.archived).map((s) => cardOf(s, place, t));
}

function closedSession(id, record, config) {
  const snap = record.parkedSnap ?? { projectId: record.projectId ?? null, task: record.task ?? null, cwd: null };
  const led = coordinatedWorld(config, record, snap.cwd);
  const place = led ? { worldId: led, projectId: null, coordinates: led } : placeOf(config, { projectId: snap.projectId }, snap.cwd);
  return { id, name: snap.name || record.name || UNTITLED, ...place, task: snap.task, state: "closed", program: agentProgram(snap.agent),
    startedBy: record.startedBy ?? null, startedFrom: record.startedFrom ?? null, ...starOf(record), ...priorityOf(record), ...talkOf(record), ...formerOf(record),
    branch: snap.branch, said: snap.said, parked: { at: record.parkedAt, reason: record.parkedReason ?? "" }, notes: record.notes ?? [], seenAt: record.seenAt ?? 0 };
}

const isResumable = (snap) => Boolean(snap?.cwd && resumeOf({ agent: snap.agent, id: snap.conv }));

const viewKept = (record) => (record.view ? { view: record.view } : {});

const isFromBeforeLastRights = ({ agent, flags, stopped }) => (stopped ? !stopped.lastRights : false) || !namesItsRights(agent, flags);
const flagsKept = (snap) => (isFromBeforeLastRights(snap) ? flagsOfUnknownMode(snap.agent, snap.flags) : snap.flags);

function wakeRequestOf(id, record) {
  const { agent, cwd, tabName } = record.asleepSnap, flags = flagsKept(record.asleepSnap);
  if (record.archived || !cwd || !resumeOf({ agent, id })) return null;
  return { kind: "resume", agent, id, cwd, name: record.name ?? tabName ?? null, task: record.task ?? null, projectId: record.projectId ?? null, parkedFrom: id,
    ...viewKept(record), ...(flags ? { flags } : {}) };
}

export function resumeRequestOf(id, record) {
  if (isAsleepRecord(record)) return wakeRequestOf(id, record);
  const snap = record?.parkedSnap;
  if (!isParkedRecord(record) || record.archived || !isResumable(snap)) return null;
  return { kind: "resume", agent: snap.agent, id: snap.conv, cwd: snap.cwd, name: snap.name ?? record.name ?? null, task: snap.task,
    projectId: snap.projectId, parkedFrom: id, ...viewKept(record), flags: parkedFlags(record) };
}

export function closedWord(card) {
  if (card.stopped) return "sessions.stopped";
  return card.slept ? "sessions.slept" : "sessions.closed";
}

export function closedCards(store, liveIds, config, t = (key) => key) {
  const place = placer(config);
  const live = new Set(liveIds ?? []);
  const cards = [];
  for (const [id, record] of Object.entries(store?.records ?? {})) {
    if (live.has(id) || record?.archived || !isParkedRecord(record)) continue;
    const resumable = isResumable(record.parkedSnap);
    const stopped = stoppedMark(record);
    cards.push({ ...cardOf(closedSession(id, record, config), place, t), tab: null, closed: true, resumable, gone: !resumable, ...(isAsleepRecord(record) ? { sleeping: true } : {}), ...(stopped ? { stopped } : {}) });
  }
  return cards;
}

export function blockedCoordinator(store, liveIds, config, worldId) {
  const own = closedCards(store, liveIds, config).filter((card) => card.coordinates === worldId && card.resumable && !card.sleeping);
  const [card] = own.sort((a, b) => b.since - a.since);
  return card ? { ...card, state: "idle", lastAt: card.since, asleep: null, children: [] } : null;
}

const sleptCard = (card) => ({ ...card, tab: null, closed: true, slept: true, resumable: true, gone: false });

function sleptCards(asleep, config, t) {
  const sleptAt = new Map(asleep.map((s) => [s.id, s.asleep?.at ?? null]));
  return sessionCards(asleep.filter((s) => !s.parked), config, t).map((card) => ({ ...sleptCard(card), sleptAt: sleptAt.get(card.id) }));
}

export function boardCards(store, sessions, config, t = (key) => key, asleep = []) {
  const records = store?.records ?? {};
  const settling = (s) => s.bare && isParkedRecord(records[records[s.id]?.parkedFrom]);
  const live = sessions ?? [];
  return [...sessionCards(live.filter((s) => !settling(s)), config, t), ...sleptCards(asleep, config, t), ...closedCards(store, live.map((s) => s.id), config, t)];
}

const hayOf = (card) => [card.name, card.project, card.task, card.parked?.reason, card.words].filter(Boolean).join("\n").toLowerCase();
const longestFirst = (a, b) => a.since - b.since;
const freshFirst = (a, b) => b.since - a.since;
const newsFirst = (a, b) => Number(Boolean(b.news)) - Number(Boolean(a.news)) || longestFirst(a, b);
const ORDER = { others: newsFirst, mine: longestFirst };
const NO_DAYS = new Set();

function columnFor(id, cards, { open, now, days: toggled, searching }) {
  const mine = cards.filter((x) => x.column === id).sort(ORDER[id] ?? freshFirst);
  const awake = mine.filter((x) => !x.asleep), asleep = mine.filter((x) => x.asleep);
  const days = id === "idle" && !searching && now != null ? freeDays(awake, now, toggled) : null;
  return { id, count: mine.length, cards: open ? [...awake, ...asleep] : awake, days, asleep: open ? asleep : [], more: { asleep: open ? 0 : asleep.length } };
}

export function sessionsWorlds(config, cards, t = (key) => key) {
  const worlds = (config?.worlds ?? []).map((w) => ({ id: w.id, name: w.name, ...(w.pic ? { pic: w.pic } : {}) }));
  if ((cards ?? []).some((c) => c.worldId === OTHER_WORLD)) worlds.push({ id: OTHER_WORLD, name: t("sidebar.other") });
  return worlds;
}

export function buildSessionsBoard(cards, { world = null, query = "", expanded = new Set(), now = null, days = NO_DAYS } = {}) {
  const q = query.trim().toLowerCase();
  const shown = (cards ?? []).filter((x) => (world == null || x.worldId === world) && (!q || hayOf(x).includes(q)));
  return { searching: Boolean(q), columns: COLUMNS.map((id) => columnFor(id, shown, { open: Boolean(q) || expanded.has(id), now, days, searching: Boolean(q) })) };
}
