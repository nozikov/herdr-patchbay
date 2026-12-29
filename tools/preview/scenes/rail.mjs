import { v_flex } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, handlers, buildStatus, railView, railModel } from "./kit.mjs";
import { CFG, S, SESSIONS } from "./fixtures.mjs";

const TX = text("rail");
const { brandView } = await imp("ui/brand.js");
const BRAND_H = 46;
const HERDR_RAIL = 44, MAC_RAIL = 76, HEIGHT = 560, TALL = 760;
const SHOWN = TX.shown;

const noneWaiting = SESSIONS.map((s) => (s.state === "waiting" ? { ...s, state: "working" } : s));
const withShown = (list) => list.map((s) => (s.name === SHOWN ? { ...s, shown: true } : s));
const many = [...SESSIONS, ...TX.more.map((row) => S(row))];
const STATES = {
  quiet: [HERDR_RAIL, HEIGHT, withShown(noneWaiting)],
  waiting: [HERDR_RAIL, HEIGHT, withShown(SESSIONS)],
  many: [HERDR_RAIL, TALL, withShown(many)],
  mac: [MAC_RAIL, HEIGHT, withShown(SESSIONS)],
  free: [HERDR_RAIL, TALL, withShown(SESSIONS), true],
};
const root = (tk, mac, children) => v_flex().size_full().bg(tk.color.side).text_color(tk.color.fg).font_family("Inter").text_size(13)
  .child(v_flex().h(BRAND_H).flex_none().child(brandView({ rail: true, mac }, tk, (k) => tr(k), { toggle() {} })))
  .children(children);
const statusOf = (list) => buildStatus(list, CFG, { t: tr });

for (const [state, [width, height, list, freeOpen]] of Object.entries(STATES)) {
  const base = { width, height, bg: (tk) => tk.color.side };
  both(`sidebar-rail_${state}`, base, (tk) => ({ about: TX.rail.about, note: TX.rail[state], build: () =>
    root(tk, width === MAC_RAIL, railView(railModel(statusOf(list)), tk, LANG, handlers(), freeOpen)) }));
}
