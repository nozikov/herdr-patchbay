import * as config from "./config.js";
import * as flags from "./flags.js";
import * as screen from "./screen.js";
import { slash } from "./slash.js";
import { find, resolve, choices } from "./sessions.js";
import { read, isPrompt } from "./log.js";
import { step } from "./steps.js";
import { outputs } from "./output.js";

const NAME = "Antigravity";

export default Object.freeze({
  kind: "antigravity", name: NAME, program: "agy",
  defaultsScript: config.defaultsScript, parseDefaults: config.parseDefaults, current: config.current,
  menu: (dflt) => config.menu(dflt, NAME), row: config.row, switchModel: config.switchModel,
  keptFlags: flags.keptFlags, argv: flags.argvOf,
  quit: screen.quit, quiet: screen.quiet, box: screen.box, startScreen: null, steer: screen.steer,
  stopKeys: screen.stopKeys, unwrap: null, stopsSilent: false,
  slash, find, logOf: null, resolve, bindsConversations: true, choices,
  read, bigCall: step, isPrompt, outputs,
  permissions: null, questions: null, daemon: null, side: false, sidePrompt: false,
  window: () => null, cleanSlateAt: () => null,
});
