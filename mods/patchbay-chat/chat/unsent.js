import * as attach from "../attach.js";
import { landed } from "../arrival.js";
import { plainRow } from "../queue.js";

export const REMOVED_FOR_MS = 10000;
export const STEP_LOST_MS = 240000;

function take(q, msg) {
  const i = q.indexOf(msg);
  if (i >= 0) q.splice(i, 1);
  return i >= 0;
}

function dropRemoved(q, now) {
  const over = q.filter((m) => m.removed && now >= m.removed);
  for (const m of over) { take(q, m); for (const f of m.files) attach.drop(f); }
  return over.length > 0;
}

function doubtLost(chat, q, now) {
  const lost = (m) => m.sending && m.stepAt && now - m.stepAt > STEP_LOST_MS;
  if (!q.some(lost)) return false;
  for (const [i, m] of q.entries()) if (lost(m)) q[i] = { ...plainRow(m), failed: chat.tk.text.maybeSent, doubt: true, sent: m.sent };
  return true;
}

function dropArrived(chat, q) {
  const doubts = q.filter((m) => m.doubt && m.sent);
  const looked = `${chat.conv?.rev}|${chat.conv?.items?.length}|${doubts.map((m) => m.id).join()}`;
  if (!doubts.length || !chat.conv || chat.doubtsLooked === looked) return false;
  chat.doubtsLooked = looked;
  const arrived = doubts.filter((m) => landed(chat.conv, m.sent));
  for (const m of arrived) { take(q, m); chat.reportSaid(m); }
  return arrived.length > 0;
}

export const unsentMethods = {
  unsentTick(now, cx) {
    let changed = false;
    for (const [addr, q] of this.queues) {
      if (dropRemoved(q, now)) changed = true;
      if (doubtLost(this, q, now)) changed = true;
      if (addr === this.addr && dropArrived(this, q)) changed = true;
    }
    if (changed) cx.notify();
  },

  retry(msg, evenInDoubt = false) {
    const q = this.queueOf(msg.addr);
    const i = q.indexOf(msg);
    if (i >= 0 && (evenInDoubt || !msg.doubt)) { const { heldSince: _h, ...plain } = plainRow(msg); q[i] = { ...plain, failed: null }; }
    this.sentAt.set(msg.addr, 0);
  },

  unqueue(msg) {
    if (!take(this.queueOf(msg.addr), msg)) return;
    for (const f of msg.files) attach.drop(f);
  },

  setAside(msg) {
    if (this.queueOf(msg.addr).includes(msg)) msg.removed = Date.now() + REMOVED_FOR_MS;
  },

  bringBackRow(msg) {
    delete msg.removed;
  },
};
