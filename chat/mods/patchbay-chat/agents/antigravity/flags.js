import { keptFlagsWith, argvWith } from "../flags.js";
import { idOf } from "./config.js";

const SETS = {
  setAgain: new Set(["--model", "--effort", "--conversation", "--resume", "-r"]),
  replaced: new Set(["--continue", "-c", "--new-project"]),
  knownWithValue: new Set(["--add-dir", "--agent", "--mode", "--project", "--settings", "--log-file"]),
  knownBare: new Set(["--dangerously-skip-permissions", "--sandbox", "--no-server", "--server", "--remote-control"]),
};

export const keptFlags = (rest) => keptFlagsWith(rest, SETS);

export const argvOf = (program, sessionId, pick, kept) =>
  argvWith(program, sessionId, pick?.model ? { model: idOf(pick) } : null, kept, { effort: null, resume: "--conversation" });
