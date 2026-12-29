import { both, text, modImp } from "./kit.mjs";

const D = text("stripe-counts");
const { stripeView, TOOL_PANELS, TOOL_WINDOWS, STRIPE } = await modImp("patchbay-tabs", "stripe.js");
const SIZE = { width: STRIPE.width, height: 300, bg: (tk) => tk.color.side };
const noop = () => {};

function column(tk, counts) {
  const v = { tk, c: tk.color, hover: noop, place: noop, stop: noop, toggle: noop };
  const panels = TOOL_PANELS.map((p) => ({ ...p, on: p.id === "changes" }));
  const windows = TOOL_WINDOWS.map((w) => ({ ...w, open: noop, ...counts[w.id] }));
  return stripeView(v, panels, windows);
}

const STATES = [
  ["new", { tasks: { count: 3, fresh: true }, ideas: { count: 5 } }],
  ["seen", { ideas: { count: 5 } }],
  ["many", { tasks: { count: 120, fresh: true }, ideas: { count: 12 } }],
  ["empty", {}],
];
for (const [state, counts] of STATES) {
  both(`stripe-counts_${state}`, SIZE, (tk) => ({ note: D.notes[state],
    build: () => column(tk, counts) }));
}
