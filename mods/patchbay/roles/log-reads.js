import { isBareId } from "../lib/live.js";
import { pidSessions, writeLoopErrors } from "../io.js";
import { inOneTick } from "./now.js";

const REFRESH_GAP_MS = 3000;
const READS_AT_ONCE = 3;
const LOOP_ERRORS_KEPT = 50;
const SHOW_STUCK_MS = 5000;
export const STEP_MS = 15000;

export function noteFailure(view, where, e) {
  const message = String(e?.message ?? e);
  view.counts.failures = (view.counts.failures ?? 0) + 1;
  view.counts.lastError = message;
  view.loopErrors = [...(view.loopErrors ?? []), { at: Date.now(), where, message, stack: String(e?.stack ?? "") }].slice(-LOOP_ERRORS_KEPT);
  writeLoopErrors(JSON.stringify(view.loopErrors, null, 1));
}

function startNextReadFresh(view, id) {
  const log = view.logs.get(id);
  if (log) view.logs.set(id, { ...log, offset: null, parser: null, meta: null });
}

function spawned(view, cx, body) {
  try { cx.spawn(body); return true; } catch (e) {
    noteFailure(view, "spawn", e);
    view.readsFrom = Date.now() + REFRESH_GAP_MS;
    return false;
  }
}

async function keepRead(view) {
  try {
    await inOneTick(() => view.keepRecords());
    if (view.dirty) await view.flush();
  } catch (e) { noteFailure(view, "records", e); }
}

async function publishRead(view, cx) {
  await cx.sleep(0);
  try { view.publish(); } catch (e) { noteFailure(view, "publish", e); }
  cx.notify();
}

async function showReads(view, cx) {
  const upTo = view.readsDone, changedUpTo = view.changesRead ?? 0;
  await keepRead(view);
  if (changedUpTo > (view.changesShown ?? 0)) await publishRead(view, cx);
  view.readsShown = Math.max(view.readsShown ?? 0, upTo);
  view.changesShown = Math.max(view.changesShown ?? 0, changedUpTo);
}

const unshown = (view) => (view.readsDone ?? 0) > (view.readsShown ?? 0);

function showSoon(view, now, cx) {
  if (!unshown(view) || (view.showing && now - view.showing.at < SHOW_STUCK_MS)) return;
  const lease = view.showing = { at: now };
  const started = spawned(view, cx, async (cx) => {
    while (view.showing === lease && unshown(view)) {
      lease.at = Date.now();
      await showReads(view, cx);
    }
    if (view.showing === lease) view.showing = null;
  });
  if (!started) view.showing = null;
}

function leaseOf(now) {
  const lease = { at: now, step: "starting", limit: STEP_MS };
  lease.reach = (step, limit = STEP_MS) => { Object.assign(lease, { at: Date.now(), step, limit }); };
  return lease;
}

function endRead(view, id, changed, cx) {
  view.reading.delete(id);
  view.readsDone = (view.readsDone ?? 0) + 1;
  if (changed) view.changesRead = (view.changesRead ?? 0) + 1;
  showSoon(view, Date.now(), cx);
  view.readDue(cx);
}

function startRead(view, id, now, cx) {
  const lease = leaseOf(now), held = () => view.reading.get(id) === lease;
  view.reading.set(id, lease);
  const started = spawned(view, cx, async (cx) => {
    let changed = false;
    try { changed = (await view.refresh(cx, id, lease.reach)) === true; } catch (e) {
      noteFailure(view, "refresh", e);
      if (held()) startNextReadFresh(view, id);
    }
    if (held()) endRead(view, id, changed, cx);
  });
  if (!started) { view.reading.delete(id); return false; }
  view.due.delete(id);
  view.last.set(id, now);
  view.counts.refreshes++;
  return true;
}

async function takePids(view, asked) {
  const pids = await pidSessions();
  if (asked < (view.pidsTaken ?? 0)) return;
  Object.assign(view, { pids, pidsOk: true, pidsTaken: asked });
}

function startPids(view, now, cx) {
  if (!view.needPids || now - (view.pidsAt ?? 0) < REFRESH_GAP_MS) return;
  view.pidsAt = now;
  view.needPids = false;
  const started = spawned(view, cx, async () => {
    try { await takePids(view, now); } catch {}
    try { view.tick(); } catch (e) { noteFailure(view, "tick", e); }
  });
  if (!started) view.needPids = true;
}

function dropStuck(view, now) {
  for (const [id, lease] of view.reading) {
    if (now - lease.at < lease.limit) continue;
    view.reading.delete(id);
    noteFailure(view, "stuck", new Error(`log ${id} stood at "${lease.step}" for ${now - lease.at} ms`));
    startNextReadFresh(view, id);
  }
}

function dueNow(view, now) {
  const shown = new Set(view.live.filter((a) => a.shown).map((a) => a.id));
  const due = [...view.due].filter(([id, at]) => at <= now && !view.reading.has(id)).map(([id]) => id);
  const taken = [...view.reading.keys()].filter((id) => !shown.has(id)).length;
  return due.find((id) => shown.has(id)) ?? (taken < READS_AT_ONCE ? due[0] : null) ?? null;
}

function nextDue(view) {
  let next = Infinity;
  for (const [id, at] of view.due) if (!view.reading.has(id)) next = Math.min(next, at);
  return Math.max(next, view.readsFrom ?? 0);
}

function planRead(view) {
  const cx = view.readCx, at = nextDue(view), plans = (view.readPlans ??= new Set());
  if (!cx || at === Infinity || [...plans].some((planned) => planned <= at)) return;
  plans.add(at);
  cx.timer.after(Math.max(0, at - Date.now()), (cx) => {
    plans.delete(at);
    view.readDue(cx);
  });
}

function startDue(view, now, cx) {
  startPids(view, now, cx);
  for (let id = dueNow(view, now); id !== null && startRead(view, id, now, cx);) id = dueNow(view, now);
}

export const logReadMethods = {
  request(id) {
    if (isBareId(id)) return;
    this.counts.requests++;
    if (!this.due.has(id)) this.due.set(id, Math.max(Date.now(), (this.last.get(id) ?? 0) + REFRESH_GAP_MS));
    planRead(this);
  },

  readDue(cx) {
    if (!this.loaded) return;
    const now = Date.now();
    dropStuck(this, now);
    showSoon(this, now, cx);
    if (now >= (this.readsFrom ?? 0)) startDue(this, now, cx);
    if (this.reading.size < READS_AT_ONCE) planRead(this);
  },
};
