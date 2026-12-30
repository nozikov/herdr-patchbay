import { notify, setShared } from "herdr";
import { HeldSet } from "../lib/hold.js";
import { t } from "../lib/i18n.js";
import { resumeRequestOf } from "../lib/parked.js";
import { snapParked, withParkedConv, isParkedRecord } from "../lib/parked-store.js";
import { knownId } from "../lib/session-id.js";
import { folderExists, sessionIdSure } from "../io.js";
import { updateLeftOf } from "../lib/update-left.js";
import { isMoving } from "./update-hold.js";
import { HISTORY_START } from "./shared.js";

export const RESUME_HOLD_MS = 30000;
const LOOKUP_HELD_MS = 60000;
export const PARK_RESUME = "resume";

function takenByUpdate(view, id, quiet) {
  if (isMoving(id)) return true;
  const left = updateLeftOf(view.store?.records?.[id]);
  if (!left) return false;
  if (!quiet && (left.failed || left.asks)) view.readCx.spawn((cx) => view.updateRetry(id, cx));
  return true;
}

export const parkedResumeMethods = {
  async parkResume(id, { quiet = false } = {}) {
    if (takenByUpdate(this, id, quiet)) return;
    const now = Date.now();
    const marks = (this.resuming ??= new Map());
    for (const [markId, at] of marks) if (now - at >= RESUME_HOLD_MS) marks.delete(markId);
    if (this.sessions().some((s) => s.id === id) || marks.has(id)) return;
    const req = resumeRequestOf(id, this.store?.records?.[id]);
    if (!req) return;
    marks.set(id, now);
    if (!(await folderExists(req.cwd))) {
      marks.delete(id);
      notify({ title: t(this.config.language, "history.noFolder"), level: "warning" });
      return;
    }
    setShared(HISTORY_START, { at: Date.now(), ...req, ...(quiet ? { quiet: true } : {}) });
  },

  lookupParkedConv(id) {
    const a = this.live?.find((x) => x.id === id);
    const pending = (this.convPending ??= new HeldSet(LOOKUP_HELD_MS));
    if (knownId(id) || !a || pending.has(id) || this.store?.records?.[id]?.parkedSnap?.conv) return null;
    const lookup = sessionIdSure(a);
    if (!lookup) return null;
    pending.add(id);
    const working = this.sessions().some((s) => s.id === id && s.state === "working");
    (this.convTries ??= new Map()).set(id, { sawWork: working, retried: this.convTries.has(id) });
    return lookup.then((conv) => {
      pending.delete(id);
      if (conv) this.keepParkedConv(id, conv);
    }).catch((e) => console.log(`patchbay: conversation lookup failed: ${e?.message ?? e}`));
  },

  keepParkedConv(id, conv) {
    if (this.store?.records?.[id]?.parkedSnap?.conv) return;
    const own = this.sessions().filter((s) => s.id === id);
    const next = withParkedConv(snapParked(this.store, own, new Map([[id, conv]]), Date.now()), id, conv);
    if (next === this.store) return;
    this.store = next;
    this.dirty = true;
    this.publish();
    this.flush();
  },

  retryParkedConvs(sessions) {
    for (const s of sessions ?? []) {
      const record = this.store?.records?.[s.id];
      if (knownId(s.id) || !isParkedRecord(record) || record.parkedSnap?.conv) continue;
      const tries = this.convTries?.get(s.id);
      if (s.state === "working") {
        if (tries) tries.sawWork = true;
        continue;
      }
      if (!tries || (tries.sawWork && !tries.retried)) this.lookupParkedConv(s.id);
    }
  },

  forgetResumed(liveIds) {
    for (const id of liveIds ?? []) this.resuming?.delete(id);
  },
};
