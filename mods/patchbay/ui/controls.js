import { div } from "gpui-kit";
import { v_flex, h_flex, Input, Popup } from "gpui-base";
import { icon } from "./icons.js";
import { kbd, worldMark } from "./kit.js";
import { unreadDot } from "./unread.js";

const UI_FONT = "Inter";
const MONO = "JetBrains Mono";
export const FILLED_HEIGHT = 28;
export const BUTTON_PX = 10;
const R_SMALL_BOX = 4, R_CHIP = 3;
const LABEL_TO_DOT = 6;
const PIC_CHIP_LEFT = 6;
const stop = (f) => (e, cx) => { cx.stop_propagation(); f(e, cx); };
const samePoint = (a, b) => a != null && b != null && a.x === b.x && a.y === b.y;
const selectGuard = new Map();
function guardOf(id) {
  let g = selectGuard.get(id);
  if (!g) { g = { outAt: null, skip: false }; selectGuard.set(id, g); }
  return g;
}

function levelChip(el, on, c, onClick) {
  return el.h(26).px(9).items_center().justify_center().flex_none().rounded(7)
    .whitespace_nowrap().text_size(12)
    .when(on, (x) => x.bg(c.sel).text_color(c.fg).font_weight(600))
    .when(!on, (x) => x.bg(c.raise).font_weight(500).text_color(c.fg2).cursor_pointer().hover((s) => s.text_color(c.fg))
      .on_click(onClick));
}

function focusRing(el, focused, c) {
  return el.when(focused, (x) => x.border_1().border_color(c.acc));
}

function buttonLook(el, ghost, fill, c, { primary, textFg, enabled, onClick }) {
  return el.text_size(12).font_weight(primary ? 600 : 500).whitespace_nowrap()
    .when(!ghost || primary, (x) => x.bg(primary ? fill : c.raise))
    .text_color(primary ? c.accFg : textFg)
    .when(!enabled, (x) => x.opacity(0.5))
    .when(enabled && Boolean(onClick), (x) => x.cursor_pointer().hover((s) => s.opacity(0.85))
      .on_click(stop((e, cx) => onClick(e, cx))));
}

export function segmented(id, options, value, onPick, tk) {
  const c = tk.color;
  return h_flex().id(id).flex_none().gap(4).items_center()
    .children(options.map(([v, label, news = false, pic = null]) => {
      const on = v === value;
      const chip = levelChip(h_flex().id(`${id}-${v}`), on, c, stop((e, cx) => onPick(v, e, cx)));
      const named = (pic ? chip.pl(PIC_CHIP_LEFT).gap(LABEL_TO_DOT).child(worldMark(null, tk, pic, tk.size.glyph)) : chip).child(label);
      return news ? named.gap(LABEL_TO_DOT).child(unreadDot(tk)) : named;
    }));
}

export function toggle(id, on, onToggle, tk, { disabled = false } = {}) {
  const c = tk.color;
  return h_flex().id(id).w(28).h(16).flex_none().p(2).rounded(8).items_center()
    .bg(on ? c.acc : c.raise).when(!on, (x) => x.border_1().border_color(c.line))
    .when(on, (x) => x.justify_end())
    .when(disabled, (x) => x.opacity(0.5))
    .when(!disabled, (x) => x.cursor_pointer().on_click(stop((e, cx) => onToggle(!on, e, cx))))
    .child(div().size(on ? 12 : 10).rounded(6).bg(on ? c.accFg : c.panel)
      .when(!on, (x) => x.border_1().border_color(c.line)));
}

const selectLabel = (x, tk) => [...(x.hue == null ? [] : [worldMark(x.hue, tk, x.pic)]), div().flex_1().min_w(0).truncate().child(x.label)];

function selectList(id, o, out, tk) {
  const c = tk.color;
  return v_flex().id(`${id}-list`).mt(4).min_w(o.width ?? 128).p(4).rounded(R_SMALL_BOX)
    .border_1().border_color(c.line).bg(c.panel).text_size(12).text_color(c.fg)
    .font_family(tk.font?.ui ?? UI_FONT)
    .on_mouse_down_out(out)
    .children(o.options.map((x) => {
      const on = x.value === o.value;
      return h_flex().id(`${id}-${x.value}`).h(tk.size.dense).flex_none().px(8).gap(8).items_center().rounded(R_SMALL_BOX)
        .cursor_pointer().when(on, (s) => s.bg(c.sel)).when(!on, (s) => s.hover((h) => h.bg(c.raise)))
        .children(selectLabel(x, tk))
        .on_click(stop((e, cx) => o.onPick(x.value, e, cx)));
    }));
}

export function floatingList(id, box, o) {
  const guard = guardOf(id);
  const out = (e, cx) => { guard.outAt = e?.position ?? null; o.onToggle(e, cx); };
  const trigger = box
    .on_mouse_down("left", (e) => { guard.skip = samePoint(e?.position, guard.outAt); guard.outAt = null; })
    .on_click(stop((e, cx) => {
      if (guard.skip) { guard.skip = false; return; }
      o.onToggle(e, cx);
    }));
  return Popup.new(`${id}-pop`, trigger).anchor(o.anchor ?? "top_left").when(o.open, (x) => x.content(o.list(out)));
}

export function select(id, o, tk) {
  const c = tk.color;
  const chosen = o.options.find((x) => x.value === o.value) ?? null;
  const box = h_flex().id(id).h(FILLED_HEIGHT).min_w(o.width ?? 128).pl(8).pr(4).gap(8).items_center().rounded(tk.size.r).bg(c.raise)
    .when(o.open, (x) => x.border_1().border_color(c.acc)).text_size(12).cursor_pointer()
    .children(chosen ? selectLabel(chosen, tk) : [div().flex_1().text_color(c.fg3).child(o.placeholder ?? "")])
    .child(icon(o.open ? "chevron-down" : "chevron-right", c.fg3, tk));
  return floatingList(id, box, { open: o.open, onToggle: o.onToggle, list: (out) => selectList(id, o, out, tk) });
}

const chipBox = (id, x) => (x.tip ? h_flex().id(`${id}-chip-${x.key}`).tooltip(x.tip) : h_flex());

export function chips(id, items, opts, tk) {
  const { onRemove, onAdd, width } = opts ?? {};
  const c = tk.color;
  return h_flex().id(id).flex_wrap().gap(4).items_center()
    .when(width != null, (s) => s.w(width).flex_none().justify_end())
    .children(items.map((x) => chipBox(id, x).h(16).max_w_full().px(4).gap(2).items_center().rounded(R_CHIP).bg(c.raise)
      .text_size(11).font_weight(500).text_color(c.fg2).when(Boolean(x.mono), (s) => s.font_family(tk.font?.mono ?? MONO))
      .child(div().min_w(0).truncate().child(x.label))
      .when(Boolean(onRemove), (s) => s.child(div().id(`${id}-x-${x.key}`).flex().cursor_pointer()
        .child(icon("x", c.fg3, tk).size(12))
        .on_click(stop((e, cx) => onRemove(x.key, e, cx)))))))
    .when(Boolean(onAdd), (s) => s.child(h_flex().id(`${id}-add`).size(FILLED_HEIGHT).flex_none().items_center().justify_center()
      .rounded(R_SMALL_BOX).border_1().border_color(c.line).bg(c.panel).cursor_pointer()
      .child(icon("plus", c.fg2, tk))
      .on_click(stop((e, cx) => onAdd(e, cx)))));
}

const FIELD_TEXT_INSET = 8;
const fieldBox = (id, width, tk) => h_flex().id(id).h(FILLED_HEIGHT).w(width).flex_none().px(FIELD_TEXT_INSET).items_center().rounded(tk.size.r).bg(tk.color.raise);

export function textInput(id, state, opts, tk) {
  const { focused = false, mono = false, width = 176 } = opts ?? {};
  const c = tk.color;
  return focusRing(fieldBox(id, width, tk), focused, c)
    .child(Input.new(state).flex_1().min_w(0).text_size(mono ? 11 : 12).text_color(mono ? c.fg2 : c.fg)
      .when(mono, (x) => x.font_family(tk.font?.mono ?? MONO)));
}

const FIELD_TOGGLE = 20;
const SMALL_ICON = 12;
const MENU_VALUE_MAX = 160;

function fieldToggle(id, x, tk) {
  const c = tk.color;
  return h_flex().id(`${id}-${x.key}`).h(FIELD_TOGGLE).min_w(FIELD_TOGGLE).flex_none().px(4).items_center().justify_center()
    .rounded(R_SMALL_BOX).font_family(tk.font?.mono ?? MONO).text_size(12).cursor_pointer()
    .when(Boolean(x.tip), (s) => s.tooltip(x.tip))
    .when(x.on, (s) => s.bg(tk.tint.halo(c.acc)).text_color(c.acc))
    .when(!x.on, (s) => s.text_color(c.fg3).hover((h) => h.text_color(c.fg)))
    .on_click(stop((e, cx) => x.onToggle?.(!x.on, e, cx)))
    .child(x.label);
}

export function searchField(id, state, opts, tk) {
  const { focused = false, width = 176, hint = null, onClear, toggles = [] } = opts ?? {};
  const c = tk.color, filled = state.value() !== "";
  const cross = () => div().id(`${id}-clear`).flex().flex_none().cursor_pointer().child(icon("x", c.fg3, tk)).on_click(stop((e, cx) => onClear?.(e, cx)));
  return fieldBox(id, width, tk).gap(6).when(focused || filled, (x) => x.border_1().border_color(c.acc))
    .child(icon("search", c.fg3, tk))
    .child(Input.new(state).flex_1().min_w(0).text_size(12).text_color(c.fg))
    .when(filled, (x) => x.child(cross())).when(!filled && Boolean(hint), (x) => x.child(kbd(hint, tk)))
    .children(toggles.map((x) => fieldToggle(id, x, tk)));
}

const CHECK_BOX = 14, CHECK_BAR = 8, R_CHECK = 3;

export function checkbox(id, value, onToggle, tk) {
  const c = tk.color, on = value === true, some = value === "some";
  return h_flex().id(id).size(CHECK_BOX).flex_none().items_center().justify_center().rounded(R_CHECK).cursor_pointer()
    .when(on || some, (x) => x.bg(c.acc)).when(!on && !some, (x) => x.bg(c.panel).border_1().border_color(c.fg3))
    .on_click(stop((e, cx) => onToggle?.(!on, e, cx)))
    .when(on, (x) => x.child(icon("check", c.accFg, tk).size(SMALL_ICON)))
    .when(some, (x) => x.child(div().w(CHECK_BAR).h(2).rounded(1).bg(c.accFg)));
}

export function menuButton(id, label, opts, tk) {
  const { value = null, open = false, onClick } = opts ?? {};
  const c = tk.color;
  const set = value != null;
  return h_flex().id(id).h(FILLED_HEIGHT).flex_none().px(6).gap(2).items_center().rounded(tk.size.r)
    .text_size(12).font_weight(set ? 600 : 500).whitespace_nowrap().cursor_pointer()
    .text_color(set ? c.fg : c.fg2).when(open, (x) => x.bg(c.raise))
    .when(!open, (x) => x.hover((s) => s.bg(c.raise).text_color(c.fg)))
    .when(Boolean(onClick), (x) => x.on_click(stop((e, cx) => onClick(e, cx))))
    .child(label + (set ? ":" : ""))
    .when(set, (x) => x.child(div().max_w(MENU_VALUE_MAX).truncate().child(String(value))))
    .child(icon("chevron-down", c.fg3, tk).size(SMALL_ICON));
}

export function staticField(id, text, opts, tk) {
  const { mono = false, width = 176 } = opts ?? {};
  const c = tk.color;
  return fieldBox(id, width, tk).child(div().flex_1().min_w(0).truncate().text_size(mono ? 11 : 12).text_color(mono ? c.fg2 : c.fg)
    .when(mono, (x) => x.font_family(tk.font?.mono ?? MONO)).child(text));
}

export function swatches(id, hues, value, onPick, tk) {
  const c = tk.color;
  return h_flex().id(id).gap(8).items_center()
    .children(hues.map((hue) => {
      const on = hue === value;
      return div().id(`${id}-${hue}`).size(20).flex_none().p(1).rounded(R_SMALL_BOX + 1).border_1()
        .border_color(on ? c.fg : c.panel).when(!on, (x) => x.cursor_pointer())
        .child(div().size_full().rounded(R_SMALL_BOX).bg(tk.channel(hue)))
        .when(!on, (x) => x.on_click(stop((e, cx) => onPick(hue, e, cx))));
    }));
}

const ROW_KEYS = new WeakMap();

export const rowKeyOf = (element) => ROW_KEYS.get(element) ?? null;

export function keyed(row, key) {
  ROW_KEYS.set(row, key);
  return row;
}

export function settingRow(label, sub, control, tk, key = null) {
  const c = tk.color;
  const row = h_flex().min_h(sub ? 48 : 36).py(6).gap(12).items_center().border_b_1().border_color(c.lineSoft)
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_size(13).text_color(c.fg).child(label))
      .when(Boolean(sub), (x) => x.child(div().text_size(12).line_height("16px").text_color(c.fg2).whitespace_normal().child(sub))))
    .child(control);
  ROW_KEYS.set(row, key ?? label);
  return row;
}

export function sectionHeading(text, tk, { first = false } = {}) {
  return div().mt(first ? 0 : 16).mb(4).text_size(14).line_height("20px").font_weight(600).text_color(tk.color.fg).child(text);
}

export function sectionNote(text, tk) {
  return div().mb(8).text_size(12).line_height("16px").text_color(tk.color.fg2).whitespace_normal().child(text);
}

export function button(id, text, opts, tk) {
  const { primary = false, ghost = false, enabled = true, onClick } = opts ?? {};
  const c = tk.color;
  const fill = c.btn ?? c.acc;
  const textFg = ghost ? c.fg2 : c.fg;
  return buttonLook(h_flex().id(id).h(FILLED_HEIGHT).flex_none().px(BUTTON_PX).gap(4).items_center().rounded(tk.size.r),
    ghost, fill, c, { primary, textFg, enabled, onClick })
    .child(text);
}

export function iconButton(id, name, opts, tk) {
  const { tip, onClick, enabled = true } = opts ?? {};
  const c = tk.color;
  return div().id(id).size(FILLED_HEIGHT).flex_none().flex().items_center().justify_center().rounded(tk.size.r)
    .when(Boolean(tip), (x) => x.tooltip(tip))
    .when(!enabled, (x) => x.opacity(0.5))
    .when(enabled && Boolean(onClick), (x) => x.cursor_pointer().hover((s) => s.bg(c.raise)).on_click(stop((e, cx) => onClick(e, cx))))
    .child(icon(name, c.fg2, tk));
}
