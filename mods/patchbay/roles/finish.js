import { props, shared, setShared, closeOverlay, home, exec, hc } from "herdr";
import { run, terminals } from "./now.js";
import { tilde } from "../lib/new-session.js";
import { t } from "../lib/i18n.js";
import { finishView } from "../ui/worktrees.js";
import {
  inspect, removePlan, branchState, busyIn, agentIn, nameOf, nothingToRemove, staleEntry, parsePorcelain, gitArgs,
  coreStateArgs, endedInCore,
  QUERY_TIMEOUT, REMOVE_TIMEOUT,
} from "../lib/worktrees.js";
import { tok, FINISH_DONE, TERMINAL_KILL, LATE } from "./shared.js";

export function finishDone(previous, id, now) {
  const recent = previous && now - (previous.at ?? 0) <= LATE ? previous.ids ?? [previous.id] : [];
  return { id, ids: [...recent.filter((other) => other !== id), id], at: now };
}

const AGENT_GONE_WAIT_MS = 6000;
const AGENT_GONE_POLL_MS = 150;
const CORE_ASKED_EVERY_MS = 900;

const AT_CLOSE = { fresh: true };

export async function runGitSteps(steps) {
  for (const args of steps) {
    let r;
    try {
      r = await exec("git", args, { timeout: args.includes("remove") ? REMOVE_TIMEOUT : QUERY_TIMEOUT });
    } catch (e) {
      r = { code: null, stderr: String(e?.message ?? e) };
    }
    if (r.code !== 0) return String(r.stderr || r.stdout || "").trim();
  }
  return null;
}

async function coreSaysEnded(address) {
  try { return endedInCore(await hc(coreStateArgs(address))); } catch { return false; }
}

export async function waitGone(s, cx) {
  const listedLive = () => Boolean(s.address) && terminals().some((x) => x.address === s.address && (!x.state || x.state === "live"));
  for (let waited = 0; listedLive() && waited < AGENT_GONE_WAIT_MS; waited += AGENT_GONE_POLL_MS) {
    await cx.sleep(AGENT_GONE_POLL_MS);
    if ((waited + AGENT_GONE_POLL_MS) % CORE_ASKED_EVERY_MS === 0 && await coreSaysEnded(s.address)) return true;
  }
  return !listedLive() || coreSaysEnded(s.address);
}

export async function finishPlan(fw) {
  const s = fw.session;
  const git = (args) => exec("git", args, { timeout: QUERY_TIMEOUT });
  const busy = (path) => busyIn(path, fw.sessions, s?.id ?? null)?.name ?? null;
  const info = await inspect(fw.dir, git, busy, AT_CLOSE);
  if (!info.ok) return { error: t(fw.lang, `wt.error.${info.reason}`), failed: true, nothingToRemove: nothingToRemove(info) };
  fw.info = info;
  const plan = removePlan(info, { roots: s ? fw.roots : null, force: fw.force, branch: branchState(info, fw.choice) });
  if (!plan.ok) return { error: t(fw.lang, `wt.error.${plan.reason}`), failed: plan.reason !== "changed", reason: plan.reason };
  if (agentIn(info.path, terminals(), fw.knownKeys, s?.address ?? null)) return { error: t(fw.lang, "wt.error.busy"), failed: true };
  return { plan };
}

function endProgram(s) {
  if (s.sharedTab && s.address) run(TERMINAL_KILL, { terminal: s.address });
  else if (s.tab) run("tab.close", { id: s.tab, confirmed: true });
}

function archive(fw) {
  fw.closed = true;
  setShared(FINISH_DONE, finishDone(shared(FINISH_DONE), fw.session.id, Date.now()));
}

export function closeSession(fw) {
  if (!fw.session || fw.closed) return;
  endProgram(fw.session);
  archive(fw);
}

async function closeOnceStopped(fw, cx) {
  endProgram(fw.session);
  if (!(await waitGone(fw.session, cx))) return false;
  archive(fw);
  return true;
}

async function forgetStaleWorktree(fw) {
  for (const repo of fw.repos ?? []) {
    let listed;
    try { listed = await exec("git", gitArgs.list(repo), { timeout: QUERY_TIMEOUT }); } catch { continue; }
    const stale = listed?.code === 0 ? staleEntry(parsePorcelain(listed.stdout), fw.dir) : null;
    if (stale) await runGitSteps([gitArgs.remove(repo, stale.path, false)]);
  }
}

async function closeOnly(fw) {
  closeSession(fw);
  await forgetStaleWorktree(fw);
  return { ok: true, kept: true };
}

export async function closeAndRemove(fw, cx) {
  if (fw.preflight && fw.dir) {
    const checked = await finishPlan(fw);
    if (checked.nothingToRemove) return closeOnly(fw);
    if (checked.error) return checked;
  }
  if (fw.session && !fw.closed && fw.dir && !(await closeOnceStopped(fw, cx))) return { error: t(fw.lang, "wt.error.alive"), failed: true };
  closeSession(fw);
  if (!fw.dir) return { ok: true };
  const checked = await finishPlan(fw);
  if (!checked.plan) return checked;
  const error = await runGitSteps(checked.plan.steps);
  return error === null ? { ok: true } : { error: `${t(fw.lang, "wt.error.git")}\n${error}`, failed: true };
}

export const finishMethods = {
  initFinish(cx) {
    cx.spawn(async () => this.loadKnown());
    const p = props() ?? {};
    const session = p.session && typeof p.session === "object" && typeof p.session.id === "string" ? p.session : null;
    const dir = typeof p.dir === "string" && p.dir ? p.dir : null;
    this.fw = { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, session, dir,
      roots: Array.isArray(p.roots) ? p.roots : [], sessions: Array.isArray(p.sessions) ? p.sessions : [],
      asks: Number(p.asks) || 0,
      from: typeof p.from === "string" ? p.from : null, info: null, checking: Boolean(dir), working: false,
      error: null, failed: false, closed: false, choice: undefined };
    if (dir) cx.spawn(async (cx) => { await this.fwCheck(); this.fw.checking = false; cx.notify(); });
  },

  fwGit() { return (args) => exec("git", args, { timeout: QUERY_TIMEOUT }); },

  fwBusy() { return (path) => busyIn(path, this.fw.sessions, this.fw.session?.id ?? null)?.name ?? null; },

  async fwCheck() {
    const fw = this.fw;
    fw.info = await inspect(fw.dir, this.fwGit(), this.fwBusy(), AT_CLOSE);
    if (!fw.info.ok) Object.assign(fw, { error: t(fw.lang, `wt.error.${fw.info.reason}`), failed: true });
  },

  fwCloseSession() {
    closeSession(this.fw);
  },

  fwOnly() {
    this.fwCloseSession();
    closeOverlay(props().overlay);
  },

  fwFinish(force, cx) {
    const fw = this.fw;
    if (fw.working || fw.checking || !fw.dir) return;
    Object.assign(fw, { working: true, error: null, force, knownKeys: this.knownKeys });
    cx.notify();
    cx.spawn(async (cx) => {
      const stop = (error, failed = true) => { Object.assign(fw, { working: false, error, failed }); cx.notify(); };
      const { ok, error, failed } = await closeAndRemove(fw, cx);
      if (!ok) {
        stop(error, failed);
        return;
      }
      closeOverlay(props().overlay);
    });
  },

  renderFinish() {
    const fw = this.fw;
    const tk = tok(fw.dark, fw.density);
    const info = fw.info?.ok ? fw.info : null;
    const worktree = fw.dir ? { name: info ? nameOf(info.entry) : fw.dir.split("/").pop(), path: tilde(info?.path ?? fw.dir, home()) } : null;
    return finishView({ asks: fw.asks, session: fw.session ? fw.session.name : null, worktree, facts: info?.facts ?? [],
      branch: info ? branchState(info, fw.choice) : null, checking: fw.checking, working: fw.working, error: fw.error,
      failed: fw.failed, canOnly: Boolean(fw.session && !fw.closed) }, tk, fw.lang, {
      close: () => closeOverlay(props().overlay),
      finish: (cx) => this.fwFinish(false, cx),
      force: (cx) => this.fwFinish(true, cx),
      only: () => this.fwOnly(),
      branch: (on, cx) => { fw.choice = on; cx.notify(); },
    });
  },
};
