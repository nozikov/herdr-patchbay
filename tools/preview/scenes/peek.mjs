import { both, text, imp, tr, HOME, LANG, ago } from "./kit.mjs";

const P = text("peek");
const { peekModel } = await imp("lib/peek.js");
const { peekView, PEEK_MAX_H, PEEK_MARGIN } = await imp("ui/peek.js");
const { PEEK_W } = await imp("roles/peek.js");
const TURN_MINUTES = 12;
const HEIGHT = Object.freeze({ done: 210, children: PEEK_MAX_H + PEEK_MARGIN * 2 });
const none = () => null;
const turnOf = { done: {}, children: { turnAt: ago(TURN_MINUTES) } };

for (const state of ["done", "children"]) {
  const { session, row } = P[state];
  const s = { ...session, ...turnOf[state] };
  both(`peek-card_${state}`, { width: PEEK_W, height: HEIGHT[state], bg: (tk) => tk.color.canvas }, (tk) => ({
    about: P.about, note: P.note[state], build: () => peekView(peekModel(s, row, tr, HOME, { lang: LANG }), tk, none) }));
}
