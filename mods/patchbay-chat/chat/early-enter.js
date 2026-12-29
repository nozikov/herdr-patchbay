import { clean } from "../queue.js";
import { slateHolds, tellWrote } from "./slate-watch.js";

export const EARLY_ENTER_MS = 20000;

const sameWords = (chat, early) => chat.addr === early.addr && clean(chat.box.value()) === early.text && chat.files.length === early.files;

function takeBack(chat, early) {
  if (chat.note === early.note) chat.note = null;
}

const stillOpening = (chat, newTalk) => (chat.phase === "ready" ? chat.busy() == null : chat.phase === "finding" || (newTalk && chat.phase !== "ended"));

export const earlyEnterMethods = {
  rememberEnter(text) {
    this.early = null;
    if (!text.trim() && !this.files.length) return;
    const waits = this.willGoLater();
    this.sayRefused(waits ? EARLY_ENTER_MS : 0);
    if (!waits) return;
    if (this.addr) tellWrote(this.addr);
    this.early = { addr: this.addr, text, files: this.files.length, until: Date.now() + EARLY_ENTER_MS, note: this.note };
  },

  earlyEnterTick(cx) {
    const { early } = this;
    if (!early) return;
    const same = sameWords(this, early), newTalk = slateHolds(early.addr);
    if (newTalk) early.until = Date.now() + EARLY_ENTER_MS;
    const inTime = Date.now() < early.until, opening = stillOpening(this, newTalk);
    if (same && inTime && opening) return;
    this.early = null;
    takeBack(this, early);
    if (same && inTime && this.phase === "ready") this.sendBox(cx);
    else if (same) this.sayRefused();
    cx?.notify();
  },
};
