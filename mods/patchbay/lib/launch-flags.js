import { opencodeAuto } from "./agent-box.js";
import { claudeFlagsAfterStop, claudeLaunchFlags, claudeWakeFlags, narrowedRun } from "./claude-wake.js";
import { antigravityFlagsAfterStop, antigravityLaunchFlags, antigravityWakeFlags, namesMode, runInMode } from "./antigravity-wake.js";
import { flagUnits, keptFlagsWith, nameOf, unitKey, withoutRepeats } from "./kept-flags.js";

const RESTORED_BY_CODEX = /^(model|model_reasoning_effort|sandbox_mode|sandbox_workspace_write|approval_policy|approvals_reviewer|default_permissions|permissions)(\.|=)/;
const CONFIG_FLAGS = new Set(["-c", "--config"]);
const overrideOf = (flags, i) => (nameOf(flags[i]) === flags[i] ? flags[i + 1] : flags[i].slice(nameOf(flags[i]).length + 1));

function withoutRestored(flags) {
  const out = [];
  for (let i = 0; i < flags.length; i++) {
    const isPair = CONFIG_FLAGS.has(flags[i]);
    const isRestored = CONFIG_FLAGS.has(nameOf(flags[i])) && RESTORED_BY_CODEX.test(overrideOf(flags, i));
    if (!isRestored) out.push(...flags.slice(i, i + (isPair ? 2 : 1)));
    if (isPair) i++;
  }
  return out;
}

const AUTO = "--auto";
const withAutoAsShown = (flags, screen) => (opencodeAuto(screen) ? flags : flags.filter((x) => x !== AUTO));

const MODEL = "--model";
const CONTINUE = "--continue";
const KEPT = new Map([
  ["claude", { program: "claude", wake: claudeWakeFlags, launch: claudeLaunchFlags, afterStop: claudeFlagsAfterStop, runWith: narrowedRun }],
  ["antigravity", { program: "agy", wake: antigravityWakeFlags, launch: antigravityLaunchFlags, afterStop: antigravityFlagsAfterStop, runWith: runInMode, namesRights: namesMode }],
  ["codex", { program: "codex", refine: withoutRestored, sets: {
    setAgain: new Set(["-C", "--cd", "-m", MODEL, "-s", "--sandbox", "-a", "--ask-for-approval"]),
    replaced: new Set(["--last", "--worktree"]),
    knownWithValue: new Set(["-c", "--config", "-p", "--profile", "--add-dir", "--enable", "--disable", "--local-provider", "--remote", "--remote-auth-token-env"]),
    knownBare: new Set(["--search", "--oss", "--no-alt-screen", "--no-daemon", "--strict-config", "--dangerously-bypass-hook-trust"]),
  } }],
  ["opencode", { program: "opencode", refine: withAutoAsShown, sets: {
    setAgain: new Set(["--session", "-s"]),
    replaced: new Set([CONTINUE, "-c", "--fork"]),
    knownWithValue: new Set(["--server", "--log-level"]),
    knownBare: new Set([AUTO, "--standalone", "--print-logs"]),
  } }],
]);

const RUNNER_AND_PROGRAM = 2;
const programName = (arg) => String(arg).split("/").pop().replace(/\.(js|exe)$/, "");

const programAt = (known, words) => words.findIndex((x) => programName(x) === known.program);

function flagsAfter(known, argv, at, screen) {
  const kept = withoutRepeats(keptFlagsWith(argv.slice(at + 1), known.sets), known.sets.knownWithValue);
  return known.refine ? known.refine(kept, screen) : kept;
}

export function launchFlagsOf(agent, argv, screen = null, used = null) {
  const known = KEPT.get(agent);
  if (!known) return [];
  const words = Array.isArray(argv) ? argv : [];
  const at = programAt(known, words.slice(0, RUNNER_AND_PROGRAM));
  if (known.wake) return known.wake(at < 0 ? [] : words.slice(at + 1), screen, used);
  return at < 0 ? [] : flagsAfter(known, words, at, screen);
}

export function stoppedFlagsOf(agent, argv) {
  const known = KEPT.get(agent);
  if (!known || !Array.isArray(argv)) return undefined;
  const at = programAt(known, argv);
  if (at < 0) return undefined;
  return known.launch ? known.launch(argv.slice(at + 1)) : flagsAfter(known, argv, at, null);
}

export function flagsAfterStop(agent, launched, used, sure) {
  const known = KEPT.get(agent);
  return known?.afterStop ? known.afterStop(launched ?? [], used, sure) : launched;
}

export const flagsOfUnknownMode = (agent, launched) => flagsAfterStop(agent, launched, null, false);

function unitsWithWords(flags) {
  const units = [];
  for (const word of flags) {
    if (units.length === 0 || String(word).startsWith("-")) units.push([word]);
    else units.at(-1).push(word);
  }
  return units;
}

export function flagsBeyondRun(agent, flags, run) {
  const known = KEPT.get(agent);
  const unitsOf = (words) => (known?.wake ? unitsWithWords(words) : flagUnits(words, known?.sets.knownWithValue ?? new Set()));
  const given = new Set(unitsOf(run.slice(1)).map(unitKey));
  return unitsOf(flags).filter((unit) => !given.has(unitKey(unit))).flat();
}

export const runWithFlags = (agent, run, flags) => KEPT.get(agent)?.runWith?.(run, flags) ?? run;

export const namesItsRights = (agent, flags) => KEPT.get(agent)?.namesRights?.(flags) ?? true;
