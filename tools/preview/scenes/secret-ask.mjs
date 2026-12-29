import { imp, both, text, LANG, handlers } from "./kit.mjs";
import { SESSIONS } from "./fixtures.mjs";

const { secretAskView } = await imp("ui/secret-ask.js");
const { SECRET_ASK_WIDTH } = await imp("roles/shared.js");

const D = text("secret-ask");
const ASKING = SESSIONS.find((s) => s.state === "working") ?? SESSIONS[0];

const model = (sample) => ({ name: ASKING.name, state: ASKING.state, program: ASKING.program, where: sample.where, command: sample.command,
  file: sample.file, interpreter: sample.interpreter ?? null, variables: sample.variables, changed: Boolean(sample.changed),
  allowAlways: sample.allowAlways !== false, busy: false, failed: false });

const scene = (state, sample, note) => both(`secret-ask${state}`, { width: SECRET_ASK_WIDTH },
  (tk) => ({ about: D.about, note, build: () => secretAskView(model(sample), tk, LANG, handlers()) }));

scene("", D.first, D.note.ask);
scene("_changed", D.changed, D.note.changed);
scene("_long", D.long, D.note.long);
scene("_general", D.general, D.note.general);
