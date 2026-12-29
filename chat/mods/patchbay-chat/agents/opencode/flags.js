import { keptFlagsWith, argvWith } from "../flags.js";

const SETS = {
  setAgain: new Set(["--model", "-m", "--session", "-s"]),
  replaced: new Set(["--continue", "-c", "--prompt", "--fork"]),
  knownWithValue: new Set(["--agent", "--server", "--log-level"]),
  knownBare: new Set(["--auto", "--standalone", "--print-logs"]),
};

export const keptFlags = (rest) => keptFlagsWith(rest, SETS);

export const argvOf = (program, sessionId, pick, kept) => argvWith(program, sessionId, pick, kept, { effort: null, resume: "--session" });