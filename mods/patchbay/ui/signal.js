import { div, svg, image } from "gpui-kit";

const DOT = 8;
const HALO = 14;
const CORE = 6;
const ARC = "mods/patchbay/icons/arc.svg";
const PULSE = { from: 0.45, to: 1, period: 1200 };
const MOTION_MS = 10000;
const STILL_SLACK_MS = 50;
const MOTION_KEYS = 1000;
const FORGET_MS = 3600 * 1000;
const MOVING_STATES = new Set(["working", "waiting", "blocked"]);
const motion = { seen: new Map(), soonest: Infinity };

function remember(key, state, now) {
  if (motion.seen.size >= MOTION_KEYS) {
    for (const [old, was] of motion.seen) if (was.at < now - FORGET_MS) motion.seen.delete(old);
  }
  motion.seen.set(key, { state, at: now });
}

function moves(key, state) {
  if (key == null) return false;
  const now = Date.now();
  const was = motion.seen.get(key);
  const at = was?.state === state ? was.at : now;
  if (at === now) remember(key, state, now);
  const until = at + MOTION_MS;
  if (until <= now || !MOVING_STATES.has(state)) return false;
  motion.soonest = Math.min(motion.soonest, until);
  return true;
}

const RISE = 2;
const DIP = 1;
const BOUNCE_MS = 700;
const STEP_MS = 175;
const HOP_HALF = BOUNCE_MS / STEP_MS / 2;
const HOP_LINE = (RISE + DIP) / HOP_HALF;
const HOP_STEPS = 2 * HOP_HALF;
const HOPS = Array.from({ length: HOP_STEPS }, (_, at) => `${"a\n".repeat(HOP_HALF - Math.abs(HOP_HALF - ((at + 1) % HOP_STEPS)))}a`);

function steps(key, state) {
  return key != null && state === "working";
}

function hop(el, stepping, rest = 0) {
  if (!stepping) return el.absolute().top(rest).left(rest);
  return div().absolute().top(rest - RISE - HOP_LINE).left(rest).flex().flex_col()
    .child(div().w(1).text_size(1).line_height(`${HOP_LINE}px`).invisible().frames(HOPS, STEP_MS))
    .child(el);
}

function pulse(el, moving) {
  return moving ? el.loop("opacity", PULSE) : el;
}

function drawnStill(view, cx) {
  const at = motion.soonest;
  motion.soonest = Infinity;
  if (at === Infinity || (view.stillAt != null && view.stillAt <= at)) return;
  view.stillAt = at;
  cx?.timer?.after(Math.max(0, at - Date.now() + STILL_SLACK_MS), (later) => {
    view.stillAt = null;
    later.notify();
  });
}

function stillView(Cls) {
  const { render } = Cls.prototype;
  Cls.prototype.render = function renderStill(cx) {
    const tree = render.call(this, cx);
    drawnStill(this, cx);
    return tree;
  };
  return Cls;
}

export { glyphOf } from "../lib/glyph.js";
export { moves, stillView };
const WORLD_PICTURES = "data/patchbay/world-pictures/";
const PAD_EDGE = 3;
const ASKING = new Set(["waiting", "blocked"]);
function pictureSignal(state, tk, path, key = null, { side = tk.size.icon, edge = PAD_EDGE } = {}) {
  const t = tk.tint, c = tk.color;
  const box = div().size(side).flex_none().relative();
  const face = image(path).size(side).rounded(side / 4);
  const around = (by) => div().size(side + 2 * by).absolute().top(-by).left(-by).rounded(tk.size.r);
  const ring = (color) => around(edge).border_2().border_color(color).bg(t?.halo?.(color) ?? `${color}33`);
  if (state === "working") return box.child(around(PAD_EDGE).bg(t?.pad ?? `${c.run}24`)).child(hop(face, steps(key, state)));
  if (ASKING.has(state)) return box.child(pulse(ring(t?.ringWait ?? c.wait), moves(key, state))).child(face.absolute().top(0).left(0));
  if (state === "done") return box.child(ring(t?.ringDone ?? c.done)).child(face.absolute().top(0).left(0));
  return box.child(face);
}

function glyphSignal(state, tk, path, key = null) {
  if (path.startsWith(WORLD_PICTURES)) return pictureSignal(state, tk, path, key);
  const c = tk.color;
  const moving = moves(key, state);
  const size = tk.size.glyph ?? 14;
  const box = div().size(tk.size.icon).flex_none().flex().items_center().justify_center();
  const glyph = (color) => svg(path).size(size).flex_none().text_color(color);
  if (state === "working") {
    const pad = tk.size.pad ?? 20;
    const edge = (pad - tk.size.icon) / 2;
    const rest = (tk.size.icon - size) / 2;
    return box.relative()
      .child(div().size(pad).absolute().top(-edge).left(-edge).rounded(tk.size.r).bg(tk.tint?.pad ?? tk.tint?.run ?? `${c.run}24`))
      .child(hop(glyph(c.run), steps(key, state), rest));
  }
  if (state === "waiting") return box.child(pulse(glyph(c.wait), moving));
  if (state === "done") return box.child(glyph(c.done));
  return box.child(glyph(c.fg3));
}

export function signal(state, tk, glyph = null, key = null) {
  if (glyph) return glyphSignal(state, tk, glyph, key);
  const c = tk.color;
  const moving = moves(key, state);
  const box = div().size(tk.size.icon).flex_none().flex().items_center().justify_center();
  const halo = (color) => tk.tint?.halo?.(color) ?? `${color}33`;
  const led = (color) => div().size(HALO).flex_none().flex().items_center().justify_center().rounded(HALO / 2).bg(halo(color))
    .child(div().size(DOT).rounded(DOT / 2).bg(color));
  if (state === "waiting") return box.child(pulse(led(c.wait), moving));
  if (state === "working") {
    return box.child(div().size(HALO).flex_none().relative().flex().items_center().justify_center()
      .child(svg(ARC).size(HALO).absolute().top(0).left(0).text_color(c.run))
      .child(hop(div().size(CORE).rounded(CORE / 2).bg(c.run), steps(key, state), (HALO - CORE) / 2)));
  }
  if (state === "done") return box.child(div().size(DOT).rounded(DOT / 2).border_2().border_color(c.done));
  return box;
}

function tileLook(state, tk) {
  const c = tk.color, t = tk.tint;
  if (state === "waiting") return [t?.wait ?? `${c.wait}24`, c.wait];
  if (state === "working") return [t?.pad ?? `${c.run}24`, c.run];
  if (state === "done") return [t?.halo?.(c.done) ?? `${c.done}33`, c.done];
  return [c.raise, c.fg3];
}

const TILE_PICTURE = { side: 22, edge: 4 };

function tileMotion(icon, state, tk, key) {
  if (state === "working") return div().size(tk.size.icon).flex_none().relative().child(hop(icon, steps(key, state)));
  return pulse(icon, state === "waiting" && moves(key, state));
}

export function tile(state, tk, glyph = null, key = null) {
  if (!glyph) return div().size(tk.size.tile).flex_none().flex().items_center().justify_center().child(signal(state, tk, null, key));
  const slot = div().size(tk.size.tile).flex_none().flex().items_center().justify_center();
  if (glyph.startsWith(WORLD_PICTURES)) return slot.child(pictureSignal(state, tk, glyph, key, TILE_PICTURE));
  const [bg, fg] = tileLook(state, tk);
  const icon = svg(glyph).size(tk.size.icon).flex_none().text_color(fg);
  return slot.rounded(tk.size.tileR).bg(bg)
    .child(tileMotion(icon, state, tk, key));
}
