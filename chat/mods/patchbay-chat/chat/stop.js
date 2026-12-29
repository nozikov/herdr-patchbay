import { hc } from "herdr";
import { adapterFor } from "../agents/index.js";
import { stopFlow } from "../stop-run.js";
import { SETTLE } from "../queue.js";
import { readScreen } from "./answer.js";
import { keepWords } from "./answer-draft.js";
import { terminalNow, argvInFront } from "./foreground.js";
import { cutShort } from "../arrival.js";
import { isShell, readsBox } from "../restart.js";
import { restarting, answering, stopUntil, stopHeld, stopMarks } from "./shared.js";

const RUN_HOLD_MS = 45000, SCREEN_LINES = "60";
const STILL_WORKING_LOOKS = 5, STILL_WORKING_LOOK_MS = 1500;

async function front(io, addr) {
  const { term, late } = await terminalNow(addr);
  io.late ||= late;
  const argv = argvInFront(term);
  return Boolean(argv?.length) && !isShell(argv[0]);
}

async function screenBeforePress(io, addr) {
  try { return (await hc(["read", addr, "--lines", SCREEN_LINES]))?.stdout ?? null; } catch (e) {
    io.late ||= cutShort(e);
    return null;
  }
}

async function stoppedAnyway(chat, addr, cx) {
  for (let i = 0; i < STILL_WORKING_LOOKS; i++) {
    await cx.sleep(STILL_WORKING_LOOK_MS);
    if (chat.statusOf(addr) !== "working") return true;
  }
  return false;
}

async function interrupt(io, chat, addr, cx) {
  try { return await hc(["interrupt", addr]) ?? null; } catch (e) {
    io.late = cutShort(e);
    return { code: io.late && await stoppedAnyway(chat, addr, cx) ? 0 : 1 };
  }
}

function ioFor(chat, addr, cx) {
  const io = { late: false, pressed: false };
  const held = (step) => { stopUntil.set(addr, Date.now() + RUN_HOLD_MS); return step(); };
  io.front = () => held(() => front(io, addr));
  io.status = () => chat.statusOf(addr);
  io.read = async () => {
    if (chat.addr !== addr && !io.cleared) return null;
    return held(() => (io.pressed ? readScreen(addr) : screenBeforePress(io, addr)));
  };
  io.interrupt = async () => {
    if (chat.addr !== addr) return { pressed: false };
    io.pressed = true;
    return held(() => interrupt(io, chat, addr, cx));
  };
  io.keys = async (list) => {
    if (chat.addr !== addr) throw new Error("moved");
    if ((await hc(["keys", addr, ...list]))?.code !== 0) throw new Error("hc");
    io.cleared = true;
  };
  io.wait = (ms) => cx.sleep(ms);
  return io;
}

function landStop(chat, r, at, late) {
  const T = chat.tk.text, here = chat.addr === at.addr && chat.kind === at.kind;
  if (r.taken) keepWords(chat, r.taken, at);
  if (!here) { if (r.kept) (chat.stopNotes ??= new Set()).add(at.addr); return; }
  if (r.failed) chat.say(late ? T.stopUnsure : T.stopFailed, true);
  else if (r.kept) { chat.say(T.stoppedKept, true); chat.note.open = true; }
  else if (r.pressed) chat.say(T.stopped);
  else if (late) chat.say(T.stopNotPressed, true);
}

function holdAfter(at, pressed) {
  if (!pressed) { stopUntil.delete(at.addr); return; }
  stopUntil.set(at.addr, Date.now() + SETTLE);
  if (readsBox(at.kind)) stopMarks.add(at.addr);
}

export const stopMethods = {
  stopNoteBack() {
    if (!this.stopNotes?.delete(this.addr)) return;
    this.say(this.tk.text.stoppedKept, true);
    this.note.open = true;
  },

  canStop() {
    const addr = this.addr;
    return this.phase === "ready" && Boolean(addr) && Boolean(adapterFor(this.kind)) && !this.stopping && !this.ansBusy
      && !answering.has(addr) && !restarting.has(addr) && !stopHeld(addr) && (!this.isSilent(addr) || adapterFor(this.kind).stopsSilent) && this.status() !== "blocked" && this.busy() === "working";
  },

  stop(cx) {
    if (!this.canStop()) return;
    const at = { addr: this.addr, kind: this.kind, machine: this.machine };
    const busy = this.busy();
    this.stopping = true;
    stopUntil.set(at.addr, Date.now() + RUN_HOLD_MS);
    try { cx.spawn(async (cx) => {
      const io = ioFor(this, at.addr, cx);
      let r = { pressed: false };
      try { r = await stopFlow(io, adapterFor(at.kind), { busy }); } catch {} finally {
        this.stopping = false;
        holdAfter(at, r.pressed || r.failed || io.pressed);
      }
      landStop(this, r, at, io.late);
      cx.notify();
    }); } catch { this.stopping = false; stopUntil.delete(at.addr); }
  },
};
