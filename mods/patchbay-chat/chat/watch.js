import { hc, exec } from "herdr";
import { terminals, sessionRows } from "../live.js";
import { busyOf, withActivity } from "../agents/busy.js";
import { adapterFor } from "../agents/index.js";
import { SETTLE } from "../queue.js";
import { agentBox, readsBox } from "../restart.js";

const ACTIVITY_TASKS_MAX = 8, ACTIVITY_TAIL_BYTES = 16384, ACTIVITY_EVERY_MS = 1500;
const HINT_FOR_MS = 12000, HINT_EVERY_MS = 1500, HINT_MAX_CHARS = 200, HINT_SCREEN_LINES = "40";

function hintKeyOf(chat) {
  const st = chat.addr ? chat.settledStatus() : null;
  const free = chat.shown && readsBox(chat.kind) && chat.phase === "ready" && st && st !== "working" && st !== "blocked" && !chat.queueOf(chat.addr).length;
  return free ? `${chat.addr}|${st}` : null;
}

function activityTasks(chat, ad, key) {
  return chat.subOpen?.has(key) && ad?.taskLog && ad?.activityOf && chat.tail.path
    ? chat.subagents().filter((t) => t.status === "running" && t.agentId).slice(0, ACTIVITY_TASKS_MAX) : [];
}

async function readOneActivity(chat, ad, t) {
  const path = ad.taskLog(chat.tail.path, t);
  if (!path) return null;
  const r = await exec("sh", ["-c", ad.taskTail ?? `tail -c ${ACTIVITY_TAIL_BYTES} "$1" 2>/dev/null; true`, "tail", path], { on: chat.machine }).catch(() => null);
  return r ? ad.activityOf(r.stdout) : null;
}

function storeActivity(chat, t, words) {
  if (!words || JSON.stringify(chat.subAct.get(t.id) ?? null) === JSON.stringify(words)) return false;
  chat.subAct.set(t.id, words);
  return true;
}

function pruneActivity(chat, tasks) {
  let changed = false;
  for (const id of [...chat.subAct.keys()]) if (!tasks.some((t) => t.id === id)) { chat.subAct.delete(id); changed = true; }
  return changed;
}

const restsInPanel = (addr) => sessionRows().some((r) => r.address === addr && r.rests === true);

export const watchMethods = {
  status() {
    return this.statusOf(this.addr);
  },

  busy(addr = this.addr) {
    const st = this.statusOf(addr);
    if (st == null || (st === "working" && Date.now() - (this.sentAt?.get(addr) ?? 0) < SETTLE)) return st;
    const ownLogTells = addr === this.addr && this.phase === "ready" && this.conv?.tasks;
    if (ownLogTells) return busyOf(st, this.conv.tasks.state(Date.now()), st === "working" ? this.commandsLeft() : 0);
    return st === "working" && restsInPanel(addr) ? "free" : st;
  },

  commandsLeft() {
    return adapterFor(this.kind)?.commandsLeft?.(terminals().find((x) => x.address === this.addr)?.report?.msg) ?? 0;
  },

  settledStatus() {
    const st = this.status();
    return st === "working" && this.busy() === "free" ? "done" : st;
  },

  subagents() {
    if (this.phase !== "ready" || !this.conv?.tasks) return [];
    return withActivity(this.conv.tasks.state(Date.now()).tasks.filter((t) => t.background), this.subAct);
  },

  watchStatus(cx) {
    this.answerTick(cx);
    this.picturesAlive(cx);
    const st = this.addr ? this.settledStatus() : null;
    if (st === this.lastStatus) return;
    if (this.lastStatus === "working") { this.pullFirst = true; this.wakeUp(); }
    if (st === "working") { this.workingSince = Date.now(); if (this.shown === false) this.wakeUp(); }
    this.lastStatus = st;
    cx.notify();
  },

  async readHint(cx) {
    const key = hintKeyOf(this);
    if (key !== this.hintKey) { this.hintKey = key; this.hintSince = Date.now(); this.hintAt = 0; if (this.hint) { this.hint = null; cx.notify(); } }
    if (!key || Date.now() - this.hintSince > HINT_FOR_MS || Date.now() - this.hintAt < HINT_EVERY_MS) return;
    this.hintAt = Date.now();
    const r = await hc(["read", this.addr, "--lines", HINT_SCREEN_LINES]).catch(() => null);
    if (key !== this.hintKey) return;
    const words = agentBox(this.kind, r?.stdout);
    const hint = words && !words.includes("\n") && words.length <= HINT_MAX_CHARS ? words : null;
    if (hint !== (this.hint ?? null)) { this.hint = hint; cx.notify(); }
  },

  async readActivity(cx) {
    const ad = adapterFor(this.kind);
    const key = this.subKey();
    const tasks = activityTasks(this, ad, key);
    if (!tasks.length) { if (this.subAct?.size) { this.subAct = new Map(); cx.notify(); } return; }
    if (this.subActKey !== key) { this.subAct = new Map(); this.subActKey = key; }
    if (Date.now() - (this.subActAt ?? 0) < ACTIVITY_EVERY_MS) return;
    this.subActAt = Date.now();
    let changed = false;
    for (const t of tasks) {
      const words = await readOneActivity(this, ad, t);
      if (key !== this.subKey() || !this.subOpen?.has(key)) return;
      if (storeActivity(this, t, words)) changed = true;
    }
    if (pruneActivity(this, tasks)) changed = true;
    if (changed) cx.notify();
  },

  subSig() {
    const list = this.subagents();
    return list.length ? `${this.subOpen?.has(this.subKey()) ? "o" : "c"}${list.length}${list.some((t) => t.status === "running") ? "r" : "d"}` : "";
  },

  subKey() {
    return this.tail?.path ?? this.addr;
  },
};
