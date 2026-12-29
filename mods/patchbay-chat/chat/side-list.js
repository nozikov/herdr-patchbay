import { focused, shared, setShared, layout } from "herdr";
import { listOnly, hasPanel } from "../showing.js";
import { adapterFor } from "../agents/index.js";
import { quotedFirst } from "../phrases.js";
import { sessionOfPath } from "../queue.js";
import { isCommand } from "../slash.js";
import { SIDE, SIDE_ACTS, branchKey } from "./shared.js";

const ACT_KEEP = 10000;
const QUOTE_MAX = 600;

export const answerQuote = (text) => Array.from(String(text ?? "").trim()).slice(0, QUOTE_MAX).join("").trim();

export function appendAct(queue, act, now) {
  const held = (Array.isArray(queue?.acts) ? queue.acts : []).filter((a) => Number.isFinite(a?.at));
  const at = held.reduce((most, a) => Math.max(most, a.at + 1), now);
  const fresh = held.filter((a) => now - a.at <= ACT_KEEP);
  return { acts: [...fresh, { ...act, at }] };
}

export function sideAct(act, now = Date.now()) {
  setShared(SIDE_ACTS, appendAct(shared(SIDE_ACTS), act, now));
}

function actForTab(chat, act) {
  const tab = chat.branchTab ?? focused()?.tab ?? null;
  if (tab) sideAct({ ...act, tab });
  return Boolean(tab);
}

const convOf = (chat) => sessionOfPath(chat.tail?.path) ?? null;

function keepQuotesOfShown(chat) {
  if (!chat.quoteTaken?.size) return;
  const shown = new Set([chat.branch?.id, ...Object.values(shared(SIDE)?.branches ?? {}).map((e) => e?.id)]);
  for (const id of chat.quoteTaken) if (!shown.has(id)) chat.quoteTaken.delete(id);
}

function quoteDue(chat, b, msg) {
  if (!b.quote || b.saved || b.resumed || chat.quoteTaken?.has(b.id) || isCommand(msg.kind, msg.text)) return "";
  const waiting = chat.queues.get(b.addr) ?? [];
  return waiting.some((m) => m.inBranch?.id === b.id && m.inBranch.quote) ? "" : b.quote;
}

function tellConv(chat) {
  const b = chat.branch, conv = convOf(chat);
  if (!b?.id || b.conv || b.resumed || !conv || conv === b.parent) return;
  const told = `${b.id}|${conv}`;
  if (chat.convTold === told) return;
  if (actForTab(chat, { act: "conv", id: b.id, conv })) chat.convTold = told;
}

export const sideListMethods = {
  toggleBranchList() {
    this.branchListOpen = listOnly(this.branch) || !this.branchListOpen;
  },

  newBranch() {
    actForTab(this, { act: "new" });
    this.branchListOpen = listOnly(this.branch);
  },

  openBranch(id) {
    if (this.branchRows?.find((r) => r.id === id)?.busy) return;
    actForTab(this, { act: "open", id });
    this.branchListOpen = listOnly(this.branch);
  },

  removeBranch(id) {
    actForTab(this, { act: "remove", id });
  },

  closeSide() {
    actForTab(this, { act: "close" });
  },

  branchable() {
    return !this.side && adapterFor(this.kind)?.side === true && !this.machine && Boolean(convOf(this)) && hasPanel(layout());
  },

  replyInBranch(bar) {
    if (this.canBranch) actForTab(this, { act: "reply", addr: this.addr, quote: answerQuote(bar?.text) });
  },

  watchBranch(cx) {
    if (!this.side) {
      if (!this.shown) return;
      const was = Boolean(this.canBranch);
      this.canBranch = this.branchable();
      if (this.canBranch !== was) cx.notify();
      return;
    }
    tellConv(this);
    if ((shared(SIDE)?.at ?? null) === this.branchAt) return;
    if (this.retargetNow()) cx.notify();
  },

  stampBranch(msg) {
    const b = this.branch;
    if (!this.side || !b?.id || msg.addr !== b.addr) return msg;
    keepQuotesOfShown(this);
    const tab = this.branchTab ?? focused()?.tab ?? null;
    return { ...msg, inBranch: { id: b.id, tab, addr: b.addr, startedAt: b.startedAt, resumed: Boolean(b.resumed), conv: convOf(this), quote: quoteDue(this, b, msg) } };
  },

  wireText(msg) {
    const quote = msg.inBranch?.quote;
    return quote ? quotedFirst(this.tk.text, quote, msg.text) : msg.text;
  },

  reportSaid(msg) {
    const b = msg.inBranch;
    if (b?.quote) (this.quoteTaken ??= new Set()).add(b.id);
    if (!b?.tab) return;
    const conv = branchKey(b) === branchKey(this.branch) ? convOf(this) ?? b.conv : b.conv;
    sideAct({ act: "said", tab: b.tab, id: b.id, text: msg.text, cut: this.sideAt(b), conv });
  },
};
