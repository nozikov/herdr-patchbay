import { shared } from "herdr";
import { RESTARTREQ, restarting, answering } from "./shared.js";
import { takeRestart } from "../restart.js";

export const BEAT_BUSY_MS = 250;
export const BEAT_AFTER_REDRAW_MS = 1000;
export const BEAT_QUIET_MS = 5000;
export const TYPING_BUSY_MS = 2000;
const STATUS_CLOCK_MS = 1000;

const queued = (chat) => [...(chat.queues?.values() ?? [])].some((q) => q.length > 0);
const typing = (chat, now) => now - (chat.typedAt ?? 0) < TYPING_BUSY_MS || (chat.drafts?.unwrittenSince?.size ?? 0) > 0;
const expiring = (chat) => Boolean(chat.note || chat.rs || chat.early || chat.acting?.size);
const heldAddr = (chat) => Boolean(chat.addr && (restarting.has(chat.addr) || answering.has(chat.addr)));
const watched = (chat) => chat.shown === true && (chat.lastStatus === "working" || chat.lastStatus === "blocked");
const settling = (chat) => chat.shown === true && Boolean(chat.blankSince || chat.measurePending() || chat.farEndShown());

export function inFlight(chat, now = Date.now()) {
  return queued(chat) || typing(chat, now) || expiring(chat) || heldAddr(chat) || watched(chat) || settling(chat);
}

function clockTick(chat, now, cx) {
  if (!chat.shown || chat.lastStatus !== "working" || now - (chat.clockAt ?? 0) < STATUS_CLOCK_MS) return;
  chat.clockAt = now;
  cx.notify();
}

const restartAsked = (chat) => takeRestart(shared(RESTARTREQ), chat.restartSeen ?? 0, chat.addr, Date.now()).act;

export const beatMethods = {
  startBeat(cx) {
    this.beatCx = cx;
    this.beatAt = null;
    this.beatTask = null;
    this.beatLast = 0;
    this.planBeat(BEAT_BUSY_MS);
  },

  planBeat(ms) {
    if (!this.beatCx) return;
    const at = Date.now() + Math.max(0, ms);
    if (this.beatAt !== null && this.beatAt <= at) return;
    this.beatTask?.cancel?.();
    this.beatAt = at;
    const task = this.beatCx.timer.after(Math.max(0, ms), (cx) => {
      if (this.beatAt !== at) return;
      this.beatAt = null;
      this.beatTask = null;
      this.planBeat(BEAT_QUIET_MS);
      this.beat(cx);
      this.planBeat(inFlight(this) ? BEAT_BUSY_MS : BEAT_QUIET_MS);
    });
    this.beatTask = task ?? null;
  },

  beat(cx) {
    const now = Date.now(), drewSince = this.drawnSinceLook !== false;
    this.beatLast = now;
    this.sendTick(cx);
    this.watchFollow(cx);
    this.earlyEnterTick(cx);
    this.watchStatus(cx);
    this.watchShown(cx);
    this.watchBranch(cx);
    this.placeTick(cx);
    if (drewSince) { this.watchPrefs(cx); this.toldTick(cx); }
    this.watchMeasured(cx);
    this.watchFar(cx);
    this.watchZoom(cx);
    clockTick(this, now, cx);
    this.watchBlank(cx);
  },

  beatOnRedraw() {
    const cameIntoSight = this.shown === false && this.beatShown !== false;
    this.beatShown = this.shown;
    if (cameIntoSight || (this.shown !== false && restartAsked(this))) { this.planBeat(0); return; }
    const since = Date.now() - (this.beatLast ?? 0);
    this.planBeat(inFlight(this) ? BEAT_BUSY_MS - since : BEAT_AFTER_REDRAW_MS - since);
  },

  beatSoon() {
    this.planBeat(BEAT_BUSY_MS);
  },
};
