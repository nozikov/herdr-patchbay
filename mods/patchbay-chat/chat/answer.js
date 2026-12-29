import { hc } from "herdr";
import { adapterFor } from "../agents/index.js";
import { newAnswer, withOther, answered, ready } from "../questions.js";
import { actsFor, runActs, fits } from "../answer-run.js";
import { openAsk, formShown, pickOption, pickOwn, byButton } from "../ui/question-form.js";
import { answering, stopHeld } from "./shared.js";
import { cutShort } from "../arrival.js";
import { permitTick, permitAnswer } from "./permits.js";
import { keepAnswer, takeOwn } from "./answer-draft.js";

const READ_EVERY_MS = 1000, NOTE_FOR_MS = 20000, SETTLE_MS = 200, SCREEN_LINES = "60";
const READ_TRIES = 3, LATE_LOOKS = 2, LATE_LOOK_MS = 2000;

export async function readScreen(addr) {
  const r = await hc(["read", addr, "--lines", SCREEN_LINES]).catch(() => null);
  return typeof r?.stdout === "string" && (r.code ?? 0) === 0 ? r.stdout : null;
}

async function readPatiently(addr, cx) {
  for (let i = 0; i < READ_TRIES; i++) {
    if (i) await cx.sleep(LATE_LOOK_MS);
    const screen = await readScreen(addr);
    if (screen !== null) return screen;
  }
  return null;
}

async function dialogMoved(addr, ad, before, cx) {
  const dialog = (screen) => JSON.stringify(ad.questions.read(screen) ?? null);
  for (let i = 0; i < LATE_LOOKS; i++) {
    await cx.sleep(LATE_LOOK_MS);
    const screen = await readPatiently(addr, cx);
    if (screen === null) throw new Error("unread");
    if (dialog(screen) !== dialog(before)) return true;
  }
  return false;
}

async function pressSurely(io, press, moved) {
  try { return await press(); } catch (e) {
    if (!cutShort(e)) throw e;
    io.late = true;
    return await moved() ? { code: 0, late: true } : press();
  }
}

function runTerminal(chat, addr, ad, cx) {
  const st = chat.ans, io = { late: false };
  let seen = null;
  const here = () => { if (chat.addr !== addr) throw new Error("moved"); };
  const done = async (r) => { if (r?.code !== 0) throw new Error(r?.stderr || "hc"); await cx.sleep(SETTLE_MS); };
  const surely = (args) => pressSurely(io, () => { here(); return hc(args); }, () => dialogMoved(addr, ad, seen, cx));
  io.read = async () => { seen = chat.addr === addr ? await readPatiently(addr, cx) : null; return seen; };
  io.keys = async (list) => done(await surely(["keys", addr, ...list]));
  io.type = async (text, step) => {
    here();
    st.typing = step;
    let r;
    try { r = await surely(["send", "--force", addr, "--", text]); } finally { st.typing = null; }
    if (r?.code === 0 && !r.late) st.other = st.other.map((s, i) => i === step ? "" : s);
    else if (st.dropped) keepAnswer(chat, st);
    await done(r);
  };
  return io;
}

export function holdRun(chat, addr, cx, run, failed) {
  const release = () => { chat.ansBusy = false; answering.delete(addr); };
  chat.ansAddr = addr;
  chat.ansBusy = true;
  answering.add(addr);
  try {
    cx.spawn(async (cx) => {
      try { await run(cx); } catch { failed(); } finally { release(); cx.notify(); }
    });
  } catch { release(); }
}

export function lost(chat, ask, text = chat.tk.text.answerLost) {
  keepAnswer(chat);
  chat.ans = null;
  chat.ansOff = ask.id;
  chat.ansNote = { text, until: Date.now() + NOTE_FOR_MS };
}

function clearAnotherAgentsForm(chat) {
  if (chat.ansAddr === chat.addr) return false;
  keepAnswer(chat);
  chat.ansAddr = chat.addr;
  const had = Boolean(chat.ans || chat.ansNote || chat.ansOff);
  chat.ans = null; chat.ansNote = null; chat.ansOff = null;
  return had;
}

async function matchAsk(chat, addr, ask, ad, cx) {
  const screen = await readScreen(addr);
  if (screen === null || chat.addr !== addr || chat.ansBusy || openAsk(chat)?.id !== ask.id || chat.ansOff === ask.id) return;
  const kept = chat.ans?.id === ask.id ? chat.ans : newAnswer(ask);
  const next = fits(ad, screen, ask) ? kept : null;
  if (next !== chat.ans) { keepAnswer(chat); chat.ans = next; cx.notify(); }
}

function endRun(chat, addr, ask, r, late = false) {
  if (chat.addr !== addr) return;
  if (r?.stopped === null) { chat.ans = null; chat.ansOff = ask.id; } else lost(chat, ask, late ? chat.tk.text.answerUnsure : undefined);
}

function noteTick(chat, blocked, cx) {
  if (chat.ansNote && (!blocked || Date.now() > chat.ansNote.until)) { chat.ansNote = null; cx.notify(); }
}

function enterForm(chat, ask, cx) {
  const st = chat.ans, last = st.step === ask.questions.length - 1;
  if (chat.ansBusy || !answered(st, st.step)) return;
  if (!last) chat.ans = { ...st, step: st.step + 1 };
  else if (ready(st, ask)) chat.answerAct({ type: "submit" }, cx);
}

function digitForm(chat, ask, n, cx) {
  const q = ask.questions[chat.ans.step];
  if (n <= q.options.length) pickOption(chat, ask, n - 1, cx, false);
  else if (n === q.options.length + 1) pickOwn(chat);
  else return false;
  return true;
}

const plainKey = (m) => !m.shift && !m.control && !m.alt && !m.platform && !m.function;

export function answerKey(chat, s, e, cx) {
  const ask = formShown(chat), st = chat.ans, m = e.modifiers ?? {};
  if (!ask || byButton(ask) || s.list.length || !plainKey(m)) return false;
  if (st.folded) return false;
  const words = chat.box.value();
  if (/^[1-9]$/.test(e.key)) {
    if (words.trim() || !digitForm(chat, ask, Number(e.key), cx)) return false;
  } else if (e.key !== "enter") return false;
  else if (!words.trim()) enterForm(chat, ask, cx);
  else if (st.own?.[st.step]) { chat.ans = takeOwn(chat, withOther(st, st.step, words)); chat.setBox("", chat.files); }
  else return false;
  if (e.key === "enter") chat.enterAt = Date.now();
  cx.stop_propagation();
  cx.notify();
  return true;
}

function screenTick(chat, ask, cx) {
  const ad = adapterFor(chat.kind);
  if (!ask || !ad?.questions || chat.ansOff === ask.id) { if (chat.ans) { keepAnswer(chat); chat.ans = null; cx.notify(); } return; }
  if (chat.ansBusy || chat.ansReading || answering.has(chat.addr) || Date.now() - (chat.ansAt ?? 0) < READ_EVERY_MS) return;
  chat.ansAt = Date.now();
  chat.ansReading = true;
  const addr = chat.addr;
  try {
    cx.spawn(async (cx) => {
      try { await matchAsk(chat, addr, ask, ad, cx); } catch {} finally { chat.ansReading = false; }
    });
  } catch { chat.ansReading = false; }
}

export const answerMethods = {
  answerTick(cx) {
    try {
      if (this.shown === false) return;
      if (clearAnotherAgentsForm(this)) cx.notify();
      const blocked = this.status() === "blocked";
      noteTick(this, blocked, cx);
      if (!blocked) this.ansOff = null;
      this.daemonTick(cx, blocked);
      permitTick(this, cx, blocked);
      const ask = blocked ? openAsk(this) : null;
      if (!ask || !byButton(ask)) screenTick(this, ask, cx);
    } catch {}
  },

  answerAct(act, cx) {
    const ask = openAsk(this), st = this.ans, addr = this.addr;
    if (this.ansBusy || answering.has(addr) || stopHeld(addr) || !act || !ask || !st || st.id !== ask.id || this.status() !== "blocked") return;
    if (ask.daemon) { this.daemonAnswer(act, ask, cx); return; }
    if (ask.permit) { permitAnswer(this, act, ask, cx); return; }
    const ad = adapterFor(this.kind);
    const acts = act.type === "submit" ? actsFor(ad, st, ask) : [{ ...act, step: st.step }];
    if (!acts) { lost(this, ask, this.tk.text.needsYou); cx.notify(); return; }
    holdRun(this, addr, cx, async (cx) => {
      const io = runTerminal(this, addr, ad, cx);
      const r = await runActs(io, ad, ask, acts);
      endRun(this, addr, ask, r, io.late);
    }, () => endRun(this, addr, ask, null));
  },
};
