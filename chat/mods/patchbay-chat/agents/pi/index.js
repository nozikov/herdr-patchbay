import * as config from "./config.js";
import * as flags from "./flags.js";
import * as screen from "./screen.js";
import { slash } from "./slash.js";
import { find, resolve, continues } from "./sessions.js";
import { read, isPrompt } from "./log.js";
import { toolStep } from "../steps.js";

const NAME = "Pi";

export default Object.freeze({
  kind: "pi", name: NAME, program: "pi",
  defaultsScript: config.defaultsScript, parseDefaults: config.parseDefaults, current: config.current,
  menu: (dflt) => config.menu(dflt, NAME), row: config.row, switchModel: config.switchModel,
  keptFlags: flags.keptFlags, argv: flags.argvOf,
  quit: screen.quit, quiet: screen.quiet, box: screen.box, startScreen: screen.startScreen, steer: screen.steer,
  stopKeys: screen.stopKeys, unwrap: screen.unwrap, stopsSilent: false,
  slash, find, logOf: null, resolve, bindsConversations: true, choices: null, continues,
  read, bigCall: toolStep, isPrompt,
  permissions: null, questions: null, daemon: null, side: false, sidePrompt: false,
  window: () => null, cleanSlateAt: () => null,
});
