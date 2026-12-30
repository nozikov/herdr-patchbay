import { goodFlags, isObj, num, withRecord } from "./record-base.js";
import { cutSaid, parkedFlags } from "./parked-store.js";

const SNAP_TEXT = ["name", "projectId", "worldId", "agent", "cwd", "branch", "said", "icon"];

export const isAsleepRecord = (record) => num(record?.asleepAt) > 0 && isObj(record.asleepSnap);

const stoppedOf = (v) => (isObj(v.stopped) ? { stopped: { cut: v.stopped.cut === true, ...(v.stopped.lastRights === true ? { lastRights: true } : {}) } } : {});
const knowsNoFlags = (v) => isObj(v.stopped) && Array.isArray(v.flags) && v.flags.length === 0;
const snapOf = (v) => ({ ...Object.fromEntries(SNAP_TEXT.map((k) => [k, typeof v[k] === "string" ? v[k] : null]).filter(([k, text]) => k !== "icon" || text)), lastAt: num(v.lastAt),
  ...(goodFlags(v.flags) || knowsNoFlags(v) ? { flags: v.flags } : {}), ...(typeof v.tabName === "string" ? { tabName: v.tabName } : {}), ...stoppedOf(v) });

export function normAsleep(r, out) {
  if (!isAsleepRecord(r)) return;
  out.asleepAt = r.asleepAt;
  out.asleepSnap = snapOf(r.asleepSnap);
}

export const fallAsleep = (store, s, { cwd, flags, tabName, stopped }, now) =>
  withRecord(store, s.id, { asleepAt: now, asleepSnap: snapOf({ ...s, cwd, flags, tabName, stopped, icon: s.program?.icon, said: cutSaid(s.said) }) });

export function fallStopped(store, s, { cwd, flags, tabName, cut, at }, now) {
  const slept = fallAsleep(store, s, { cwd, flags, tabName, stopped: { cut, lastRights: true } }, at);
  return cut ? withRecord(slept, s.id, { unreadAt: now, finishedAt: 0 }) : slept;
}

export const stoppedMark = (record) => (isAsleepRecord(record) && record.asleepSnap.stopped ? { at: record.asleepAt, cut: record.asleepSnap.stopped.cut } : null);

function withoutSleep(store, id, change) {
  const next = withRecord(store, id, change);
  delete next.records[id].asleepAt;
  delete next.records[id].asleepSnap;
  delete next.records[id].updateLeft;
  return next;
}

export const forgetSleep = (store, id, change = {}) => (isAsleepRecord(store?.records?.[id]) ? withoutSleep(store, id, change) : store);

const comesBack = (record) => isObj(record?.updateLeft) && record.updateLeft.failed !== true;

export function wakeLive(store, live, closing, now) {
  let next = store;
  for (const a of live ?? []) if (!closing?.has(a.id) && !comesBack(store?.records?.[a.id])) next = forgetSleep(next, a.id, { shownAt: now, ...(stoppedMark(next?.records?.[a.id])?.cut ? { unreadAt: 0 } : {}) });
  return next;
}

export function leftAsleep(store, id, now) {
  const record = store?.records?.[id], snap = record?.parkedSnap;
  if (isAsleepRecord(record) || !snap?.cwd || snap.conv !== id) return store;
  return fallAsleep(store, { ...snap, id, lastAt: snap.at }, { cwd: snap.cwd, flags: parkedFlags(record), tabName: snap.name ?? undefined }, now);
}

export function parkedWhileAsleep(store, id, now) {
  const record = store?.records?.[id];
  if (!isAsleepRecord(record) || isObj(record.parkedSnap)) return store;
  const { lastAt: _lastAt, ...snap } = record.asleepSnap;
  return withRecord(store, id, { parkedSnap: { ...snap, task: record.task ?? null, conv: id, at: now } });
}
