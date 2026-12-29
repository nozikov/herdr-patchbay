import { KEEP } from "../tail.js";

export const KEPT_SESSIONS_MAX = 8;
export const KEPT_CHARS_MAX = 4_000_000;

const ROW_STATE = ["heights", "natural", "opened", "unfolded", "workOpen", "results"];
const CONVERSATION_STATE = ["kind", "conv", "t"];
const SILENT = { notify() {} };

const charsOf = (records) => records.reduce((n, r) => n + r.data.length, 0);
const letters = (texts) => (texts?.items ?? []).reduce((n, x) => n + x.text.length, 0);
const wholeConversation = (chat) => Boolean(!chat.side && chat.addr && chat.phase === "ready" && chat.conv && chat.tail?.path)
  && chat.tail.start !== null && !chat.building && !chat.loadingEarlier;

export class KeptSessions {
  constructor() {
    this.byAddr = new Map();
  }

  put(addr, entry) {
    this.byAddr.delete(addr);
    if (entry.chars > KEPT_CHARS_MAX || entry.tail.records.length > KEEP) return;
    this.byAddr.set(addr, entry);
    this.dropOldest();
  }

  take(addr) {
    const entry = this.byAddr.get(addr) ?? null;
    this.byAddr.delete(addr);
    return entry;
  }

  dropOldest() {
    let sessions = 0, chars = 0;
    for (const [addr, entry] of [...this.byAddr].reverse()) {
      sessions++;
      chars += entry.chars;
      if (sessions > KEPT_SESSIONS_MAX || chars > KEPT_CHARS_MAX) this.byAddr.delete(addr);
    }
  }
}

export const keptMethods = {
  leaveSession() {
    this.placeLeave();
    this.keepSession();
    this.placeForget();
  },

  keepSession() {
    if (!this.kept || !wholeConversation(this)) return;
    const view = Object.fromEntries([...CONVERSATION_STATE, ...ROW_STATE].map((k) => [k, this[k]]));
    const tail = this.tail.held();
    const chars = charsOf(tail.records), withTexts = chars + letters(this.texts);
    const textsFit = withTexts <= KEPT_CHARS_MAX;
    view.texts = textsFit ? this.texts : null;
    this.kept.put(this.addr, { view, tail, chars: textsFit ? withTexts : chars });
    for (const k of ROW_STATE) this[k] = new this[k].constructor();
  },

  bringBack() {
    const entry = this.addr ? this.kept?.take(this.addr) : null;
    this.catchUpDue = Boolean(entry);
    if (!entry) return;
    Object.assign(this, entry.view);
    this.tail.resume(entry.tail);
    this.phase = "ready";
    this.placeOpen(SILENT);
    this.placeDue = true;
  },
};
