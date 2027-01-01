import tasks from "./tasks.js";
import * as config from "./config.js";
import * as flags from "./flags.js";
import * as screen from "./screen.js";
import { slash } from "./slash.js";
import { find, logOf } from "./conversations.js";
import { read, isPrompt } from "./log.js";
import { switchModel } from "./model-switch.js";
import { claudeStep } from "../steps.js";
import * as questions from "./questions.js";
import { commandsLeft } from "./commands-left.js";
import * as permissions from "./permissions.js";
import { windowOf } from "./window.js";

const NAME = "Claude Code";
const CLEAN_SLATE_AT = 100000;

export default Object.freeze({
  ...tasks, commandsLeft, kind: "claude", name: NAME, program: "claude",
  defaultsScript: config.defaultsScript, parseDefaults: config.parseDefaults, current: config.current,
  menu: (dflt, currentRow) => config.menu(dflt, NAME, currentRow), row: config.row, switchModel,
  keptFlags: flags.keptFlags, argv: flags.argvOf,
  quit: screen.quit, quiet: screen.quiet, box: screen.box, startScreen: null, steer: screen.steer,
  stopKeys: screen.stopKeys, unwrap: screen.unwrap, stopsSilent: true,
  slash, find, logOf, resolve: async (found) => found, bindsConversations: false, choices: null,
  read, bigCall: claudeStep, isPrompt,
  permissions: Object.freeze({ read: permissions.read, requestOf: permissions.requestOf, callsOf: permissions.callsOf, key: permissions.key, wordsFor: permissions.wordsFor }),
  questions: Object.freeze({ read: questions.read, keys: questions.keys, flow: questions.flow }), daemon: null, side: true, sidePrompt: true,
  window: windowOf, cleanSlateAt: () => CLEAN_SLATE_AT,
});
