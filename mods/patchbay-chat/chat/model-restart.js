import { hc, exec, shared, setShared, appHome, openOverlay, closeOverlay } from "herdr";
import * as fs from "fs/promises";
import { agents } from "../live.js";
import { say } from "../phrases.js";
import { cutShort } from "../arrival.js";
import { adapterFor } from "../agents/index.js";
import { sessionOfPath, sendBusy } from "../queue.js";
import * as agent from "../agent.js";
import { restartInPlace, refusal } from "../restart.js";
import { MENU, menuHeight } from "../models-menu.js";
import { RESTARTREQ, RESTARTING, restarting } from "./shared.js";

const RESTART_HOLD_MS = 40000;
const OPEN_TERMINAL_REASONS = new Set(["failed", "noQuit", "noStart", "screen", "gone"]);
const LINE_SHOWN_MS = 8000;
const DEFAULTS_REFRESH_MS = 10000;

function refusalOf(chat, addr, kind, t, session) {
  const sending = sendBusy(chat.queues.get(addr), chat.sentAt.get(addr) ?? 0, Date.now());
  return refusal({ status: chat.status(), termArgv: t?.argv, fgArgv: t?.foreground?.argv, kind, session, busy: restarting.has(addr), sending });
}

function restartPlan(chat, pick) {
  const addr = chat.addr, kind = chat.kind, t = chat.t;
  const run = chat.running();
  if (!addr) return null;
  if (!run) return { say: ["notReady", {}, { warn: true }] };
  if (!agent.pickOk(run.menu, pick)) return null;
  const session = sessionOfPath(chat.tail.path) ?? t?.labels?.["revive.session"] ?? null;
  const why = refusalOf(chat, addr, kind, t, session);
  if (why) return { say: [why, {}, { warn: true }] };
  const fg = t.foreground?.argv ?? [];
  const argv = agent.argvFor(kind, session, pick, agent.keptFlags(kind, fg), agent.programFor(kind, fg));
  if (!argv) return { say: ["noSession", {}, { warn: true }] };
  const what = chat.pickWords(run.menu, pick.model, pick.effort);
  const tab = agents().find((x) => x.address === addr)?.tab ?? null;
  return { addr, kind, argv, what, tab };
}

function traced(t0, trace) {
  return async (args) => {
    const r = await hc(args);
    if (args[0] === "get") { try { const g = JSON.parse(r.stdout || "null"); trace.last = [Date.now() - t0, g?.foreground?.argv?.[0] ?? null, g?.status?.state ?? g?.status ?? null]; } catch {} }
    return r;
  };
}

function plainWhy(T, raw) {
  if (raw) console.log(`patchbay-chat: model change: ${raw}`);
  return cutShort(raw) ? T.tooBusy : T["restart.notTaken"];
}

function restartOutcome(chat, addr, res, what) {
  if (res.ok) {
    chat.fgSince = Date.now();
    chat.noSwitch.delete(addr);
    chat.restartSay(addr, "done", { what });
    return;
  }
  const line = String(res.why ?? "").split("\n")[0].slice(0, 120);
  const open = OPEN_TERMINAL_REASONS.has(res.reason) || res.open === true;
  chat.restartSay(addr, res.reason, { why: line }, { warn: true, open, until: open ? 0 : Date.now() + LINE_SHOWN_MS });
}

async function runRestart(chat, plan, cx) {
  const { addr, kind, argv, what, tab } = plan;
  let res;
  const t0 = Date.now(), trace = [];
  try {
    res = await restartInPlace(addr, argv, { kind, hc: traced(t0, trace), sleep: (ms) => cx.sleep(ms), now: () => Date.now(), silentStatus: () => chat.statusOf(addr),
      step: (st) => trace.push([st, Date.now() - t0]) });
  } catch (e) {
    res = { ok: false, reason: "failed", why: String(e?.message ?? e) };
  } finally {
    restarting.delete(addr);
    if (shared(RESTARTING)?.addr === addr) setShared(RESTARTING, { addr, tab, until: 0 });
  }
  setShared("patchbay.chat.restart.debug", { addr, argv, at: t0, ms: Date.now() - t0, steps: trace, last: trace.last ?? null, ok: res.ok, reason: res.reason ?? null });
  restartOutcome(chat, addr, res, what);
  if (addr === chat.addr) chat.wakeUp();
  cx.notify();
}

export const restartMethods = {
  loadDefaults(kind, cx) {
    const key = `${this.machine ?? ""}|${kind}`;
    this.dfltsAt ??= {};
    if (Date.now() - (this.dfltsAt[key] ?? 0) < DEFAULTS_REFRESH_MS) return;
    this.dfltsAt[key] = Date.now();
    this.dflts[key] ??= null;
    const on = this.machine;
    cx.spawn(async (cx) => {
      const defaults = await agent.defaults(kind, (script, k) => exec("sh", ["-c", script, "defaults", k], { on }));
      this.dflts[key] = defaults;
      cx.notify();
    });
  },

  running() {
    if (!this.kind || !this.t || this.phase !== "ready") return null;
    const dflt = this.dflts[`${this.machine ?? ""}|${this.kind}`] ?? {};
    let meta = this.conv?.meta ?? {};
    const fresh = meta.at >= this.fgSince;
    if (this.fgSince && !fresh) meta = {};
    if ((meta.aliasAt ?? 0) < this.fgSince) meta = { ...meta, alias: null };
    const c = agent.current(this.kind, this.t.foreground?.argv ?? [], meta, dflt);
    const row = agent.rowFor(this.kind, c, dflt);
    const menu = agent.menuFor(this.kind, dflt, row);
    return menu ? { c, menu, row } : null;
  },

  pickWords(menu, model, effort) {
    const T = this.tk.text;
    const name = menu?.models.find((m) => m.id === model)?.name ?? agent.modelName(model);
    return [name, effort ? T[`level.${effort}`] ?? effort : null].filter(Boolean).join(" · ");
  },

  openModels(at) {
    const run = this.running();
    if (!run || !this.addr) return;
    const tk = this.tk, T = tk.text;
    const levels = Object.fromEntries(Object.keys(T).filter((k) => k.startsWith("level.")).map((k) => [k.slice(6), T[k]]));
    const H = menuHeight(run.menu, levels, tk.size.row);
    this.modelsId = openOverlay({ mod: "patchbay-models", kind: "popup", frame: "none", width: MENU.W, height: H,
      at: at ? { x: Math.max(8, at.x - MENU.W + 60), y: Math.max(8, at.y - H - 12) } : "pointer",
      props: { addr: this.addr, current: { model: run.row, effort: run.c.effort ?? null }, menu: run.menu, height: H,
        live: this.switchesLive(),
        text: { head: T["model.head"], reasoning: T["model.reasoning"], restart: T["model.restart"], switch: T["model.switch"], levels },
        color: tk.color, size: tk.size } });
  },

  toggleModels() {
    if (this.side) return;
    if (this.modelsId) { closeOverlay(this.modelsId); this.modelsId = null; return; }
    this.openModels(null);
  },

  restartSay(addr, key, params = {}, extra = {}) {
    const T = this.tk.text, shown = key === "failed" ? { ...params, why: plainWhy(T, params.why) } : params;
    const text = say(T, `restart.${key}`, shown);
    this.rs = { addr, text, warn: false, open: false, busy: false, until: Date.now() + LINE_SHOWN_MS, ...extra };
  },

  restartWith(pick, cx) {
    const dm = adapterFor(this.kind)?.daemon;
    if (dm?.model) { this.applyDaemonModel(dm, pick, cx); return; }
    const restarts = this.running()?.menu.models.find((m) => m.id === pick?.model)?.restarts;
    if (this.switchesLive() && !restarts) { this.switchModel(pick, cx); return; }
    const plan = restartPlan(this, pick);
    if (!plan) return;
    if (plan.say) { this.restartSay(this.addr, ...plan.say); cx.notify(); return; }
    restarting.add(plan.addr);
    setShared(RESTARTING, { addr: plan.addr, tab: plan.tab, until: Date.now() + RESTART_HOLD_MS });
    this.restartSay(plan.addr, "going", { what: plan.what }, { busy: true, until: 0 });
    cx.notify();
    cx.spawn(async (cx) => runRestart(this, plan, cx));
  },

  applyDaemonModel(dm, pick, cx) {
    const addr = this.addr, run = this.running(), thread = dm.threadOf(this.tail.path);
    if (!run || !thread || !agent.pickOk(run.menu, pick)) return;
    const why = refusalOf(this, addr, this.kind, this.t, thread);
    if (why) { this.restartSay(addr, why, {}, { warn: true }); cx.notify(); return; }
    const what = this.pickWords(run.menu, pick.model, pick.effort);
    this.restartSay(addr, "switching", { what }, { until: 0 });
    cx.spawn(async (cx) => {
      const r = await this.daemonCall(dm, "model", { thread, model: pick.model, effort: pick.effort }).catch(() => ({ ok: false }));
      if (this.addr !== addr) return;
      if (r.ok && this.conv) this.conv.meta = { ...this.conv.meta, model: pick.model, effort: pick.effort ?? null, at: Date.now() };
      this.restartSay(addr, r.ok ? "switched" : "failed", { what, why: r.why ?? "" }, { warn: !r.ok });
      cx.notify();
    });
    cx.notify();
  },

  async restartFromFile() {
    const f = `${appHome()}/data/patchbay/chat-restartreq.json`;
    let req;
    try { req = JSON.parse(await fs.readFile(f, "utf8")); } catch { return; }
    if (!req || req.addr !== this.addr) return;
    try { await fs.unlink(f); } catch { return; }
    setShared(RESTARTREQ, { addr: req.addr, pick: req.pick ?? null, at: Date.now() });
  },
};
