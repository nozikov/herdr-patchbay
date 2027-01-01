import { hc } from "herdr";
import { compose, sendArgs } from "../queue.js";
import { cutShort, unsettled, seenLines, stateWord } from "../arrival.js";
import * as attach from "../attach.js";
import { settleLate } from "./late-send.js";
import { restarting, answering, stopHeld, stopMarked } from "./shared.js";
import { slateHolds } from "./slate-watch.js";

const TRIES = 4;
const REST_BETWEEN_TRIES_MS = 5000;

export const nothingTypedNow = (addr) => restarting.has(addr) || answering.has(addr) || stopHeld(addr) || slateHolds(addr);

const waits = (chat, msg) => ({ held: true, at: Date.now(), why: chat.tk.text.held, slate: slateHolds(msg.addr) });
const busyNow = (addr) => answering.has(addr) || slateHolds(addr);

function heldAt(chat, msg) {
  const T = chat.tk.text, why = stopMarked(msg.addr) ? T.stoppedKept : T.held;
  if (msg.addr === chat.addr) { chat.say(why, true); if (why === T.stoppedKept) chat.note.open = true; }
  return { held: true, at: Date.now(), why };
}

const sentNow = (job, typed, { term, screen }) => ({ typed, at: job.sent?.at ?? Date.now(), statusMs: term?.status_ms ?? null, status: stateWord(term), seen: seenLines(screen, typed) });
const refusedAsNotIdle = (r) => /"kind":\s*"status_mismatch"/.test(`${r?.stdout ?? ""}${r?.stderr ?? ""}`);

async function type(job, typed, seen) {
  const again = Boolean(job.sent), sent = sentNow(job, typed, seen);
  job.sent = sent;
  try {
    const r = await hc(sendArgs(job.msg.addr, typed, again && sent.status === "idle"));
    return unsettled(r) || (again && refusedAsNotIdle(r)) ? { late: "sent" } : r;
  } catch (e) {
    if (cutShort(e)) return { late: "sent" };
    throw e;
  }
}

async function typeOut(chat, job, steer) {
  const { msg } = job;
  if (busyNow(msg.addr)) return waits(chat, msg);
  const text = chat.wireText(msg);
  const viaServer = await chat.daemonSend({ ...msg, text });
  if (viaServer) return viaServer.doubt ? { ...viaServer, sent: { typed: text, at: job.at } } : viaServer;
  const seen = {}, g = await chat.sendGate(msg, steer, seen);
  if (g === "late") return { late: "before" };
  if (g === "refuse") return { refused: chat.tk.text.notAgent };
  if (g === "hold") return heldAt(chat, msg);
  if (g === "draft") return { held: true, drafted: seen.draft };
  const paths = await attach.deliver(msg.files, msg.addr, msg.machine);
  return busyNow(msg.addr) ? waits(chat, msg) : type(job, compose(text, paths), seen);
}

async function tryOnce(chat, job, steer) {
  try { return await typeOut(chat, job, steer); } catch (e) {
    return cutShort(e) ? { late: "before" } : { code: 1, stderr: String(e?.message ?? e) };
  }
}

const rowOf = (chat, msg) => chat.queueOf(msg.addr).find((m) => m.id === msg.id);
const stillOurs = (chat, msg) => rowOf(chat, msg)?.sending === true;

function showBusy(chat, msg, cx) {
  const row = rowOf(chat, msg);
  if (!row || row.busy) return;
  row.busy = true;
  cx.notify();
}

async function beforeNextTry(chat, msg, cx) {
  await cx.sleep(REST_BETWEEN_TRIES_MS);
  if (!stillOurs(chat, msg)) return { lost: true };
  return nothingTypedNow(msg.addr) ? waits(chat, msg) : null;
}

async function tryAndSettle(chat, job, steer, cx) {
  const r = await tryOnce(chat, job, steer);
  if (!r?.late) return r;
  showBusy(chat, job.msg, cx);
  if (r.late === "before") return null;
  const end = await settleLate(chat, job.msg, job.sent, cx);
  if (end.absent) return null;
  return end.doubt ? { ...end, sent: job.sent } : end;
}

export async function sendOut(chat, msg, steer, cx) {
  const job = { msg, sent: null, at: Date.now() };
  for (let n = 0; n < TRIES; n++) {
    const stop = n ? await beforeNextTry(chat, msg, cx) : null;
    if (stop) return stop;
    Object.assign(msg, { stepAt: Date.now(), sent: { typed: chat.wireText(msg), at: job.at } });
    if (!n) await chat.keepSurely(msg, cx);
    const end = await tryAndSettle(chat, job, steer, cx);
    if (end) return end;
  }
  return { refused: chat.tk.text.tooBusy };
}
