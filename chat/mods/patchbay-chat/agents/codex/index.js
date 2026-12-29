import * as config from "./config.js";
import * as screen from "./screen.js";
import { slash } from "./slash.js";
import { find, logOf, resolve, choices, continues, forkOf } from "./sessions.js";
import { read, isPrompt } from "./log.js";
import { outputs } from "./output.js";
import { switchModel } from "./model-switch.js";
import { toolStep } from "../steps.js";
import * as daemon from "./daemon.js";
import { fromRequest } from "./questions.js";

const NAME = "Codex";

export default Object.freeze({
  kind: "codex", name: NAME, program: "codex",
  defaultsScript: config.defaultsScript, parseDefaults: config.parseDefaults, current: config.current,
  menu: (dflt, currentRow) => config.menu(dflt, NAME, currentRow), row: (c) => c?.model ?? null, switchModel,
  keptFlags: config.keptFlags, argv: config.argvOf,
  quit: screen.quit, quiet: screen.quiet, box: null, startScreen: screen.startScreen, steer: null,
  stopKeys: null, unwrap: null, stopsSilent: false,
  slash, find, logOf, resolve, bindsConversations: true, choices, continues, forkOf, side: true,
  read, bigCall: toolStep, isPrompt, outputs, permissions: null, questions: null,
  window: (meta) => meta?.window ?? null, cleanSlateAt: () => null,
  daemon: Object.freeze({ file: daemon.file, threadOf: daemon.threadOf, args: daemon.args, parse: daemon.parse, ask: fromRequest,
    turns: daemon.SWITCHES.turns, approvals: daemon.SWITCHES.approvals }),
});
