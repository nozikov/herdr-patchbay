import { hc } from "herdr";
import { cutShort, unsettled } from "../lib/arrival.js";
import { resumePlan } from "../lib/history.js";
import { isShell, lineIn, shellQuiet } from "../lib/shell-line.js";
import { boxWords, readsBox } from "../lib/sleep-rules.js";
import { endProgram, screenOf, programsOfThisRun } from "../io.js";
import { stillOurs } from "./update-hold.js";

const POLL_MS = 500;
const SHELL_WAIT_MS = 10000;
const PROMPT_WAIT_MS = 3000;
const BACK_WAIT_MS = 60000;
const SHELL_AGAIN_MS = 5000;
const SILENT_UP_MS = 8000;
const UP_STATES = new Set(["idle", "done", "blocked"]);

export async function terminalAt(address) {
  try {
    const { stdout, stderr } = await hc(["get", address, "--json"]);
    if (!stdout && JSON.parse(stderr).error.kind === "not_found") return { ended: true };
    const terminal = JSON.parse(stdout);
    return terminal.state === "live" ? terminal : { ended: true };
  } catch { return null; }
}

export const shellInFront = (terminal) => isShell(terminal?.foreground?.argv?.[0]);

async function until(cx, waitMs, look) {
  for (const start = Date.now(); Date.now() - start < waitMs;) {
    await cx.sleep(POLL_MS);
    const end = await look();
    if (end) return end;
  }
  return null;
}

export async function endAgent(run, cx) {
  const isGone = await endProgram(run.pid);
  const end = await until(cx, SHELL_WAIT_MS, async () => {
    const terminal = await terminalAt(run.address);
    if (terminal?.ended) return "ended";
    return shellInFront(terminal) ? "shell" : null;
  });
  if (end) return end;
  return !isGone && (await terminalAt(run.address))?.foreground?.pid === run.pid ? "alive" : "lost";
}

export async function startLine(view, run, request) {
  const plan = resumePlan(request, view.config, await programsOfThisRun());
  run.line = plan.error ? null : lineIn(plan.cwd, plan.agentArgv);
  return Boolean(run.line);
}

export async function typeStart(run, cx) {
  const isQuiet = await until(cx, PROMPT_WAIT_MS, async () => shellQuiet(await screenOf(run.address)));
  if (!shellInFront(await terminalAt(run.address))) return false;
  if (!isQuiet) await hc(["keys", run.address, "ctrl+u"]).catch(() => null);
  run.typedAt = Date.now();
  try {
    const sent = await hc(["send", run.address, "--json", "--", run.line]);
    return sent.code === 0 || unsettled(sent);
  } catch (e) { return cutShort(e); }
}

const saidSince = (terminal, at) => UP_STATES.has(terminal.status?.state) && terminal.status_ms >= at;

async function isUp(run, terminal, seen) {
  if (saidSince(terminal, seen.typedAt)) return true;
  if (terminal.status?.state === "working") return false;
  seen.at ??= Date.now();
  if (Date.now() - seen.at < SILENT_UP_MS) return false;
  return !readsBox(run.agent) || boxWords(run.agent, await screenOf(run.address)) !== null;
}

export async function waitUp(view, run, cx) {
  const seen = { typedAt: run.typedAt };
  const end = await until(cx, BACK_WAIT_MS, async () => {
    if (!stillOurs(view, run)) return "lost";
    const terminal = await terminalAt(run.address);
    if (terminal?.ended) return "ended";
    if (!terminal?.foreground?.argv?.length) return null;
    if (shellInFront(terminal)) return Date.now() - seen.typedAt >= SHELL_AGAIN_MS ? "shell" : null;
    return await isUp(run, terminal, seen) ? "up" : null;
  });
  return end === "up";
}
