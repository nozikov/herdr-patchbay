import { isDayKey } from "./status-days.js";
import { isLevel } from "./priority.js";
import { formerIn, isObj, num, starOf, withRecord } from "./record-base.js";
import { normAsleep, isAsleepRecord, forgetSleep } from "./asleep-store.js";
import { normUpdate } from "./update-left.js";
import { normParked, withoutPark, isParkedRecord } from "./parked-store.js";

const POSITIONS = ["tab", "background", "asleep"];
export const VIEWS = ["terminal", "chat"];

const SIDEBAR_TABS = ["worlds", "status"];
export const STATUS_VIEWS = ["state", "project"];
const REMOVED_AGENTS_TAB = "agents";
const emptyUi = () => ({ collapsedWorlds: [], collapsedProjects: [] });
const emptyStore = () => ({ version: 1, records: {}, ui: emptyUi() });
const MR_ID_MAX = 200;
const IDEA_ID_MAX = 64;
const WORLD_ID_MAX = 200;
const goodWorld = (v) => typeof v === "string" && v.length > 0 && v.length <= WORLD_ID_MAX;
const goodReview = (v) => typeof v === "string" && v.length > 0 && v.length <= MR_ID_MAX;
const goodIdea = (v) => typeof v === "string" && v.length > 0 && v.length <= IDEA_ID_MAX;
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);


function ownTexts(r, out) {
  for (const k of ["name", "task", "projectId", "agent", "herdrStatus", "seat"]) if (typeof r[k] === "string") out[k] = r[k];
  if (typeof r.coordinates === "string" && r.coordinates) out.coordinates = r.coordinates;
  if (typeof r.startedBy === "string" && r.startedBy) out.startedBy = r.startedBy;
  if (typeof r.startedFrom === "string" && r.startedFrom) out.startedFrom = r.startedFrom;
  if (typeof r.slateTried === "string" && r.slateTried) out.slateTried = r.slateTried;
  if (r.noTask === true) out.noTask = true;
  if (r.talk === true) out.talk = true;
  if (Array.isArray(r.seatFlags)) out.seatFlags = strings(r.seatFlags);
}

function normRecord(r) {
  const out = {
    position: POSITIONS.includes(r.position) ? r.position : "asleep",
    archived: typeof r.archived === "boolean" ? r.archived : false,
    seenAt: num(r.seenAt),
    dismissedAt: num(r.dismissedAt),
  };
  ownTexts(r, out);
  if (goodReview(r.review)) out.review = r.review;
  if (goodIdea(r.idea)) out.idea = r.idea;
  if (typeof r.ideaAt === "number" && Number.isFinite(r.ideaAt)) out.ideaAt = r.ideaAt;
  if (VIEWS.includes(r.view)) out.view = r.view;
  if (isLevel(r.priority)) out.priority = r.priority;
  for (const k of ["firstSeenAt", "movedAt", "liveAt", "shownAt", "pinnedAt", "starredAt", "archivedAt", "statusAt", "unreadAt", "finishedAt", "slateTries", "slateTriedAt", "talkDoneAt"]) if (typeof r[k] === "number" && Number.isFinite(r[k])) out[k] = r[k];
  if (formerIn(r.formerIds).length) out.formerIds = formerIn(r.formerIds);
  normParked(r, out);
  normAsleep(r, out);
  normUpdate(r, out);
  return out;
}

function statusChoice(ui, out) {
  if (STATUS_VIEWS.includes(ui.statusView)) out.statusView = ui.statusView;
  if (goodWorld(ui.statusWorld)) out.statusWorld = ui.statusWorld;
}

function tryParse(text) {
  if (typeof text !== "string" || !text) return null;
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObj(raw) || raw.version !== 1 || !isObj(raw.records)) return null;
  const records = {};
  for (const [id, r] of Object.entries(raw.records)) if (isObj(r)) records[id] = normRecord(r);
  const ui = isObj(raw.ui) ? raw.ui : {};
  const out = { collapsedWorlds: strings(ui.collapsedWorlds), collapsedProjects: strings(ui.collapsedProjects) };
  if (SIDEBAR_TABS.includes(ui.tab)) out.tab = ui.tab;
  else if (ui.tab === REMOVED_AGENTS_TAB) out.tab = "status";
  statusChoice(ui, out);
  const days = strings(ui.toggledDays).filter(isDayKey);
  if (days.length) out.toggledDays = days;
  const groups = strings(ui.collapsedGroups);
  if (groups.length) out.collapsedGroups = groups;
  return { version: 1, records, ui: out };
}

export const storeIn = (text) => tryParse(text);

export function parseStore(text, backupText) {
  return tryParse(text) ?? tryParse(backupText) ?? emptyStore();
}

export function serializeStore(store) {
  return `${JSON.stringify(store, null, 2)}\n`;
}

export function stampBare(store, live, now) {
  let next = store;
  for (const a of live ?? []) {
    if (!a.bare) continue;
    const r = next.records?.[a.id];
    const firstSeenAt = r?.firstSeenAt ?? now;
    const status = a.status ?? "idle";
    if (r?.firstSeenAt != null && r.herdrStatus === status) continue;
    next = withRecord(next, a.id, { firstSeenAt, herdrStatus: status,
      statusAt: r?.herdrStatus == null ? r?.statusAt ?? firstSeenAt : now });
  }
  return next;
}

export function relink(store, oldId, newId) {
  const records = { ...store.records };
  if (oldId !== newId && Object.hasOwn(records, oldId)) {
    records[newId] = Object.hasOwn(records, newId) ? { ...records[oldId], ...records[newId] } : { ...records[oldId] };
    delete records[oldId];
    for (const [id, record] of Object.entries(records)) if (record?.startedFrom === oldId) records[id] = { ...record, startedFrom: newId };
  }
  return { ...store, records };
}

export function ensureRecords(store, sessions, now) {
  const own = store?.records ?? {};
  let records = null;
  for (const s of sessions ?? []) {
    if (!s?.id || Object.hasOwn(own, s.id) || (records && Object.hasOwn(records, s.id))) continue;
    records ??= { ...own };
    const r = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
    if (typeof s.agent === "string") r.agent = s.agent;
    r.firstSeenAt = now;
    records[s.id] = r;
  }
  return records ? { ...store, version: 1, records } : store;
}


export const markShown = (store, sessionId, now) => withRecord(store, sessionId, { shownAt: now });

export const pin = (store, sessionId, now) => withRecord(store, sessionId, { pinnedAt: now });
export const toggleStar = (store, sessionId, now) => withRecord(store, sessionId, { starredAt: starOf(store?.records?.[sessionId]).star ? 0 : now });
export const unpin = (store, sessionId) => withRecord(store, sessionId, { pinnedAt: 0 });


export const archive = (store, sessionId, now = Date.now()) => withoutPark(forgetSleep(store, sessionId), sessionId, { archived: true, archivedAt: now });

export function reviveArchived(store, liveIds, now, grace = 30000) {
  const own = store?.records ?? {};
  let next = store;
  for (const id of liveIds ?? []) {
    const r = Object.hasOwn(own, id) ? own[id] : null;
    if (r?.archived && now - (r.archivedAt ?? 0) > grace) next = withRecord(next, id, { archived: false, archivedAt: 0 });
  }
  return next;
}

export const markSeen = (store, sessionId, now) => withRecord(store, sessionId, { seenAt: now });
export const markUnread = (store, sessionId, now) => withRecord(store, sessionId, { unreadAt: now });
export const markRead = (store, sessionId, now) => withRecord(store, sessionId, { seenAt: now, unreadAt: 0 });
export const isUnread = (record) => (record?.unreadAt ?? 0) > (record?.seenAt ?? 0);

export const dismiss = (store, sessionId, now) => withRecord(store, sessionId, { dismissedAt: now, seenAt: now });

export function unpinAutoRecords(store) {
  const own = store?.records ?? {};
  let records = null;
  for (const [id, r] of Object.entries(own)) {
    if (!r || !("projectId" in r) || typeof r.firstSeenAt !== "number" || typeof r.movedAt === "number") continue;
    records ??= { ...own };
    const { projectId: _drop, ...rest } = r;
    records[id] = rest;
  }
  return records ? { ...store, records } : store;
}

export function claimRecord(store, id, choice, now) {
  const { projectId, review, idea, view } = choice ?? {};
  const change = {};
  if (VIEWS.includes(view)) change.view = view;
  if (goodReview(review)) change.review = review;
  if (goodIdea(idea)) { change.idea = idea; change.ideaAt = now; }
  for (const key of ["name", "task", "coordinates", "startedBy", "startedFrom"]) {
    if (typeof choice?.[key] === "string" && choice[key]) change[key] = choice[key];
  }
  if (choice?.talk === true) change.talk = true;
  if (isLevel(choice?.priority)) change.priority = choice.priority;
  if (typeof projectId === "string" && projectId) { change.projectId = projectId; change.movedAt = now; }
  return withRecord(store, id, change);
}

export function rename(store, id, name) {
  const value = typeof name === "string" ? name.trim() : "";
  return value ? withRecord(store, id, { name: value }) : store;
}

export function setTask(store, id, task) {
  const value = typeof task === "string" ? task.trim() : "";
  return withRecord(store, id, value ? { task: value, noTask: false } : { task: null, noTask: true });
}

export const setPriority = (store, id, level) => (isLevel(level) ? withRecord(store, id, { priority: level }) : store);

export function moveTo(store, id, projectId, now) {
  return typeof projectId === "string" && projectId ? withRecord(store, id, { projectId, movedAt: now }) : store;
}

export function setView(store, id, view) {
  if (!id || !VIEWS.includes(view)) return store;
  if (store?.records && Object.hasOwn(store.records, id) && store.records[id]?.view === view) return store;
  return withRecord(store, id, { view });
}

const PRUNE_AGE = 7 * 86400000;
const isKept = (r) => Boolean(r.name || r.task || r.noTask || typeof r.movedAt === "number" || isParkedRecord(r) || isAsleepRecord(r) || r.notes?.length);

export function pruneRecords(store, liveIds, now) {
  const own = store?.records ?? {};
  const live = new Set(liveIds ?? []);
  let records = null;
  const edit = () => (records ??= { ...own });
  for (const [id, r] of Object.entries(own)) {
    if (!r) continue;
    const seen = Math.max(num(r.liveAt), num(r.firstSeenAt));
    if (live.has(id) || !seen) {
      if (r.liveAt !== now) edit()[id] = { ...r, liveAt: now };
      continue;
    }
    if (isKept(r)) continue;
    if (now - seen > PRUNE_AGE) delete edit()[id];
  }
  return records ? { ...store, records } : store;
}
