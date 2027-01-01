import { hc } from "herdr";
import { cutShort, unsettled } from "../lib/arrival.js";
import { resumePlan } from "../lib/history.js";
import { lineIn, shellQuiet } from "../lib/shell-line.js";
import { endProgram, screenOf, programsOfThisRun } from "../io.js";
import { withMemoryRule } from "./coordinator-memory.js";
import { stillOurs } from "./update-hold.js";
import { lookAt, shellInFront, terminalAt } from "./update-look.js";

const POLL_MS = 500;
const SHELL_POLLS = 20;
const PROMPT_POLLS = 6;
const BACK_POLLS = 120;
const SHELL_AGAIN_POLLS = 10;

async function until(cx, polls, look) {
  for (let i = 0; i < polls; i++) {
    await cx.sleep(POLL_MS);
    const end = await look();
    if (end) return end;
  }
  return null;
}

export async function endAgent(run, cx) {
  const isGone = await endProgram(run.pid);
  const end = await until(cx, SHELL_POLLS, async () => {
    const terminal = await terminalAt(run.address);
    if (terminal?.ended) return "ended";
    return shellInFront(terminal) ? "shell" : null;
  });
  if (end) return end;
  return !isGone && (await terminalAt(run.address))?.foreground?.pid === run.pid ? "alive" : "unknown";
}

export async function startLine(view, run, request) {
  const plan = resumePlan(await withMemoryRule(view.config, request), view.config, await programsOfThisRun());
  run.line = plan.error ? null : lineIn(plan.cwd, plan.agentArgv);
  return Boolean(run.line);
}

export async function typeStart(run, cx) {
  const isQuiet = await until(cx, PROMPT_POLLS, async () => shellQuiet(await screenOf(run.address)));
  if (!shellInFront(await terminalAt(run.address))) return false;
  if (!isQuiet) await hc(["keys", run.address, "ctrl+u"]).catch(() => null);
  try {
    const sent = await hc(["send", run.address, "--json", "--", run.line]);
    return sent.code === 0 || unsettled(sent);
  } catch (e) { return cutShort(e); }
}

export async function waitUp(view, run, cx) {
  const seen = {};
  let shells = 0;
  const end = await until(cx, BACK_POLLS, async () => {
    if (!stillOurs(view, run)) return "unknown";
    const what = await lookAt(run, seen);
    shells = what === "shell" ? shells + 1 : 0;
    if (what === "shell") return shells >= SHELL_AGAIN_POLLS ? what : null;
    return what === "unknown" ? null : what;
  });
  return end ?? "unknown";
}
