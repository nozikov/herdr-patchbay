import { both, text, handlers, LANG, modImp, imp, ago } from "./kit.mjs";
import { div } from "../dom-stub.mjs";
import { CFG } from "./fixtures.mjs";
import { FRAME, frameWindow } from "./frame.mjs";
import { claude } from "./tabs.mjs";

const D = text("notices");
const MOD = "patchbay-notices";
const { toastStack } = await modImp(MOD, "ui/toast.js");
const { STACK } = await modImp(MOD, "lib/notices.js");
const { glyphOf } = await imp("lib/glyph.js");

const PROGRAMS = { claude, codex: { agent: true, key: "codex", name: "Codex" } };
const worldOf = (id) => CFG.worlds.find((w) => w.id === id);
const noticeOf = (n) => ({ ...n, at: ago(n.ago), glyph: n.agent ? glyphOf(PROGRAMS[n.agent]) : null, terminal: n.id,
  hue: worldOf(n.world)?.hue ?? null, project: worldOf(n.world)?.projects.find((p) => p.id === n.project)?.name ?? null });
const ALL = D.notices.map(noticeOf);
const SHOWN = [ALL[0], ALL[1], ALL[3]];
const h = handlers();

both("notices", { width: FRAME.width, height: FRAME.height }, (tk, dark) => ({ about: D.about.corner, note: D.note.corner,
  hover: [`pb-notice-x-${SHOWN[0].id}`],
  build: () => frameWindow(tk, dark)
    .child(div().absolute().top(STACK.top).right(STACK.right).child(toastStack(SHOWN, tk, LANG, h))) }));
