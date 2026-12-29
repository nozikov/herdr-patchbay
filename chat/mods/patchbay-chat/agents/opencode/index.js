import * as config from "./config.js";
import * as flags from "./flags.js";
import * as screen from "./screen.js";
import { slash } from "./slash.js";
import { find, resolve, continues, choices, forkOf } from "./sessions.js";
import { read, isPrompt } from "./log.js";
import { step } from "./steps.js";
import * as daemon from "./daemon.js";
import { fromRequest } from "./questions.js";

const NAME = "OpenCode";

export default Object.freeze({
  kind: "opencode", name: NAME, program: "opencode",
  defaultsScript: config.defaultsScript, parseDefaults: config.parseDefaults, current: config.current,
  menu: (dflt) => config.menu(dflt, NAME), row: config.row, switchModel: null,
  keptFlags: flags.keptFlags, argv: flags.argvOf,
  quit: screen.quit, quiet: screen.quiet, box: null, startScreen: screen.startScreen, steer: null,
  stopKeys: null, unwrap: null, stopsSilent: false,
  slash, find, logOf: null, resolve, bindsConversations: true, choices, continues, forkOf, side: false, sidePrompt: false,
  read, bigCall: step, isPrompt, permissions: null, questions: null,
  window: () => null, cleanSlateAt: () => null,
  daemon: Object.freeze({ file: daemon.file, threadOf: daemon.threadOf, args: daemon.args, parse: daemon.parse, ask: fromRequest,
    model: true,
    turns: daemon.SWITCHES.turns, approvals: daemon.SWITCHES.approvals }),
});
