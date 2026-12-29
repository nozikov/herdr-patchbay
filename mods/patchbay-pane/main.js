import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, home, shared, setShared } from "herdr";
import { uiOf, chatty, rowOf, paneStatus } from "./lib.js";

const VIEW_ACT = "patchbay.view.act";
const ROWS = "patchbay.sessions";
const SWITCH = 26;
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
const NO_LINE = "#00000000";

const AGENT_GLYPHS = new Set(["codex"]);
function glyphOf(program) {
  if (!program) return null;
  if (program.coordinator === true) return program.pic ?? "mods/patchbay/icons/coordinator.svg";
  return AGENT_GLYPHS.has(program.key) ? `mods/patchbay/icons/agent-${program.key}.svg` : program.icon ?? null;
}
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
  if (state === "blocked") return box.child(pulse(glyph(c.wait), moving));
  if (state === "done") return box.child(glyph(c.done));
  return box.child(glyph(c.fg3));
}

function led(color, turns = false, key = null) {
  if (turns) {
    return div().size(HALO).flex_none().relative().flex().items_center().justify_center()
      .child(svg(ARC).size(HALO).absolute().top(0).left(0).text_color(color))
      .child(hop(div().size(CORE).rounded(CORE / 2).bg(color), steps(key, "working"), (HALO - CORE) / 2));
  }
  return div().size(HALO).flex_none().flex().items_center().justify_center().rounded(HALO / 2).bg(`${color}33`)
    .child(div().size(DOT).rounded(DOT / 2).bg(color));
}

function tabLook(el, on, c) {
  return el.text_size(13).font_weight(on ? 600 : 500).text_color(on ? c.fg : c.fg3)
    .border_b_2().border_color(on ? c.acc : NO_LINE);
}

function viewOption(c, p, v, label, on) {
  return tabLook(h_flex().id(`pph-view-${v}-${p.pane}`).h(SWITCH).flex_none().items_center().whitespace_nowrap(), on, c)
    .when(!on, (el) => el.cursor_pointer()
      .on_click((_e, cx) => { cx.stop_propagation(); this.toChat(p); }))
    .child(label);
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  if (cwd === h) return "~";
  return cwd.startsWith(`${h}/`) ? `~${cwd.slice(h.length)}` : cwd;
}

const paneName = (p, shellWord) => ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || shellWord;

class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(c, id, iconName, command, args) {
    return div()
      .id(id)
      .p(4)
      .rounded(4)
      .text_color(c.fg3)
      .hover((s) => s.bg(c.raise).text_color(c.fg))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/patchbay-pane/${iconName}.svg`).size(16));
  }

  glyphLight(tk, path, state, key) {
    return glyphSignal(state, tk, path, key);
  }

  toChat(p) {
    run("pane.focus", { pane: p.pane });
    setShared(VIEW_ACT, { id: rowOf(shared(ROWS), p.terminal)?.id ?? null, addr: p.terminal, view: "chat", at: Date.now() });
  }

  switcher(ui, p) {
    const c = ui.color;
    const opt = (v, label, on) => viewOption.call(this, c, p, v, label, on);
    return h_flex().id(`pph-view-${p.pane}`).flex_none().h(SWITCH).gap(14).items_center()
      .tooltip(ui.text.hint)
      .child(opt("terminal", ui.text.terminal, true))
      .child(opt("chat", ui.text.chat, false));
  }

  headerPart(ui, p) {
    const name = paneName(p, ui.text.shell);
    const row = rowOf(shared(ROWS), p.terminal);
    const st = paneStatus(p, shared(ROWS));
    const glyph = p.program?.agent || row ? glyphOf(row?.program ?? p.program) : null;
    const pic = glyph ? this.glyphLight(ui, glyph, st, p.terminal) : icon(p.program, 16, ui.color.fg3);
    return { name, st, glyph, pic };
  }

  render(_cx) {
    const ui = uiOf(shared("patchbay.ui"));
    const c = ui.color;
    const p = this.me();
    if (!p) return div();
    const { name, st, glyph, pic } = this.headerPart(ui, p);
    const pane = p.pane;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(12)
      .gap(8)
      .items_center()
      .bg(c.panel)
      .border_b(1)
      .border_color(c.line)
      .text_size(12)
      .font_family("Inter")
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_weight(600).text_size(13).text_color(c.fg).child(name))
      .child(div().flex_1().truncate().text_color(c.fg3).font_family("JetBrains Mono").child(folder(p.cwd)))
      .when(st === "working" && !glyph, el => el.child(led(c.run, true, p.terminal)))
      .when(st === "blocked", el => el.child(div().flex_none().px(8).h(20).flex().items_center().rounded(6).bg(ui.tint?.wait ?? `${c.wait}24`).text_size(11).font_weight(600).text_color(c.wait).child(ui.text.needsYou)))
      .when(st === "done" && !glyph, el => el.child(div().size(8).flex_none().rounded(4).border_2().border_color(c.done)))
      .when(this.hovered, el => el
        .child(this.button(c, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(c, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(c, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(c, `ph-x-${pane}`, "close", "pane.close", { pane })))
      .when(chatty(p), (el) => el.child(this.switcher(ui, p)));
  }
}

export default stillView(Pane);
