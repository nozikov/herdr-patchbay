import { toggleView, toggleFollow, toggleFollowWorld, worldOf, TABS } from "../lib/tree.js";
import { ensureRecords, dismiss, pruneRecords, setView, archive, reviveArchived, toggleStar, STATUS_VIEWS } from "../lib/store.js";
import { isParkedRecord, liftParked, snapParked } from "../lib/parked-store.js";
import { actSession } from "../lib/view.js";
import { flagsAfterStop } from "../lib/launch-flags.js";
import { knownId } from "../lib/session-id.js";
import { isDayKey } from "../lib/status-days.js";
import { noteFinished, workingIds } from "../lib/finished.js";
import { saveStore } from "../io.js";
import { showTab } from "./open-tab.js";
import { DRAG_CLICK_MS } from "./rename-drag.js";

const PRUNE_EVERY_MS = 86400000;
export const SAVE_STUCK_MS = 15000;

function toggleFollowed(view, kind, key, openNow) {
  const follow = view.follow;
  if (!view.config?.sidebar?.expandOnlyCurrent || !follow) return false;
  if (kind === "project") view.follow = toggleFollow(follow, key, openNow);
  else if (kind === "world" && key === worldOf(view.config, follow.project)) view.follow = toggleFollowWorld(follow, openNow);
  else return false;
  return true;
}

function keepUi(view, change, cx) {
  view.store = { ...view.store, ui: { ...(view.store.ui ?? {}), ...change } };
  view.dirty = true;
  cx.notify();
  cx.spawn(async () => view.flush());
}

export function commit(view, cx) {
  view.dirty = true;
  view.publish();
  cx.notify();
  cx.spawn(async () => view.flush());
}

function flipIn(view, key, id, cx) {
  if (typeof id !== "string" || !id) return;
  const set = (view[key] ??= new Set());
  if (set.has(id)) set.delete(id); else set.add(id);
  cx.notify();
}

async function wroteStore(view) {
  try { await view.writeStore(view.store); return true; } catch (e) {
    view.dirty = true;
    console.log(`patchbay: store not saved: ${e?.message ?? e}`);
    return false;
  }
}

function writtenOver(lateView) {
  lateView.dirty = true;
  return lateView.flush();
}

function flagsToReturnWith(view, s, { seatFlags }) {
  const running = view.logs.get(s.id)?.facts?.running;
  return seatFlags && running ? flagsAfterStop(s.agent, seatFlags, running, false) : undefined;
}

export const recordMethods = {
  async keepRecords() {
    this.live = this.snapshot();
    this.followIds(this.live);
    this.dropBare(this.live);
    this.claimPending();
    const now = Date.now();
    const sessions = this.sessions();
    let next = noteFinished(ensureRecords(this.store, sessions, now), sessions, this.wasWorking ?? new Set(), now);
    this.wasWorking = workingIds(sessions);
    const liveIds = this.live.map((a) => a.id);
    next = reviveArchived(next, liveIds, now);
    next = liftParked(next, sessions, new Map([...this.logs].map(([id, log]) => [id, log?.facts?.ownChatAt])));
    const read = new Set([...this.logs].filter(([, log]) => log?.facts).map(([id]) => id));
    next = snapParked(next, sessions, new Map(sessions.map((s) => [s.id, knownId(s.id)])), now, { readIds: read, flagsOf: (s, record) => flagsToReturnWith(this, s, record) });
    if (this.pidsOk && now - this.prunedAt >= PRUNE_EVERY_MS) {
      this.prunedAt = now;
      next = pruneRecords(next, this.live.map((a) => a.id), now);
    }
    if (next !== this.store) {
      this.store = next;
      this.dirty = true;
      await this.flush();
    }
    this.retryParkedConvs(sessions);
  },

  async flush() {
    if (this.saving && Date.now() - this.savingAt < SAVE_STUCK_MS) return;
    if (this.saving) this.dirty = true;
    const mine = this.savingBy = Symbol("save");
    this.saving = true;
    while (this.dirty && this.savingBy === mine) {
      this.savingAt = Date.now();
      this.dirty = false;
      if (!(await wroteStore(this))) break;
    }
    if (this.savingBy === mine) this.saving = false;
    else await writtenOver(this);
  },

  writeStore(store) {
    return saveStore(store);
  },

  open(target, cx) {
    if (!target?.tab && (this.isAsleep(target?.id) || isParkedRecord(this.store?.records?.[target?.id]))) { cx.spawn(() => this.parkResume(target.id)); return; }
    if (!target?.tab) return;
    showTab(target.tab);
  },

  dismiss(id, cx) {
    this.store = dismiss(this.store, id, Date.now());
    this.dirty = true;
    if (this.hovered === id) this.hovered = null;
    if (this.hold?.id === id) this.hold = { ...this.hold, group: null };
    cx.notify();
    cx.spawn(async () => this.flush());
  },

  star(id, cx) {
    this.store = toggleStar(this.store, id, Date.now());
    commit(this, cx);
  },

  hover(id, on, cx, field = "hovered") {
    let next = this[field];
    if (on) next = id;
    else if (next === id) next = null;
    if (next === this[field]) return;
    this[field] = next;
    cx.notify();
  },

  setTab(id, cx) {
    if (!TABS.includes(id) || id === this.tab) return;
    this.tab = id;
    this.hovered = null;
    keepUi(this, { tab: id }, cx);
  },

  setStatusView(view, cx) {
    this.worldsOpen = false;
    if (!STATUS_VIEWS.includes(view) || view === (this.store.ui?.statusView ?? "state")) { cx.notify(); return; }
    this.hovered = null;
    keepUi(this, { statusView: view }, cx);
  },

  setStatusWorld(id, cx) {
    this.worldsOpen = false;
    this.hovered = null;
    keepUi(this, { statusWorld: id }, cx);
  },

  toggleWorldList(cx) {
    this.worldsOpen = this.worldsOpen !== true;
    cx.notify();
  },

  toggleFold(key, cx) {
    if (typeof key !== "string" || !key) return;
    if (isDayKey(key)) { this.toggleDay(key, cx); return; }
    const was = this.unfolded ?? [];
    this.unfolded = was.includes(key) ? was.filter((k) => k !== key) : [...was, key];
    cx.notify();
  },

  toggleDay(key, cx) {
    const was = this.store.ui?.toggledDays ?? [];
    const toggledDays = was.includes(key) ? was.filter((k) => k !== key) : [...was, key];
    keepUi(this, { toggledDays }, cx);
  },

  toggle(kind, key, openNow, cx) {
    if (Date.now() - (this.dragAt ?? 0) < DRAG_CLICK_MS) return;
    if (toggleFollowed(this, kind, key, openNow)) {
      cx.notify();
      return;
    }
    const ui = this.store.ui ?? {};
    const next = toggleView({ ...ui, ...this.opened }, kind, key, openNow);
    this.opened = { openedWorlds: next.openedWorlds, openedProjects: next.openedProjects };
    this.store = { ...this.store, ui: { ...ui, collapsedWorlds: next.collapsedWorlds, collapsedProjects: next.collapsedProjects,
      collapsedGroups: next.collapsedGroups ?? [] } };
    this.dirty = true;
    cx.notify();
    cx.spawn(async () => this.flush());
  },

  finished(id, cx) {
    if (typeof id !== "string" || !id) return;
    this.store = archive(this.store, id, Date.now());
    commit(this, cx);
  },

  viewAct(a, cx) {
    const next = setView(this.store, actSession(a, this.live), a.view);
    if (next === this.store) return;
    this.store = next;
    this.dirty = true;
    this.publish();
    cx.spawn(async () => this.flush());
  },

  toggleChildren(id, cx) {
    flipIn(this, "openChildren", id, cx);
  },
};
