import { keptFlags } from "./claude-flags.js";
import { box } from "./claude-box.js";
import { flag, without } from "./kept-flags.js";
import { CLAUDE_EFFORTS, modelVersion, validModel } from "./models.js";

const FULL_ACCESS = "--dangerously-skip-permissions";
const FULL_ACCESS_ALLOWED = "--allow-dangerously-skip-permissions";
const MODE = "--permission-mode";
const FULL_MODE = "bypassPermissions";
const NARROWEST_WORKING_MODE = "manual";
const MODEL = "--model";
const EFFORT = "--effort";
const NAMED_BY_THE_LOG = new Set(["--name", "-n"]);

const MODE_BY_WORDS = new Map([["bypass permissions", FULL_MODE], ["auto mode", "auto"], ["accept edits", "acceptEdits"], ["plan mode", "plan"],
  ["manual mode", "manual"]]);
const MODE_LINE = /^\s*(?:⏵⏵|⏸)\s+(.+?) on\b/;
const BOX_BOTTOM = /^\s*─{10,}/;

export function modeOnScreen(text) {
  if (box(text) === null) return null;
  const lines = text.split("\n");
  const under = lines.slice(lines.findLastIndex((l) => BOX_BOTTOM.test(l)) + 1);
  const shown = under.map((l) => MODE_LINE.exec(l)?.[1]).findLast(Boolean);
  return MODE_BY_WORDS.get(shown) ?? null;
}

const RIGHTS_VALUED = new Set([MODE]);
const RIGHTS_BARE = new Set([FULL_ACCESS]);
const allowsFullAccess = (rest) => rest.includes(FULL_ACCESS) || rest.includes(FULL_ACCESS_ALLOWED) || flag(rest, MODE) === FULL_MODE;

const MODE_IN_THE_LOG = new Map([["default", "manual"], ["auto", "auto"], ["acceptEdits", "acceptEdits"], ["plan", "plan"], ["dontAsk", "dontAsk"], [FULL_MODE, FULL_MODE]]);
const NARROWER_THAN_MANUAL = new Set(["plan", "dontAsk"]);

function modeLeft(used, sure) {
  const last = MODE_IN_THE_LOG.get(used?.mode) ?? null;
  const isLast = sure && used?.closed === true;
  return isLast || NARROWER_THAN_MANUAL.has(last) ? last : null;
}

function rights(rest, shown) {
  const mode = shown ?? NARROWEST_WORKING_MODE;
  if (mode !== FULL_MODE) return [MODE, mode];
  return allowsFullAccess(rest) ? [FULL_ACCESS] : [];
}

function sameModel(asked, used) {
  const wanted = asked.replace(/\[1m\]$/, ""), a = modelVersion(wanted), u = modelVersion(used);
  if (!u) return asked === used;
  return a ? a.family === u.family && a.major === u.major && a.minor === u.minor : wanted === u.family;
}

function model(rest, used) {
  if (used?.chosen && validModel(used.model)) return [MODEL, used.model];
  const asked = flag(rest, MODEL);
  return asked && (!used?.model || sameModel(asked, used.model)) ? [MODEL, asked] : [];
}

function effort(rest, used) {
  const level = [used?.effort, flag(rest, EFFORT)].find((x) => CLAUDE_EFFORTS.includes(x));
  return level ? [EFFORT, level] : [];
}

const flagsIn = (rest, mode, used) => [...rights(rest, mode), ...model(rest, used), ...effort(rest, used),
  ...without(keptFlags(rest), new Set([...RIGHTS_VALUED, ...NAMED_BY_THE_LOG]), RIGHTS_BARE)];

export const claudeWakeFlags = (rest, screen, used) => flagsIn(rest, modeOnScreen(screen), used);
export const claudeFlagsAfterStop = (rest, used, sure) => flagsIn(rest, modeLeft(used, sure), used);

export function claudeLaunchFlags(rest) {
  const own = [MODEL, EFFORT].flatMap((name) => (flag(rest, name) === null ? [] : [name, flag(rest, name)]));
  return [...without(keptFlags(rest), NAMED_BY_THE_LOG, new Set()), ...own];
}

export function narrowedRun(run, flags) {
  return flags.includes(MODE) ? without(run, RIGHTS_VALUED, RIGHTS_BARE) : run;
}
