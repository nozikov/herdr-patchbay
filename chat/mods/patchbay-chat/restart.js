import { commandLine, shellQuote } from "./agent.js";
import { adapterFor } from "./agents/index.js";
import { SILENT_AFTER_MS } from "./silent.js";

export const SHELL_WAIT = 10000;
export const BACK_WAIT = 20000;
export const POLL = 120;
const PROMPT_SETTLE = 250;
const EMPTY_PROMPT_WAIT = 2000;
export const LATE = 2000;

const SHELLS = new Set(["zsh", "bash", "sh", "fish", "nu", "dash", "ksh", "tcsh", "csh", "elvish", "xonsh"]);
const POSIX_QUOTING_SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const programName = (word) => String(word ?? "").split("/").pop().replace(/^-/, "");
export function isShell(word) {
  if (!word) return false;
  return SHELLS.has(programName(word));
}

const lines = (text) => String(text ?? "").split("\n").map((l) => l.trimEnd());

export const agentQuiet = (kind, text) => adapterFor(kind)?.quiet(text) ?? false;

export const agentBox = (kind, text) => adapterFor(kind)?.box?.(text) ?? null;
export const readsBox = (kind) => Boolean(adapterFor(kind)?.box);

export function shellQuiet(text) {
  const last = lines(text).filter((l) => l.trim()).pop();
  return Boolean(last) && /(^|\s)[❯$#%>»➜λ]$/.test(last.trim());
}

export function quitKeys(kind) {
  const q = adapterFor(kind)?.quit;
  return q ? [...q, "enter"] : null;
}
export function keysTypable(keys) {
  return Array.isArray(keys) && keys.every((k) => /^[a-z0-9\-/.]$/.test(k) || /^(enter|space|tab)$/.test(k));
}

export const startScreen = (kind, text) => adapterFor(kind)?.startScreen?.(text) ?? null;

function statusRefusal(status, sending) {
  if (status === "working" || sending) return "working";
  if (status === "blocked") return "blocked";
  if (status !== "idle" && status !== "done") return "notReady";
  return null;
}

function shellRefusal(termArgv, fgArgv) {
  if (!POSIX_QUOTING_SHELLS.has(programName(termArgv?.[0]))) return isShell(termArgv?.[0]) ? "shellUnsupported" : "noShell";
  if (!fgArgv?.length || isShell(fgArgv[0])) return "notAgent";
  return null;
}

export function refusal({ status, termArgv, fgArgv, kind, session, busy, sending }) {
  if (busy) return "busy";
  const why = statusRefusal(status, sending);
  if (why) return why;
  if (!quitKeys(kind)) return "notAgent";
  const shell = shellRefusal(termArgv, fgArgv);
  if (shell) return shell;
  if (!session) return "noSession";
  return null;
}

export function switchRefusal({ status, fgArgv, busy, sending }) {
  if (busy) return "busy";
  return statusRefusal(status, sending) ?? (!fgArgv?.length || isShell(fgArgv[0]) ? "notAgent" : null);
}

export function takeRestart(req, seen, addr, now) {
  if (!req || typeof req.at !== "number" || req.at <= seen) return { seen, act: false };
  if (req.addr !== addr) return { seen, act: false };
  const pick = req.pick;
  const act = !req.taken && Boolean(pick) && typeof pick === "object" && now - req.at <= LATE;
  return { seen: req.at, act };
}

const stateOf = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state ?? null);

const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });
const isFail = (x) => x?.ok === false;
const hcError = (e) => ({ code: 1, stderr: String(e?.message ?? e) });
const failedBy = (r) => fail("failed", { why: String(r?.stderr || r?.stdout || "").trim() });
const goneWhileWaiting = (t) => Boolean(t && t.state && t.state !== "live");

function runOf(addr, io) {
  const { kind, hc, sleep, now } = io;
  const get = async () => {
    const r = await hc(["get", addr, "--json"]).catch(() => null);
    try { return JSON.parse(r?.stdout || "null"); } catch { return null; }
  };
  return { addr, kind, hc, sleep, now, step: io.step ?? (() => {}), silentStatus: io.silentStatus ?? (() => null), get, fail };
}

async function checkStart(run, argv) {
  const t = await run.get();
  if (!t || t.error || t.state !== "live") return run.fail("gone");
  const why = refusal({ status: stateOf(t) ?? run.silentStatus(), termArgv: t.argv, fgArgv: t.foreground?.argv, kind: run.kind, session: true, busy: false });
  if (why) return run.fail(why);
  const line = commandLine(argv);
  if (!line || !keysTypable(quitKeys(run.kind))) return run.fail("untypable");
  const cwd = t.foreground?.cwd ?? null;
  const before = await run.hc(["read", run.addr, "--lines", "40"]).catch(() => null);
  if (!agentQuiet(run.kind, before?.stdout)) return run.fail("notReady", { open: true });
  return { line, cwd };
}

async function quitToShell(run) {
  run.step("quit");
  const r = await run.hc(["keys", run.addr, ...quitKeys(run.kind)]).catch(hcError);
  if (r?.code !== 0) return failedBy(r);
  for (const start = run.now(); run.now() - start < SHELL_WAIT;) {
    await run.sleep(POLL);
    const t = await run.get();
    if (goneWhileWaiting(t)) return run.fail("gone");
    if (isShell(t?.foreground?.argv?.[0])) return { shell: t };
  }
  return run.fail("noQuit");
}

async function waitQuiet(run) {
  let quiet = false;
  for (const start = run.now(); !quiet && run.now() - start < EMPTY_PROMPT_WAIT;) {
    await run.sleep(PROMPT_SETTLE);
    const s = await run.hc(["read", run.addr, "--lines", "20"]).catch(() => null);
    quiet = shellQuiet(s?.stdout);
  }
  return quiet || run.fail("notReady", { open: true });
}

async function typeLine(run, shell, line, cwd) {
  const here = shell.foreground?.cwd;
  const typed = cwd && here && here !== cwd ? `cd ${shellQuote(cwd)} && ${line}` : line;
  const r = await run.hc(["send", run.addr, "--", typed]).catch(hcError);
  if (r?.code !== 0) return failedBy(r);
  run.step("typed");
  return true;
}

function cameBack(run) {
  run.step("back");
  return { ok: true };
}

async function backState(run, t) {
  const st = stateOf(t);
  if (st === "idle" || st === "done") return cameBack(run);
  if (st === "blocked") return run.fail("screen", { screen: "blocked" });
  const silent = st === null && run.now() - run.frontAt >= SILENT_AFTER_MS;
  if (st === "working" || !(silent || adapterFor(run.kind)?.startScreen)) return null;
  const s = await run.hc(["read", run.addr, "--lines", "40"]).catch(() => null);
  const screen = startScreen(run.kind, s?.stdout);
  if (screen) return run.fail("screen", { screen });
  return silent && agentQuiet(run.kind, s?.stdout) ? cameBack(run) : null;
}

async function waitBack(run) {
  for (const start = run.now(); run.now() - start < BACK_WAIT;) {
    await run.sleep(POLL);
    const t = await run.get();
    if (goneWhileWaiting(t)) return run.fail("gone");
    const fg = t?.foreground?.argv;
    if (!fg?.length || isShell(fg[0])) continue;
    run.frontAt ??= run.now();
    const seen = await backState(run, t);
    if (seen) return seen;
  }
  return run.fail("noStart");
}

export async function restartInPlace(addr, argv, io) {
  const run = runOf(addr, io);
  const start = await checkStart(run, argv);
  if (isFail(start)) return start;
  const quitting = await quitToShell(run);
  if (isFail(quitting)) return quitting;
  run.step("shell");
  const quiet = await waitQuiet(run);
  if (isFail(quiet)) return quiet;
  const typed = await typeLine(run, quitting.shell, start.line, start.cwd);
  if (isFail(typed)) return typed;
  return waitBack(run);
}
