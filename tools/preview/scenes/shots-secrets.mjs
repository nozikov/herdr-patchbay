import { imp, text, handlers } from "./kit.mjs";
import { claude } from "./tabs.mjs";
import { EN, DARK, shot } from "./shots-kit.mjs";

const TX = text("shots-secrets");
const { secretAskView } = await imp("ui/secret-ask.js");
const { SECRET_ASK_WIDTH } = await imp("roles/shared.js");

shot("secrets", { width: SECRET_ASK_WIDTH }, () => secretAskView({ name: TX.session, state: "working", program: claude,
  where: TX.where, command: TX.command, file: TX.file, interpreter: TX.interpreter, variables: TX.variables,
  changed: false, allowAlways: true, busy: false, failed: false }, DARK, EN, handlers()));
