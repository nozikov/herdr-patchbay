import { hc, exec, shared, setShared, appHome, run } from "herdr";
import * as fs from "fs/promises";
import { say } from "../phrases.js";
import { adapterFor } from "../agents/index.js";
import { decide, nextToSend, takeRequest, sessionOfPath, onResult, plainRow, goneCheck, clean, gate } from "../queue.js";
import * as attach from "../attach.js";
import * as slash from "../slash.js";
import { takeRestart, readsBox } from "../restart.js";
import { cutShort } from "../arrival.js";
import { terminalNow, argvInFront } from "./foreground.js";
import { sendOut, nothingTypedNow } from "./type-out.js";
import { slateHolds, updatingTo, tellWrote, keepTalkFor } from "./slate-watch.js";
import { DEBUG, SENDREQ, VIEW_ACT, RESTARTREQ, restarting, stopHeld, stopMarked, stopMarks } from "./shared.js";
import { draftOn, waitForDraft } from "./box-draft.js";
import { standsAlone } from "../alone.js";

const PRUNE_EVERY_MS = 5 * 60 * 1000;
const OLD_DRAFT_DAYS = 7;
const NOTE_MS = 6000;
const SCREEN_LINES = "40";
const STEER_READS = 4, STEER_FIRST_WAIT_MS = 150, STEER_WAIT_MS = 300;

const machineOf = (addr) => (addr.includes("/") ? addr.split("/")[0] : null);

export function newMessage(addr, machine, kind, text, files) {
  return { id: `m${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), addr, machine, kind, text: clean(text), files: [...(files ?? [])] };
}

function takeRestartReq(chat, cx) {
  const rq = shared(RESTARTREQ);
  const tr = takeRestart(rq, chat.restartSeen, chat.addr, Date.now());
  chat.restartSeen = tr.seen;
  if (tr.act) { setShared(RESTARTREQ, { ...rq, taken: true }); chat.restartWith(rq.pick, cx); }
}

function dropGoneQueue(chat, addr, q, cx) {
  chat.queues.delete(addr);
  chat.goneAt.delete(addr);
  chat.letRowsGo(q);
  cx.notify();
}

function drainQueue(chat, addr, q, now, cx) {
  if (q.length) keepTalkFor(addr);
  if (q.length && nothingTypedNow(addr)) return;
  const g = goneCheck(chat.goneAt.get(addr) ?? null, chat.isLive(addr), now);
  if (g.goneAt) chat.goneAt.set(addr, g.goneAt); else chat.goneAt.delete(addr);
  if (g.drop) { dropGoneQueue(chat, addr, q, cx); return; }
  if (g.goneAt) return;
  const m = nextToSend(q, { status: chat.busy(addr), ready: true, sentAt: chat.sentAt.get(addr) ?? 0, now });
  if (!m) return;
  if (m.drafted) { waitForDraft(chat, m, cx); return; }
  chat.deliver(m, cx);
  cx.notify();
}

function dropOldDrafts() {
  const script = `find "$1" "$2" -maxdepth 1 -name "*.json" -mtime +${OLD_DRAFT_DAYS} -delete 2>/dev/null; true`;
  exec("sh", ["-c", script, "x", `${appHome()}/data/patchbay/chat-drafts`, `${appHome()}/data/patchbay/chat-queue`]).catch(() => {});
}

function pruneNow(chat, now) {
  const due = now - (chat.prunedAt ?? 0) > PRUNE_EVERY_MS;
  if (!due) return;
  chat.prunedAt = now;
  attach.prune();
  dropOldDrafts();
}

const oneOnItsWay = (chat, addr) => chat.queueOf(addr).some((m) => m.sending);

async function screenNow(addr) {
  try { return { screen: (await hc(["read", addr, "--lines", SCREEN_LINES]))?.stdout ?? null, late: false }; } catch (e) { return { screen: null, late: cutShort(e) }; }
}

const screenFor = ({ addr, kind }, { fgArgv, silent }) => (!fgArgv || !(silent || readsBox(kind)) ? { screen: null, late: false } : screenNow(addr));

export const sendMethods = {
  queueOf(addr) {
    if (!this.queues.has(addr)) this.queues.set(addr, []);
    return this.queues.get(addr);
  },

  send({ text, files }, cx, outside = false) {
    const status = updatingTo(this.addr) === null ? this.busy() : "working";
    const what = decide({ text, files, status, ready: Boolean(this.addr) && this.phase === "ready" });
    if (what === "none" || (what === "hold" && !outside)) return what;
    const msg = this.stampBranch(newMessage(this.addr, this.machine, this.kind, text, files));
    tellWrote(msg.addr);
    if (what === "now" && !nothingTypedNow(msg.addr) && !oneOnItsWay(this, msg.addr)) this.deliver(msg, cx);
    else this.queueOf(msg.addr).push(msg);
    this.keepAll();
    return what;
  },

  sendTick(cx) {
    if (DEBUG) this.sendReqTick(cx);
    takeRestartReq(this, cx);
    const now = Date.now();
    this.unsentTick(now, cx);
    this.keepTick(cx);
    if (this.rs?.until && now > this.rs.until) { this.rs = null; cx.notify(); }
    for (const [addr, q] of this.queues) drainQueue(this, addr, q, now, cx);
    this.actTick(now, cx);
    if (this.note && now > this.note.until) { this.note = null; cx.notify(); }
    this.draftTick(now);
    pruneNow(this, now);
  },

  sendReqTick(cx) {
    const req = shared(SENDREQ);
    const t = takeRequest(req, this.reqAt, this.addr, Date.now());
    if (t.act) {
      if (this.send({ text: String(req.text), files: [] }, cx, true) === "none") return;
      setShared(SENDREQ, { ...req, taken: true });
      this.toNewest();
      cx.notify();
    }
    this.reqAt = t.seen;
  },

  async sendFromFile(cx) {
    const f = `${appHome()}/data/patchbay/chat-sendreq.json`;
    let req;
    try { req = JSON.parse(await fs.readFile(f, "utf8")); } catch { return; }
    if (!req || req.addr !== this.addr || !String(req.text ?? "").trim() || this.phase !== "ready") return;
    try { await fs.unlink(f); } catch { return; }
    if (this.send({ text: String(req.text), files: [] }, cx, true) === "hold") this.say(this.tk.text.needsYou, true);
    this.toNewest();
  },

  say(text, warn = false, ms = NOTE_MS) {
    this.note = { text, warn, until: Date.now() + ms };
  },

  deliver(msg, cx, steer = false) {
    tellWrote(msg.addr);
    this.sideSending(msg.addr, cx, msg.inBranch ?? this.branch);
    this.sentAt.set(msg.addr, Date.now());
    if (msg.addr === this.addr && !this.tail?.path && !this.freshSent) this.freshSent = Date.now();
    const going = { ...plainRow(msg), sending: true, stopped: false };
    const q = this.queueOf(msg.addr);
    const i = q.findIndex((m) => m.id === msg.id);
    if (i >= 0) q[i] = going; else q.push(going);
    const menu = msg.files.length ? null : slash.opensMenu(msg.kind, msg.text);
    cx.spawn(async (cx) => {
      const r = await sendOut(this, going, steer, cx);
      if (r?.lost || !this.queueOf(msg.addr).includes(going)) return;
      if (going.busy) this.sentAt.set(msg.addr, Date.now());
      this.queues.set(msg.addr, onResult(this.queueOf(msg.addr), going, r));
      this.keepAll();
      this.actResult(msg, r);
      cx.notify();
      if (r?.code !== 0) return;
      this.reportSaid(msg);
      if (menu && msg.addr === this.addr) { this.say(say(this.tk.text, "menuInTerminal", { name: menu })); this.openTerminal(); }
      if (steer && adapterFor(msg.kind)?.steer) await this.steerNow(msg.addr, adapterFor(msg.kind).steer, cx);
      cx.notify();
    });
  },

  async sendGate(msg, steerAsked, seen = {}) {
    const live = this.isLive(msg.addr), marked = stopMarked(msg.addr);
    const silent = this.isSilent(msg.addr), steer = steerAsked && !marked && !silent && this.statusOf(msg.addr) === "working";
    if (!live) { stopMarks.delete(msg.addr); return "refuse"; }
    const { term, late } = await terminalNow(msg.addr);
    if (late) return "late";
    const fgArgv = argvInFront(term);
    const read = await screenFor(msg, { fgArgv, silent });
    if (read.late) return "late";
    Object.assign(seen, { term, screen: read.screen });
    const g = gate({ live, fgArgv, kind: msg.kind, screen: read.screen, steer, marked, silent });
    if (g !== "send") return g;
    if (marked) stopMarks.delete(msg.addr);
    seen.draft = marked || silent ? null : await draftOn(msg.addr, msg.kind, read.screen);
    return seen.draft ? "draft" : g;
  },

  sendNow(msg, cx) {
    if (this.statusOf(msg.addr) === "blocked" || stopHeld(msg.addr) || slateHolds(msg.addr) || !this.queueOf(msg.addr).includes(msg)) return;
    this.deliver(msg, cx, true);
  },

  async steerNow(addr, steer, cx) {
    try {
      for (let i = 0; i < STEER_READS; i++) {
        await cx.sleep(i ? STEER_WAIT_MS : STEER_FIRST_WAIT_MS);
        const r = await hc(["read", addr, "--lines", SCREEN_LINES]).catch(() => null);
        if (steer.offer.test(r?.stdout ?? "")) { await hc(["keys", addr, ...steer.keys]).catch(() => null); return; }
        if (this.statusOf(addr) !== "working") return;
      }
    } catch {}
  },

  openTerminal() {
    if (this.side) { if (this.addr) run("terminal.keep", { terminal: this.addr, place: "right" }); return; }
    if (standsAlone()) { if (this.addr) run("pane.focus", { terminal: this.addr }); return; }
    setShared(VIEW_ACT, { id: sessionOfPath(this.tail.path), addr: this.addr, view: "terminal", at: Date.now() });
  },

  sendTo(addr, text, cx) {
    if (!addr) return null;
    const what = decide({ text, files: [], status: this.busy(addr), ready: true });
    if (what === "none") return null;
    const msg = newMessage(addr, machineOf(addr), this.kind, text, []);
    tellWrote(addr);
    if (what === "now" && !restarting.has(addr) && !stopHeld(addr) && !slateHolds(addr) && !oneOnItsWay(this, addr)) this.deliver(msg, cx);
    else this.queueOf(addr).push(msg);
    return msg;
  },
};
