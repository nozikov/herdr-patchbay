import { flag, keptFlagsWith, withoutRepeats, without } from "./kept-flags.js";
import { box } from "./antigravity-box.js";

const FULL_ACCESS = "--dangerously-skip-permissions";
const MODE = "--mode";
const SETTINGS = "--settings";
const OWN_LOG = "--log-file";
const MANUAL = "manual";
const WIDEST_MODE = "auto";
const NARROWER_THAN_MANUAL = "plan";
const NAMED_MODES = new Set([WIDEST_MODE, "accept-edits", NARROWER_THAN_MANUAL]);

const SETS = {
  setAgain: new Set(["--conversation", "--resume", "-r"]),
  replaced: new Set(["--continue", "-c", "--new-project"]),
  knownWithValue: new Set(["--model", "--effort", "--add-dir", "--agent", MODE, "--project", SETTINGS, OWN_LOG]),
  knownBare: new Set([FULL_ACCESS, "--sandbox", "--no-server", "--server", "--remote-control"]),
};

const MODE_SET = /^I\d{4} [\d:.]+ +\d+ \w+\.go:\d+\] SetCycleMode called: ?(.*)$/;
const LINE_INSIDE_A_LINE = /.[IWEF]\d{4} \d\d:\d\d:\d\d\.\d+ +\d+ \w+\.go:\d+\]/;

function modeNamed(word) {
  if (word === "") return MANUAL;
  return NAMED_MODES.has(word) ? word : null;
}

export function modeInProcessLog(text) {
  const lines = String(text ?? "").split("\n");
  if (lines.some((line) => LINE_INSIDE_A_LINE.test(line))) return null;
  const last = lines.map((line) => MODE_SET.exec(line)?.[1]).findLast((word) => word !== undefined);
  return last === undefined ? null : modeNamed(last.trim());
}

const HERDR_NOTE = /^\[hc\] /;
const FOOTER = /(?:^|\s{2,})(?:(auto|plan|accept-edits) · )?[A-Z][^·]* · [a-z]+(?: · .*)?$/;

export function modeOnScreen(text) {
  if (box(text) === null) return null;
  const shown = FOOTER.exec(String(text).split("\n").map((line) => line.trimEnd()).findLast((line) => line && !HERDR_NOTE.test(line)));
  return shown ? shown[1] ?? MANUAL : null;
}

const OPENS_SETTINGS = /^\/(?:config|settings)\b/;

function rowOf(line) {
  try { return JSON.parse(line); } catch { return null; }
}

export function settingsOpened(history, { id, log, since }) {
  const isOfThisRun = (row) => row.timestamp >= since && (!row.conversationId || row.conversationId === id || log.includes(row.conversationId));
  return String(history).split("\n").map(rowOf).some((row) => OPENS_SETTINGS.test(row?.display ?? "") && isOfThisRun(row));
}

function inlineSettings(value) {
  if (value === null) return {};
  const given = rowOf(value);
  return given && typeof given === "object" && !Array.isArray(given) ? given : null;
}

const PROCEEDS_WITHOUT_ASKING = new Set(["always-proceed", "proceed-in-sandbox"]);

function withoutOwnApproval({ toolPermission, ...others }) {
  return toolPermission === undefined || PROCEEDS_WITHOUT_ASKING.has(toolPermission) ? others : { ...others, toolPermission };
}

function modeFlags(mode, settings) {
  if (mode !== MANUAL) return [MODE, mode, ...(Object.keys(settings).length ? [SETTINGS, JSON.stringify(settings)] : [])];
  return [SETTINGS, JSON.stringify({ ...settings, agentMode: "" })];
}

function named(mode, kept, isNarrowed) {
  const value = flag(kept, SETTINGS), given = inlineSettings(value);
  if (!given) return [MODE, mode === MANUAL || isNarrowed ? NARROWER_THAN_MANUAL : mode, SETTINGS, value];
  const { agentMode: _, ...others } = given;
  return modeFlags(mode, isNarrowed ? withoutOwnApproval(others) : others);
}

const RIGHTS_VALUED = new Set([MODE, SETTINGS]);
const RIGHTS_BARE = new Set([FULL_ACCESS]);

function unknownMode(kept, asked) {
  return asked === NARROWER_THAN_MANUAL || flag(kept, MODE) === NARROWER_THAN_MANUAL ? NARROWER_THAN_MANUAL : MANUAL;
}

function flagsIn(kept, known, used) {
  const mode = known ?? unknownMode(kept, used?.mode);
  const isNarrowed = !known || used?.process?.settingsOpened !== false;
  const isFull = kept.includes(FULL_ACCESS) && !isNarrowed && (mode === WIDEST_MODE || mode === flag(kept, MODE));
  return [...(isFull ? [FULL_ACCESS] : []), ...named(mode, kept, isNarrowed), ...without(kept, RIGHTS_VALUED, RIGHTS_BARE)];
}

const modeOfProcess = (kept, used) => (flag(kept, OWN_LOG) === null ? used?.process?.mode ?? null : null);

export const antigravityLaunchFlags = (rest) => withoutRepeats(keptFlagsWith(rest, SETS), SETS.knownWithValue);
export const antigravityFlagsAfterStop = (launched, used) => flagsIn(launched, modeOfProcess(launched, used), used);

export function antigravityWakeFlags(rest, screen, used) {
  const kept = antigravityLaunchFlags(rest);
  return flagsIn(kept, modeOfProcess(kept, used) ?? modeOnScreen(screen), used);
}

export const namesMode = (flags) => (flags ?? []).includes(MODE) || "agentMode" in (inlineSettings(flag(flags ?? [], SETTINGS)) ?? {});

export function runInMode(run, flags) {
  if (!namesMode(flags)) return run;
  const valued = new Set(flags.includes(SETTINGS) ? RIGHTS_VALUED : [MODE]);
  return without(run, valued, flags.includes(FULL_ACCESS) ? new Set() : RIGHTS_BARE);
}
