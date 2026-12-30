import { flagsOfUnknownMode } from "./launch-flags.js";
import { goodFlags, isObj, num, withRecord } from "./record-base.js";

export const PARK_LIMITS = { reason: 500, note: 2000, notes: 100 };
export const SAID_MAX = 4000;
const SNAP_TEXT = ["name", "projectId", "worldId", "task", "agent", "cwd", "branch", "conv", "said"];
const textOrNull = (v) => v == null || typeof v === "string";
const goodSnap = (v) => isObj(v) && typeof v.at === "number" && Number.isFinite(v.at) && SNAP_TEXT.every((k) => textOrNull(v[k]));
const snapOf = (v) => ({ ...Object.fromEntries(SNAP_TEXT.map((k) => [k, v[k] ?? null])), at: v.at, ...(goodFlags(v.flags) ? { flags: v.flags } : {}) });

export function cutSaid(said) {
  if (typeof said !== "string") return null;
  if (said.length <= SAID_MAX) return said;
  const points = Array.from(said);
  return points.length > SAID_MAX ? `${points.slice(0, SAID_MAX - 1).join("")}…` : said;
}

const goodNote = (n) => isObj(n) && typeof n.at === "number" && Number.isFinite(n.at) && typeof n.text === "string" && n.text.length > 0;

export function normParked(r, out) {
  if (typeof r.parkedAt === "number" && Number.isFinite(r.parkedAt)) out.parkedAt = r.parkedAt;
  if (typeof r.parkedReason === "string") out.parkedReason = r.parkedReason;
  if (Array.isArray(r.notes)) out.notes = r.notes.filter(goodNote).map((n) => ({ at: n.at, text: n.text }));
  if (goodSnap(r.parkedSnap)) out.parkedSnap = snapOf(r.parkedSnap);
}

export const parkedFlags = ({ parkedSnap: { agent, flags }, seatFlags }) => flags ?? flagsOfUnknownMode(agent, seatFlags) ?? [];

export const isParkedRecord = (record) => num(record?.parkedAt) > 0;

export function withoutPark(store, id, change = {}) {
  const next = withRecord(store, id, { parkedAt: 0, parkedReason: "", ...change });
  delete next.records[id].parkedSnap;
  return next;
}

export const park = (store, id, reason, now) =>
  withRecord(store, id, { parkedAt: now, parkedReason: String(reason ?? "").slice(0, PARK_LIMITS.reason) });

export const unpark = (store, id) => withoutPark(store, id);

const talkFields = ({ talkDoneAt }) => ({ talk: true, ...(talkDoneAt ? { talkDoneAt } : {}) });

const KEPT_ON_MOVE = ["startedBy", "startedFrom", "priority"];

export function moveParked(store, fromId, toId) {
  const from = store?.records?.[fromId];
  if (fromId === toId || !isParkedRecord(from)) return store;
  const notes = [...(store.records[toId]?.notes ?? []), ...(from.notes ?? [])].slice(-PARK_LIMITS.notes);
  const next = withRecord(store, toId, { parkedAt: from.parkedAt, parkedReason: from.parkedReason ?? "", notes });
  for (const key of KEPT_ON_MOVE) if (from[key]) next.records[toId][key] = from[key];
  if (from.starredAt > 0) next.records[toId].starredAt = from.starredAt;
  if (from.talk) Object.assign(next.records[toId], talkFields(from));
  if (from.parkedSnap && !next.records[toId].parkedSnap) next.records[toId].parkedSnap = from.parkedSnap;
  delete next.records[fromId];
  return next;
}

export function claimParked(store, id, fromId, { waitsForId, agent }) {
  if (typeof fromId !== "string" || !fromId) return store;
  if (waitsForId) return withRecord(store, id, { parkedFrom: fromId });
  const snapAgent = store?.records?.[fromId]?.parkedSnap?.agent ?? null;
  return snapAgent && snapAgent === agent ? moveParked(store, fromId, id) : store;
}

export function withParkedConv(store, id, conv) {
  const record = store?.records?.[id];
  if (!conv || !isParkedRecord(record) || !isObj(record.parkedSnap) || record.parkedSnap.conv) return store;
  return withRecord(store, id, { parkedSnap: { ...record.parkedSnap, conv } });
}

export function settleParkedFrom(store, id) {
  const fromId = store?.records?.[id]?.parkedFrom;
  if (typeof fromId !== "string") return store;
  const next = withRecord(store, id, {});
  delete next.records[id].parkedFrom;
  return moveParked(next, fromId, id);
}

export function addNote(store, id, text, now) {
  const value = typeof text === "string" ? text.trim().slice(0, PARK_LIMITS.note) : "";
  if (!value) return store;
  const own = store?.records?.[id]?.notes;
  const notes = [...(Array.isArray(own) ? own : []), { at: now, text: value }].slice(-PARK_LIMITS.notes);
  return withRecord(store, id, { notes });
}

function eachParked(store, sessions, step) {
  const own = store?.records ?? {};
  let next = store;
  for (const s of sessions ?? []) {
    const record = Object.hasOwn(own, s?.id) ? own[s.id] : null;
    if (isParkedRecord(record)) next = step(next, s, record);
  }
  return next;
}

export const liftParked = (store, sessions, ownWordsAt) =>
  eachParked(store, sessions, (next, s, record) => ((ownWordsAt?.get(s.id) ?? 0) > record.parkedAt ? unpark(next, s.id) : next));

function snapFor(s, conv, now, flags) {
  const fresh = { name: s.name, projectId: s.projectId, worldId: s.worldId, task: s.task, agent: s.agent, cwd: s.cwd, branch: s.branch, conv, said: cutSaid(s.said), at: now, flags };
  return snapOf(fresh);
}

const sameFlags = (a, b) => (a ?? []).join("\n") === (b ?? []).join("\n");
const sameSnap = (a, b) => isObj(a) && SNAP_TEXT.every((k) => a[k] === b[k]) && sameFlags(a.flags, b.flags);
const flagsNow = (old, fresh) => ((fresh.flags ?? old.flags) ? { flags: fresh.flags ?? old.flags } : {});

function keptSnap(old, fresh, guessedName) {
  const kept = Object.fromEntries(SNAP_TEXT.map((k) => [k, fresh[k] ?? old[k] ?? null]));
  if (guessedName && old.name) kept.name = old.name;
  return { ...kept, at: fresh.at, ...flagsNow(old, fresh) };
}

const FROZEN_WHILE_WORKING = new Set(["name", "said"]);

function workingSnap(old, fresh) {
  const kept = Object.fromEntries(SNAP_TEXT.map((k) => [k, FROZEN_WHILE_WORKING.has(k) ? old[k] ?? null : old[k] ?? fresh[k] ?? null]));
  return { ...kept, at: fresh.at, ...flagsNow(old, fresh) };
}

const nextSnap = (old, fresh, working, guessedName) => (working ? workingSnap(old, fresh) : keptSnap(old, fresh, guessedName));

function snapStep(convById, now, { readIds, flagsOf }) {
  return (next, s, record) => {
    const old = isObj(record.parkedSnap) ? record.parkedSnap : null;
    const fresh = snapFor(s, convById?.get(s.id) ?? null, now, flagsOf?.(s, record));
    const guessedName = !record.name && Boolean(readIds) && !readIds.has(s.id);
    const snap = old ? nextSnap(old, fresh, s.state === "working", guessedName) : fresh;
    return sameSnap(old, snap) ? next : withRecord(next, s.id, { parkedSnap: snap });
  };
}

export const snapParked = (store, sessions, convById, now, known = {}) => eachParked(store, sessions, snapStep(convById, now, known));
