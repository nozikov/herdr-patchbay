import { exec, appHome } from "herdr";
import * as fs from "fs/promises";
import { adapterFor } from "../agents/index.js";
import { newAnswer, ownOf } from "../questions.js";
import { answering } from "./shared.js";
import { holdRun, lost } from "./answer.js";

const POLL_EVERY_MS = 5000, EXEC_TIMEOUT_MS = 15000;
const scripts = new Map();
const helperNeverRanAt = new Map(), NO_HELPER_RETRY_MS = 10 * 60 * 1000;
const helperOff = (where) => Date.now() - (helperNeverRanAt.get(where) ?? -Infinity) < NO_HELPER_RETRY_MS;

export const wordsOf = (T) => ({ accept: T.allow, cancel: T.deny, header: T.viaDaemon });

function choiceOf(st, ask) {
  const picks = st.picks[0] ?? [];
  if (ownOf(st)[0] || picks.length !== 1) return null;
  return ask.daemon.choices[picks[0]] ?? null;
}

function showAsk(chat, ask, cx) {
  const had = chat.dask;
  chat.dask = ask;
  if (ask) chat.ans = chat.ans?.id === ask.id ? chat.ans : newAnswer(ask);
  else if (had && chat.ans?.id === had.id) chat.ans = null;
  if (had?.id !== ask?.id) cx.notify();
}

async function look(chat, dm, addr, thread, cx) {
  const r = await chat.daemonCall(dm, "status", { thread });
  if (chat.addr !== addr || chat.ansBusy) return;
  const found = r.ok && r.open && r.pending ? dm.ask(r.pending, wordsOf(chat.tk.text)) : null;
  showAsk(chat, found && found.id !== chat.ansOff ? { ...found, addr } : null, cx);
}

async function answerRun(chat, dm, addr, ask, choice) {
  const d = ask.daemon;
  const now = await chat.daemonCall(dm, "status", { thread: d.thread });
  const again = now.ok && now.open && now.pending ? dm.ask(now.pending, {}) : null;
  if (chat.addr !== addr) return;
  if (again?.id !== ask.id || now.pending.id !== d.request) { lost(chat, ask, chat.tk.text.answerLost); return; }
  const r = await chat.daemonCall(dm, "answer", { thread: d.thread, request: d.request, item: d.item, choice, hash: d.hash });
  if (chat.addr !== addr) return;
  if (r.ok || r.sent === true) { chat.ans = null; chat.ansOff = ask.id; chat.dask = null; } else lost(chat, ask, r.sent === null ? chat.tk.text.answerUnsure : chat.tk.text.answerLost);
}

export const daemonMethods = {
  async daemonScript(rel) {
    if (!scripts.has(rel)) {
      const text = await fs.readFile(`${appHome()}/mods/patchbay-chat/${rel}`, "utf8").catch(() => null);
      if (!text) return null;
      scripts.set(rel, text);
    }
    return scripts.get(rel);
  },

  daemonOf(kind) {
    return adapterFor(kind)?.daemon ?? null;
  },

  async daemonCall(dm, action, params) {
    const where = this.machine ?? "";
    const a = helperOff(where) ? null : dm.args(action, params);
    const script = a ? await this.daemonScript(dm.file) : null;
    if (!script) return { ok: false, why: "args", sent: false };
    let r;
    try { r = await exec("python3", ["-I", "-c", script, ...a], { on: this.machine, timeout: EXEC_TIMEOUT_MS }); } catch { return { ok: false, why: "exec", sent: null }; }
    const out = dm.parse(r?.stdout, typeof r?.code === "number" ? r.code : null);
    if (out.why === "norun") helperNeverRanAt.set(where, Date.now());
    return out;
  },

  async daemonSend(msg) {
    const dm = this.daemonOf(msg.kind);
    if (!dm?.turns || this.side || msg.addr !== this.addr || msg.kind !== this.kind || msg.files?.length) return null;
    const words = String(msg.text ?? "");
    const thread = dm.threadOf(this.tail?.path);
    if (!thread || !words.trim() || /^\s*[/!]/.test(words)) return null;
    const r = await this.daemonCall(dm, "turn", { thread, text: words }).catch(() => ({ ok: false, sent: null }));
    if (r.ok) return { code: 0 };
    return r.sent === false ? null : { refused: this.tk.text.viaDaemon, doubt: true };
  },

  daemonTick(cx, blocked) {
    if (this.dAddr !== this.addr) { this.dAddr = this.addr; this.dask = null; }
    const dm = this.daemonOf(this.kind);
    const thread = dm?.approvals && !this.side && blocked ? dm.threadOf(this.tail?.path) : null;
    if (!thread) { if (this.dask) showAsk(this, null, cx); return; }
    if (this.ansBusy || this.dReading || answering.has(this.addr) || Date.now() - (this.dAt ?? 0) < POLL_EVERY_MS) return;
    this.dAt = Date.now();
    this.dReading = true;
    const addr = this.addr;
    try { cx.spawn(async (cx) => {
      try { await look(this, dm, addr, thread, cx); } catch {} finally { this.dReading = false; }
    }); } catch { this.dReading = false; }
  },

  daemonAnswer(act, ask, cx) {
    const dm = this.daemonOf(this.kind);
    if (act.type !== "submit" || !dm?.approvals) return;
    const addr = this.addr, choice = choiceOf(this.ans, ask);
    if (!choice) { lost(this, ask, this.tk.text.needsYou); cx.notify(); return; }
    holdRun(this, addr, cx, () => answerRun(this, dm, addr, ask, choice), () => { if (this.addr === addr) lost(this, ask, this.tk.text.answerLost); });
  },
};
