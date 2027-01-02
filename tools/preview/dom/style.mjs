const len = (v) => {
  if (typeof v === "number") return `${v}px`;
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "value" in v) return len(v.value);
  throw new Error(`preview stub: a length it does not understand: ${JSON.stringify(v)}`);
};
const color = (v) => {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "h" in v) return `hsla(${v.h * 360},${v.s * 100}%,${v.l * 100}%,${v.a ?? 1})`;
  throw new Error(`preview stub: a color it does not understand: ${JSON.stringify(v)}`);
};
export const FONTS = {
  Inter: '"Inter", -apple-system, sans-serif',
  "JetBrains Mono": '"JetBrains Mono", "JetBrainsMono Nerd Font Mono", "JetBrainsMono Nerd Font", Menlo, monospace',
};
const family = (f) => FONTS[f] ?? `"${f}", -apple-system, sans-serif`;

export const set = (n, props) => { for (const [k, v] of Object.entries(props)) n.css.set(k, v); };
const sides = (prefix, which, v) => {
  const map = { all: ["top", "right", "bottom", "left"], x: ["left", "right"], y: ["top", "bottom"],
    t: ["top"], b: ["bottom"], l: ["left"], r: ["right"] };
  const out = {};
  for (const s of map[which]) out[prefix.replace("$", s)] = v;
  return out;
};
const [TL, TR, BR, BL] = ["top-left", "top-right", "bottom-right", "bottom-left"];
const corners = (which, v) => {
  const map = { all: [TL, TR, BR, BL], t: [TL, TR], b: [BL, BR], l: [TL, BL], r: [TR, BR], tl: [TL], tr: [TR], bl: [BL], br: [BR] };
  return Object.fromEntries(map[which].map((c) => [`border-${c}-radius`, v]));
};

export const M = {};
const def = (names, f) => { for (const n of [].concat(names)) M[n] = f; };

def("flex", (n) => set(n, { display: "flex" }));
def("block", (n) => set(n, { display: "block" }));
def("grid", (n) => set(n, { display: "grid" }));
def("hidden", (n) => set(n, { display: "none" }));
def("invisible", (n) => set(n, { visibility: "hidden" }));
def("visible", (n) => set(n, { visibility: "visible" }));
def("flex_row", (n) => set(n, { "flex-direction": "row" }));
def("flex_col", (n) => set(n, { "flex-direction": "column" }));
def("flex_row_reverse", (n) => set(n, { "flex-direction": "row-reverse" }));
def("flex_col_reverse", (n) => set(n, { "flex-direction": "column-reverse" }));
def("flex_wrap", (n) => set(n, { "flex-wrap": "wrap" }));
def("flex_nowrap", (n) => set(n, { "flex-wrap": "nowrap" }));
def("flex_1", (n) => set(n, { flex: "1 1 0%" }));
def("flex_auto", (n) => set(n, { flex: "1 1 auto" }));
def("flex_initial", (n) => set(n, { flex: "0 1 auto" }));
def("flex_none", (n) => set(n, { flex: "none" }));
def("flex_grow", (n, v) => set(n, { "flex-grow": String(v ?? 1) }));
def("flex_shrink", (n, v) => set(n, { "flex-shrink": String(v ?? 1) }));
def("flex_shrink_1", (n) => set(n, { "flex-shrink": "1" }));
def("flex_shrink_0", (n) => set(n, { "flex-shrink": "0" }));
def("flex_basis", (n, v) => set(n, { "flex-basis": len(v) }));
for (const [k, v] of Object.entries({ start: "flex-start", end: "flex-end", center: "center", baseline: "baseline", stretch: "stretch" })) {
  def(`items_${k}`, (n) => set(n, { "align-items": v }));
  def(`self_${k}`, (n) => set(n, { "align-self": v }));
}
for (const [k, v] of Object.entries({ start: "flex-start", end: "flex-end", center: "center", between: "space-between", around: "space-around", evenly: "space-evenly" })) {
  def(`justify_${k}`, (n) => set(n, { "justify-content": v }));
  def(`content_${k}`, (n) => set(n, { "align-content": v }));
}
def("gap", (n, v) => set(n, { gap: len(v) }));
def("gap_x", (n, v) => set(n, { "column-gap": len(v) }));
def("gap_y", (n, v) => set(n, { "row-gap": len(v) }));

def("w", (n, v) => set(n, { width: len(v) }));
def("h", (n, v) => set(n, { height: len(v) }));
def("size", (n, v) => set(n, { width: len(v), height: len(v) }));
def("min_w", (n, v) => set(n, { "min-width": len(v) }));
def("min_h", (n, v) => set(n, { "min-height": len(v) }));
def("max_w", (n, v) => set(n, { "max-width": len(v) }));
def("max_h", (n, v) => set(n, { "max-height": len(v) }));
def("w_full", (n) => set(n, { width: "100%" }));
def("h_full", (n) => set(n, { height: "100%" }));
def("size_full", (n) => set(n, { width: "100%", height: "100%" }));
def("w_auto", (n) => set(n, { width: "auto" }));
def("h_auto", (n) => set(n, { height: "auto" }));
def("min_w_full", (n) => set(n, { "min-width": "100%" }));
def("max_w_full", (n) => set(n, { "max-width": "100%" }));

for (const [suffix, which] of [["", "all"], ["x", "x"], ["y", "y"], ["t", "t"], ["b", "b"], ["l", "l"], ["r", "r"]]) {
  def(`p${suffix}`, (n, v) => set(n, sides("padding-$", which, len(v))));
  def(`m${suffix}`, (n, v) => set(n, sides("margin-$", which, len(v))));
}

def("relative", (n) => set(n, { position: "relative" }));
def("absolute", (n) => set(n, { position: "absolute" }));
for (const s of ["top", "left", "right", "bottom"]) def(s, (n, v) => set(n, { [s]: len(v) }));
def("inset", (n, v) => set(n, { top: len(v), right: len(v), bottom: len(v), left: len(v) }));
def("track_scroll", (n, h) => { if (h?.bottom) set(n, { "justify-content": "flex-end" }); });
def("z_index", (n, v) => set(n, { "z-index": String(v) }));

def("overflow_hidden", (n) => set(n, { overflow: "hidden" }));
def("overflow_x_hidden", (n) => set(n, { "overflow-x": "hidden" }));
def("overflow_y_hidden", (n) => set(n, { "overflow-y": "hidden" }));
def(["overflow_scroll", "overflow_scrollbar"], (n) => set(n, { overflow: "hidden" }));
def(["overflow_y_scroll", "overflow_y_scrollbar"], (n) => set(n, { "overflow-y": "hidden", "overflow-x": "hidden" }));
def(["overflow_x_scroll", "overflow_x_scrollbar"], (n) => set(n, { "overflow-x": "hidden", "overflow-y": "hidden" }));

def("bg", (n, v) => set(n, { background: color(v) }));
def("opacity", (n, v) => set(n, { opacity: String(v) }));
def("border_color", (n, v) => set(n, { "border-color": color(v) }));
for (const [suffix, which] of [["", "all"], ["_x", "x"], ["_y", "y"], ["_t", "t"], ["_b", "b"], ["_l", "l"], ["_r", "r"]]) {
  def(`border${suffix}`, (n, v = 1) => set(n, sides("border-$-width", which, len(v))));
  for (const w of [0, 1, 2, 4, 8]) def(`border${suffix}_${w}`, (n) => set(n, sides("border-$-width", which, `${w}px`)));
}
def("rounded", (n, v) => set(n, corners("all", len(v))));
def("rounded_full", (n) => set(n, corners("all", "9999px")));
def("rounded_none", (n) => set(n, corners("all", "0")));
for (const w of ["t", "b", "l", "r", "tl", "tr", "bl", "br"]) def(`rounded_${w}`, (n, v) => set(n, corners(w, len(v))));
const SHADOW = { shadow_sm: "0 1px 2px rgba(0,0,0,.05)", shadow: "0 1px 3px rgba(0,0,0,.1),0 1px 2px rgba(0,0,0,.06)",
  shadow_md: "0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -1px rgba(0,0,0,.06)", shadow_lg: "0 10px 15px -3px rgba(0,0,0,.1),0 4px 6px -2px rgba(0,0,0,.05)",
  shadow_xl: "0 20px 25px -5px rgba(0,0,0,.1),0 10px 10px -5px rgba(0,0,0,.04)", shadow_2xl: "0 25px 50px -12px rgba(0,0,0,.25)", shadow_none: "none" };
for (const [k, v] of Object.entries(SHADOW)) def(k, (n) => set(n, { "box-shadow": v }));

def("text_color", (n, v) => set(n, { color: color(v) }));
def("text_size", (n, v) => set(n, { "font-size": len(v) }));
const TEXT = { text_xs: 12, text_sm: 14, text_base: 16, text_lg: 18, text_xl: 20, text_2xl: 24, text_3xl: 30 };
for (const [k, v] of Object.entries(TEXT)) def(k, (n) => set(n, { "font-size": `${v}px` }));
def("font_weight", (n, v) => set(n, { "font-weight": String(typeof v === "object" ? v.value ?? v : v) }));
for (const [k, v] of Object.entries({ font_thin: 100, font_light: 300, font_normal: 400, font_medium: 500, font_semibold: 600, font_bold: 700, font_extrabold: 800, font_black: 900 })) {
  def(k, (n) => set(n, { "font-weight": String(v) }));
}
def("font_family", (n, v) => set(n, { "font-family": family(v) }));
def("line_height", (n, v) => set(n, { "line-height": typeof v === "number" ? String(v) : len(v) }));
def("italic", (n) => set(n, { "font-style": "italic" }));
def("not_italic", (n) => set(n, { "font-style": "normal" }));
def("underline", (n) => set(n, { "text-decoration": "underline" }));
def("line_through", (n) => set(n, { "text-decoration": "line-through" }));
def("text_left", (n) => set(n, { "text-align": "left" }));
def("text_center", (n) => set(n, { "text-align": "center" }));
def("text_right", (n) => set(n, { "text-align": "right" }));
def("whitespace_nowrap", (n) => set(n, { "white-space": "pre" }));
def("whitespace_normal", (n) => set(n, { "white-space": "pre-wrap" }));
def("truncate", (n) => { set(n, { overflow: "hidden", "white-space": "pre" }); n.ellipsis = true; });
def("text_ellipsis", (n) => { n.ellipsis = true; });

const GPUI_REM_PX = 16;
const TAILWIND_STEP_PX = GPUI_REM_PX / 4;
const TAILWIND_SCALE_NAME = /^(inset|top|left|right|bottom|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap_x|gap_y|w|h|size|min_w|min_h|max_w|max_h)_(\d+(?:p5)?|px|full|auto|\d+_\d+)$/;
const SCALE_WORDS = { px: "1px", full: "100%", auto: "auto" };
const fraction = (v) => `${(Number(v.split("_")[0]) / Number(v.split("_")[1])) * 100}%`;
const scaleValue = (v) => SCALE_WORDS[v] ?? (/_/.test(v) ? fraction(v) : `${Number(v.replace("p5", ".5")) * TAILWIND_STEP_PX}px`);
export function scaled(k) {
  const m = TAILWIND_SCALE_NAME.exec(k);
  if (!m) return null;
  const [, base, v] = m;
  const value = scaleValue(v);
  return (n) => M[base](n, value);
}

const NO_VISUAL_MEANING = new Set(["mode", "tooltip", "track_focus", "key_context", "accessibility_label", "selectable", "scrollable",
  "occlude", "block_mouse_except_scroll", "debug", "group", "group_hover", "active", "focus", "focus_visible", "in_focus",
  "loop", "spin", "transition", "drag_over", "can_drop", "anchor", "transition_when", "role", "tab_index", "tab_stop",
  "context_menu", "stop_mouse_events_except_scroll"]);
export const ignored = (k) => NO_VISUAL_MEANING.has(k) || /^on_/.test(k) || /^cursor_/.test(k) || /^aria_/.test(k) || /^capture_/.test(k);
