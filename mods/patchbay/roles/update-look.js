import { hc } from "herdr";
import { isShell } from "../lib/shell-line.js";
import { boxWords, readsBox } from "../lib/sleep-rules.js";
import { screenOf } from "../io.js";

const SILENT_UP_MS = 8000;
const NO_BOX_MS = 15000;
const BOX_STEADY_MS = 1000;
const NO_BOX_AT_WORK_MS = 60000;
const ASKING = "blocked";

export async function terminalAt(address) {
  try {
    const { stdout, stderr } = await hc(["get", address, "--json"]);
    if (!stdout && JSON.parse(stderr).error.kind === "not_found") return { ended: true };
    const terminal = JSON.parse(stdout);
    return terminal.state === "live" ? terminal : { ended: true };
  } catch { return null; }
}

export const shellInFront = (terminal) => isShell(terminal?.foreground?.argv?.[0]);

function stands(seen, what, forMs) {
  if (seen.what !== what) Object.assign(seen, { what, since: Date.now() });
  return Date.now() - seen.since >= forMs;
}

function withBox(seen, state) {
  return stands(seen, "box", state === null ? SILENT_UP_MS : BOX_STEADY_MS) ? "up" : null;
}

function withoutAgent(terminal) {
  if (terminal?.ended) return "ended";
  if (!terminal?.foreground?.argv?.length) return "unknown";
  return shellInFront(terminal) ? "shell" : null;
}

export async function lookAt({ address, agent }, seen) {
  const terminal = await terminalAt(address), none = withoutAgent(terminal);
  if (none) { seen.pid = null; return none; }
  seen.pid = terminal.foreground.pid;
  const state = terminal.status?.state ?? null;
  if (state === ASKING) return "asks";
  if (!readsBox(agent) || boxWords(agent, await screenOf(address)) !== null) return withBox(seen, state);
  return stands(seen, "no box", state === "working" ? NO_BOX_AT_WORK_MS : NO_BOX_MS) ? "asks" : null;
}
