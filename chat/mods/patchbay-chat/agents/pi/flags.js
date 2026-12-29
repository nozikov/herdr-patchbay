import { keptFlagsWith, argvWith } from "../flags.js";

const SETS = {
  setAgain: new Set(["--model", "--thinking", "--session", "--session-id", "--resume", "-r"]),
  replaced: new Set(["--continue", "-c", "--fork", "--no-session"]),
  knownWithValue: new Set(["--name", "-n", "--provider", "--tools", "-t", "--exclude-tools", "-xt",
    "--session-dir", "--append-system-prompt", "--system-prompt"]),
  knownBare: new Set(["--verbose", "--safe-mode"]),
};

export const keptFlags = (rest) => keptFlagsWith(rest, SETS);

export const argvOf = (program, sessionId, pick, kept) => argvWith(program, sessionId, pick, kept, { effort: "--thinking", resume: "--session" });