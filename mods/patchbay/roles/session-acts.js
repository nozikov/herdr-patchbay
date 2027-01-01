import { shared, setShared } from "herdr";
import { unpark } from "../lib/parked-store.js";
import { setPriority } from "../lib/store.js";
import { withRecord } from "../lib/record-base.js";
import { commit } from "./records.js";
import { SESSION_ACTS } from "./shared.js";

const ACTS_KEPT = 20;
export const ACT_LATE_MS = 30000;

function posted() {
  const acts = shared(SESSION_ACTS);
  return Array.isArray(acts) ? acts : [];
}

export function postAct(kind, id, more = {}) {
  const acts = posted();
  setShared(SESSION_ACTS, [...acts.slice(1 - ACTS_KEPT), { at: Math.max(Date.now(), (acts.at(-1)?.at ?? 0) + 1), kind, id, ...more }]);
}

const recordOf = (view, id) => view.store?.records?.[id];

const CHANGES = new Map([
  ["unpark", (view, act) => (recordOf(view, act.id)?.parkedAt <= act.upTo ? unpark(view.store, act.id) : view.store)],
  ["priority", (view, act) => setPriority(view.store, act.id, act.level)],
  ["talkDone", (view, act) => (recordOf(view, act.id)?.talk ? withRecord(view.store, act.id, { talkDoneAt: act.at }) : view.store)],
]);

export const sessionActsMethods = {
  takeSessionActs(cx) {
    if (!this.loaded) return;
    this.actsAt ??= Date.now() - ACT_LATE_MS;
    for (const act of posted().filter(({ at }) => at > this.actsAt)) {
      this.actsAt = act.at;
      if (act.kind === "wake") cx.spawn(() => this.parkResume(act.id, { quiet: true }));
      const next = CHANGES.get(act.kind)?.(this, act) ?? this.store;
      if (next === this.store) continue;
      this.store = next;
      commit(this, cx);
    }
  },
};
