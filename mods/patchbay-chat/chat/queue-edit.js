import { swapIn, quoteOf } from "../quote.js";
import { newMessage } from "./send.js";

export const queueEditMethods = {
  editQueued(msg, cx) {
    if (!msg || msg.addr !== this.addr) return;
    const draft = { text: this.box.value(), files: this.files };
    const holds = msg.stopped || Boolean(msg.failed) || this.busy(msg.addr) !== "working";
    let made = null;
    const make = (text, files) => (made = { ...newMessage(msg.addr, msg.machine, msg.kind, text, files), ...(holds ? { stopped: true, fromBox: true } : {}) });
    const r = swapIn(this.queueOf(msg.addr), msg, draft, make);
    if (!r) return;
    this.queues.set(msg.addr, r.queue);
    if (made) this.queues.set(msg.addr, r.queue.map((m) => (m === made ? this.stampBranch(m) : m)));
    this.setBox(r.box.text, r.box.files);
    this.draftSig = "";
    this.box.focus();
    cx.notify();
  },

  sendBoxNow(cx) {
    if (!this.box.value().trim() && !this.files.length) return;
    this.enterAt = Date.now();
    const q = this.queueOf(this.addr);
    const had = q.length;
    const working = this.busy() === "working";
    this.sendBox(cx);
    const queued = this.queueOf(this.addr);
    if (working && queued.length > had) this.sendNow(queued[queued.length - 1], cx);
  },

  quote(bar, cx) {
    const text = String(bar?.text ?? "").replace(/\n+$/, "");
    this.setBox(quoteOf(text) + this.box.value(), this.files);
    this.draftSig = "";
    this.box.focus();
    cx.notify();
  },

  sendTip() {
    const T = this.tk.text, st = this.busy();
    if (st === "blocked") return T.needsYou;
    if (st === "working") return `${T.queues} · ${T.sendNowKey}`;
    return T.sendsNow;
  },
};
