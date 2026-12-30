import { num, isObj, withRecord } from "./record-base.js";
import { isAsleepRecord } from "./asleep-store.js";

const LEFT_TEXT = ["address", "tab", "space", "from", "to"];
const textOrNull = (v) => (typeof v === "string" && v ? v : null);

export function normUpdate(r, out) {
  if (num(r.updatedAt) > 0) out.updatedAt = r.updatedAt;
  if (!isObj(r.updateLeft) || !isAsleepRecord(r)) return;
  out.updateLeft = { ...Object.fromEntries(LEFT_TEXT.map((k) => [k, textOrNull(r.updateLeft[k])])), at: num(r.updateLeft.at), failed: r.updateLeft.failed === true };
}

export const updateLeftOf = (record) => (isAsleepRecord(record) && isObj(record.updateLeft) ? record.updateLeft : null);
export const updateFailed = (record) => updateLeftOf(record)?.failed === true;

export const UNOPENED = "unopened";
const UNTIL_OPENED = Number.MAX_SAFE_INTEGER;

export function unopened(store) {
  return Object.entries(store?.records ?? {}).filter(([, r]) => updateFailed(r) && !r.archived)
    .map(([id, r]) => ({ id, address: r.updateLeft.address, worldId: r.coordinates ?? null, at: r.updateLeft.at, phase: UNOPENED, until: UNTIL_OPENED }));
}

export const leaveMark = (store, id, left) => withRecord(store, id, { updatedAt: left.at, updateLeft: { ...left, failed: false } });
export const markFailed = (store, id) => withRecord(store, id, { updateLeft: { ...store.records[id].updateLeft, failed: true } });

export function withoutMark(store, id) {
  if (!store?.records?.[id]?.updateLeft) return store;
  const next = withRecord(store, id, {});
  delete next.records[id].updateLeft;
  return next;
}
