import { div, svg } from "gpui-kit";

const DOT = 8;
const HALO = 14;
const CORE = 6;
const ARC = "mods/patchbay-chat/icons/arc.svg";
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

export { moves, pulse, stillView };

export function led(color, turns = false, key = null) {
  if (turns) {
    return div().size(HALO).flex_none().relative().flex().items_center().justify_center()
      .child(svg(ARC).size(HALO).absolute().top(0).left(0).text_color(color))
      .child(hop(div().size(CORE).rounded(CORE / 2).bg(color), steps(key, "working"), (HALO - CORE) / 2));
  }
  return div().size(HALO).flex_none().flex().items_center().justify_center().rounded(HALO / 2).bg(`${color}33`)
    .child(div().size(DOT).rounded(DOT / 2).bg(color));
}
