import { hc, exec, shared, setShared } from "herdr";
import { BINDINGS, bindingFor, restoreBinding, processStartMs, PROCESS_START_ARGS } from "../binding.js";
import { Conversation } from "../conversation.js";
import { adapterFor, kindOf, programName } from "../agents/index.js";
import { sessionOfPath } from "../queue.js";
import * as slash from "../slash.js";
import * as agent from "../agent.js";
import { SESSIONS, restarting } from "./shared.js";
import { isAway } from "./slate-watch.js";
import { sidePath, searchesForks } from "./side-locate.js";

export const STALE = Symbol("stale");

const runOnOf = (chat) => (cmd, args) => exec(cmd, args, { on: chat.machine }).catch(() => null);

const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };

async function terminalNow(addr) {
  const { stdout, stderr } = await hc(["get", addr, "--json"]);
  if (/not_found|no terminal/.test(`${stdout}\n${stderr}`)) return { ended: true };
  const terminal = parsed(stdout);
  if (!terminal || terminal.error) return { unknown: true };
  return terminal.state === "live" ? { terminal } : { ended: true };
}

async function liveTerminal(chat, addr, cx) {
  const { ended, unknown, terminal } = await terminalNow(addr);
  if (addr !== chat.addr) return STALE;
  if (ended) chat.set("ended", cx);
  if (ended || unknown || restarting.has(addr)) return null;
  const kind = kindOf(terminal.status?.app, programName(terminal));
  if (kind) return { t: terminal, kind };
  if (!chat.mayBeStarting() && !isAway(addr)) chat.set("unsupported", cx);
  return null;
}

const cwdOf = (t) => t.foreground?.cwd ?? t.cwd ?? "";

async function noteWhenStarted(chat, pid) {
  const told = await exec("ps", ["-o", "etime=", "-p", String(pid)], { on: chat.machine }).catch(() => null);
  const seconds = agent.parseEtime(told?.stdout);
  if (seconds !== null && chat.fgPid === pid) chat.fgSince = Date.now() - (seconds + 1) * 1000;
}

function trackForeground(chat, { foreground }, cx) {
  const pid = foreground?.pid ?? null;
  if (pid === chat.fgPid) return;
  Object.assign(chat, { fgPid: pid, fgSince: Date.now() });
  if (pid) cx.spawn(() => noteWhenStarted(chat, pid));
}

function loadCommands(chat, { addr, kind, cwd }, cx) {
  const wanted = `${addr}|${kind}|${cwd}`, { machine } = chat;
  if (chat.cmdsFor === wanted) return;
  chat.cmdsFor = wanted;
  const scan = (script, folder, on) => exec("sh", ["-c", script, "scan", folder], { on });
  cx.spawn(async (later) => {
    const found = await slash.commands(kind, machine, cwd, scan).catch(() => []);
    if (chat.cmdsFor !== wanted) return;
    chat.cmds = found;
    later.notify();
  });
}

const bindings = () => shared(BINDINGS) ?? {};
const bind = (addr, binding) => setShared(BINDINGS, { ...bindings(), [addr]: binding });
function unbind(addr) {
  const { [addr]: _dropped, ...others } = bindings();
  setShared(BINDINGS, others);
}

async function bindingOf(chat, addr, t, pid, boot) {
  const known = bindingFor(shared(BINDINGS), { ...t, address: addr }, boot);
  if (known || !shared(BINDINGS)?.[addr]) return known;
  const env = await exec("env", PROCESS_START_ARGS(pid), { on: chat.machine }).catch(() => null);
  if (addr !== chat.addr) return STALE;
  const startedAt = processStartMs(env?.stdout);
  const restored = restoreBinding(shared(BINDINGS), { ...t, address: addr }, startedAt);
  if (!restored || !boot) return known;
  const back = { ...restored, boot, startedAt };
  bind(addr, back);
  return back;
}

async function findPath(chat, { addr, pid, ad, manual, cwd }) {
  const f = manual ? { stdout: manual.path } : await exec("sh", ["-c", ad.find, "chat", String(pid), String(cwd ?? "")], { on: chat.machine });
  if (addr !== chat.addr) return STALE;
  const held = await ad.resolve(f.stdout.trim().split("\n").pop() ?? "", runOnOf(chat));
  if (addr !== chat.addr) return STALE;
  const path = await sidePath(chat, ad, held, cwd, runOnOf(chat));
  return addr === chat.addr ? path : STALE;
}

function openEmpty(chat, job, cx) {
  if (!chat.conv) { chat.kind = job.kind; chat.conv = new Conversation(job.kind); }
  if (!chat.draftKey) chat.enterDraft(`@${job.addr}`, cx);
  chat.set("ready", cx);
}

const FRESH_LOG_WAIT_MS = 10000;
const START_SCREEN_LINES = "200";

async function noteAsking(chat, { addr, ad }, cx) {
  if (!ad.startScreen) return;
  const read = await hc(["read", addr, "--lines", START_SCREEN_LINES]).catch(() => null);
  if (addr !== chat.addr) return;
  const askingAt = ad.startScreen(read?.stdout) ? addr : null;
  if (askingAt === chat.askingAt) return;
  chat.askingAt = askingAt;
  cx.notify();
}

function wantsPicker(chat, job) {
  if (chat.picking != null) return chat.picking;
  if (job.ad.continues?.(job.t.foreground?.argv)) return true;
  return Boolean(chat.freshSent) && Date.now() - chat.freshSent > FRESH_LOG_WAIT_MS;
}

async function noPath(chat, job, cx) {
  const { addr, pid, cwd, ad } = job;
  chat.kind = job.kind;
  if (searchesForks(chat, ad)) { openEmpty(chat, job, cx); return; }
  const want = `${addr}|${pid}|${cwd}`;
  if (ad.choices && (!chat.choicesFor || chat.choicesFor !== want)) {
    chat.choicesFor = want;
    chat.choices = null;
    const list = await ad.choices(cwd, job.runOn);
    if (addr !== chat.addr) return;
    chat.choices = list;
  }
  if (ad.choices && !wantsPicker(chat, job)) {
    openEmpty(chat, job, cx);
    await noteAsking(chat, job, cx);
    return;
  }
  const showingOne = chat.phase === "ready" && chat.tail.path;
  const logMayCome = chat.agentIsYoung() && chat.picking == null;
  if (!showingOne && !logMayCome) chat.set("none", cx);
}

export function showLog(chat, { path, kind }, cx) {
  chat.enterLogDraft(path, cx);
  chat.picking = null; chat.freshSent = 0;
  if (chat.tail.open(path) || kind !== chat.kind) {
    chat.sideCut = null; chat.sideFirst = null;
    chat.kind = kind;
    chat.conv = null;
    chat.pinned = true;
    chat.placeForget();
    chat.opened.clear(); chat.results.clear();
    chat.set("finding", cx);
  } else if (chat.conv) chat.set("ready", cx);
}

function openPath(chat, job, cx) {
  const { addr, kind, pid, ad, known, manual, boot, path } = job;
  if (ad.bindsConversations && !manual && boot && known?.path !== path) {
    const id = sessionOfPath(path);
    if (id) bind(addr, { pid, boot, id, path, manual: false });
  }
  showLog(chat, { path, kind }, cx);
}

const noProcess = (chat, cx) => { if (chat.phase !== "ready" && !chat.mayBeStarting()) chat.set("none", cx); };

export const locateMethods = {
  enterLogDraft(path, cx) {
    this.enterDraft(sessionOfPath(path) ?? `@${this.addr}`, cx);
  },

  async locate(cx) {
    const addr = this.addr;
    if (restarting.has(addr)) return;
    const live = await liveTerminal(this, addr, cx);
    if (!live || live === STALE) return;
    const { t, kind } = live;
    this.t = t;
    trackForeground(this, t, cx);
    this.loadDefaults(kind, cx);
    const cwd = cwdOf(t);
    loadCommands(this, { addr, kind, cwd }, cx);
    const pid = t.foreground?.pid;
    if (!pid) { noProcess(this, cx); return; }
    const ad = adapterFor(kind);
    const boot = shared(SESSIONS)?.boot;
    const known = ad.bindsConversations ? await bindingOf(this, addr, t, pid, boot) : null;
    if (known === STALE) return;
    const manual = known?.manual ? known : null;
    const path = await findPath(this, { addr, pid, ad, manual, cwd });
    if (path === STALE) return;
    const job = { addr, kind, pid, cwd, ad, t, known, manual, boot, runOn: runOnOf(this), path };
    if (path === "pending") openEmpty(this, job, cx);
    else if (!path) await noPath(this, job, cx);
    else openPath(this, job, cx);
  },

  chooseConversation(row, cx) {
    const pid = this.t?.foreground?.pid, boot = shared(SESSIONS)?.boot;
    if (!pid || !boot || !this.choices?.includes(row)) return;
    bind(this.addr, { pid, boot, id: row.id, path: row.path, manual: true });
    this.choices = null;
    this.lookAgain("finding", null, cx);
  },

  startFresh(cx) {
    this.freshSent = 0;
    this.lookAgain(this.phase, false, cx);
  },

  changeConversation(cx) {
    unbind(this.addr);
    Object.assign(this, { choices: null, choicesFor: null, conv: null });
    this.tail.open(null);
    this.lookAgain("none", true, cx);
  },

  lookAgain(phase, picking, cx) {
    this.phase = phase;
    this.picking = picking;
    this.wakeUp?.();
    cx.notify();
  },
};
