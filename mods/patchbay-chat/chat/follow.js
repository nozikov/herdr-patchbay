import { setShared, watchFolder } from "herdr";
import { resultText } from "../tool-output.js";
import { Conversation, feedAsync } from "../conversation.js";
import { mayAutoLoad, KEEP, CAP, QUICK_CAP } from "../tail.js";
import { debugOf } from "../phrases.js";
import { DEBUG_KEY } from "./shared.js";
import { diagramParts } from "./diagrams.js";
import { itemsHeld } from "./far.js";
import { forgetOldest } from "../calls.js";
import { showAtOnce } from "./first-page.js";
import { adapterFor } from "../agents/index.js";

const HIDDEN_NAP_MS = 15000, HIDDEN_QUIET_NAP_MS = 60000, WORKING_NAP_MS = 600, IDLE_NAP_MS = 4000, WAKE_SETTLE_MS = 80;
const LOCATE_EVERY_MS = 4000, WATCH_RETRY_MS = 60000, RENDER_ERROR_SHOWN_MS = 10000;
const RESULT_READS_MAX = 40;

async function lastRecordsFirst(chat, cx) {
  chat.pullFirst = false;
  if (chat.phase !== "ended") await chat.pull(cx);
  chat.placeTurnEnd();
}

const topInView = (chat) => (chat.range?.start ?? 9) <= 1;

async function followAgent(chat, cx, seen) {
  if (chat.pullFirst) await lastRecordsFirst(chat, cx);
  if (chat.addr !== seen.lastAddr) {
    const addr = chat.addr;
    await showAtOnce(chat, cx);
    chat.followAlive();
    if (addr !== chat.addr) return;
  }
  if (chat.addr !== seen.lastAddr || !chat.tail.path || Date.now() - seen.last > LOCATE_EVERY_MS) {
    seen.last = Date.now();
    seen.lastAddr = chat.addr;
    await chat.locate(cx);
    chat.followAlive();
  }
  if (chat.phase !== "ended") { await chat.pull(cx); chat.followAlive(); await chat.fillPage(cx); }
  chat.followAlive();
  await chat.readActivity(cx);
  await chat.readHint(cx);
  if (topInView(chat) && mayAutoLoad(chat.shownPart().tail, chat.autoSpent)) { chat.autoSpent = true; chat.loadEarlier(cx); }
}

async function followOnce(chat, cx, seen) {
  try {
    if (chat.addr) await followAgent(chat, cx, seen);
    if (chat.conv) await chat.diagramsFor(diagramParts(itemsHeld(chat)), cx);
    if (chat.conv && !chat.side) chat.letterCardsSoon(cx);
    chat.textsSoon(cx);
    chat.publishDebug();
    if (chat.error) { chat.error = null; cx.notify(); }
  } catch (e) {
    chat.error = String(e?.message ?? e);
    cx.notify();
  }
}

function watchDir(chat, dir) {
  const w = { dir, wake() {} };
  watchFolder(dir).catch(() => { chat.watchFailed = Date.now(); }).finally(() => {
    if (chat.watching === w) chat.watching = null;
    w.wake();
  });
  chat.watching = w;
}

const agentStarting = (chat) => chat.phase === "finding" && Boolean(chat.addr) && chat.mayBeStarting();
const shownNapMs = (chat) => (chat.settledStatus() === "working" || agentStarting(chat) ? WORKING_NAP_MS : IDLE_NAP_MS);
const logFolderWatchable = (chat) => chat.addr && !chat.machine && chat.tail.path && Date.now() - (chat.watchFailed ?? 0) > WATCH_RETRY_MS;

async function napOrLogWrite(chat, cx) {
  const dir = chat.tail.path.slice(0, chat.tail.path.lastIndexOf("/"));
  if (chat.watching?.dir !== dir) watchDir(chat, dir);
  const woke = await new Promise((resolve, reject) => {
    chat.watching.wake = () => resolve(true);
    chat.nap(cx, shownNapMs(chat)).then(() => resolve(false), reject);
  });
  if (woke) await cx.sleep(WAKE_SETTLE_MS);
}

function hiddenNapMs(chat) {
  const nothingToFollow = chat.phase === "ready" && Boolean(chat.tail.path) && chat.settledStatus() !== "working" && !chat.queues.get(chat.addr)?.length;
  return nothingToFollow ? HIDDEN_QUIET_NAP_MS : HIDDEN_NAP_MS;
}

async function followNap(chat, cx) {
  const ms = chat.shown ? shownNapMs(chat) : hiddenNapMs(chat);
  chat.followAlive(ms);
  if (chat.shown && logFolderWatchable(chat)) await napOrLogWrite(chat, cx);
  else await chat.nap(cx, ms);
}

function aliveStep(chat, cx) {
  chat.followAlive();
  return cx.sleep(0);
}

async function takeRecords(chat, got, addr, cx) {
  if (got.news === "more") {
    if (chat.conv) await feedAsync(chat.conv, chat.slate(got.records), () => aliveStep(chat, cx));
    return;
  }
  if (chat.tail.records.length) chat.sideSending(addr, null);
  await chat.rebuild(cx);
}

const nothingReadable = (chat) => Boolean(chat.tail.short) && !chat.conv.items.length;

export const followMethods = {
  async follow(cx) {
    const seen = { last: 0, lastAddr: null };
    const turn = this.followTurn = (this.followTurn ?? 0) + 1;
    while (turn === this.followTurn) {
      const addr = this.addr;
      this.followAlive();
      await followOnce(this, cx, seen);
      const movedWhileBusy = addr !== this.addr;
      if (!movedWhileBusy && turn === this.followTurn) await followNap(this, cx);
    }
  },

  async pull(cx) {
    if (this.building || !this.tail.path) return;
    const addr = this.addr;
    this.tail.keepAll = !this.pinned;
    const got = await this.tail.pull(this.side ? CAP : QUICK_CAP);
    if (addr !== this.addr || got.news === "none") return;
    if (got.news === "gone" || got.news === "again") { this.leaveFar(); return; }
    await takeRecords(this, got, addr, cx);
    if (addr !== this.addr || !this.conv || nothingReadable(this)) return;
    this.phase = "ready";
    this.stick = true;
    if (this.placeDue && this.shown) this.placeOpen(cx);
    cx.notify();
  },

  async rebuild(cx) {
    const addr = this.addr, path = this.tail.path;
    this.building = true;
    try {
      const conv = await feedAsync(new Conversation(this.kind), this.slate(this.tail.records), () => aliveStep(this, cx));
      if (addr === this.addr && path === this.tail.path) this.conv = conv;
    } finally {
      this.building = false;
    }
  },

  loadEarlier(cx) {
    const start = this.earlierStart(cx);
    if (start) cx.spawn((cx) => this.earlierEnd(start, cx));
  },

  async earlierPage(cx, off = null) {
    const start = this.earlierStart(cx, off);
    return start ? this.earlierEnd(start, cx) : false;
  },

  earlierStart(cx, off = null) {
    const { tail } = this.shownPart();
    if (this.loadingEarlier || this.loadingLater || this.building || !tail.start || !tail.path) return null;
    if (this.side && this.sideCut != null) return null;
    this.loadingEarlier = true;
    cx.notify();
    return { off };
  },

  async earlierEnd({ off }, cx) {
    const { far } = this, { tail } = this.shownPart();
    try {
      if (!(await (off === null ? tail.earlier() : tail.earlierTo(off)))) return false;
      await (far ? this.redrawFar(far, cx) : this.rebuild(cx));
      return true;
    } catch (e) {
      this.error = String(e?.message ?? e);
      return false;
    } finally {
      this.loadingEarlier = false;
      cx.notify();
    }
  },

  loadResults({ steps }, cx) {
    const unread = this.tail.path ? steps.filter(({ id, out }) => out !== undefined && !this.results.has(id)) : [];
    if (!unread.length) return;
    for (const { id } of unread) this.results.set(id, null);
    forgetOldest(this.results, KEEP);
    cx.spawn(async (later) => {
      await this.readResults(unread).catch(() => {});
      later.notify();
    });
  },

  async readResults(steps) {
    const places = new Set(steps.map(({ out }) => out)), outputs = adapterFor(this.kind)?.outputs;
    const lines = await this.tail.results([...places].slice(0, RESULT_READS_MAX));
    for (const { id, out } of steps) {
      if (lines.has(out)) this.results.set(id, resultText(lines.get(out), id, outputs) ?? { key: "tool.none" });
    }
  },

  publishDebug() {
    const err = this.renderErr && Date.now() - this.renderErr.at < RENDER_ERROR_SHOWN_MS ? this.renderErr : null;
    const d = debugOf(this.addr, this.tail.path, this.focused, this.focusAsked,
      { shown: this.shown, pane: this.inPane, drew: Boolean(this.range && this.range.end > this.range.start && !err), renderError: err?.message ?? null });
    if (d.json === this.debugJson) return;
    this.debugJson = d.json;
    setShared(this.side ? `${DEBUG_KEY}.side` : DEBUG_KEY, d.value);
  },
};
