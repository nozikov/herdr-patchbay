import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { signal } from "./signal.js";

const MONO = "JetBrains Mono";
export const PEEK_MARGIN = 10;
export const PEEK_MAX_H = 260;
const PAD = 12;
const ITEM_GAP = 8;
const TEXT_FROM = 24;
const LINE = 17;
const SELF_LINES = 3;

function stateColor(c, state) {
  return { waiting: c.wait, working: c.run, done: c.done }[state] ?? c.fg3;
}

const textLine = (el, c) => el.pl(TEXT_FROM).text_size(12).line_height(`${LINE}px`).text_color(c.fg2);

function item(x, tk) {
  const c = tk.color;
  const self = x.kind === "self";
  return v_flex().gap(2).flex_none()
    .child(h_flex().gap(8).items_center()
      .child(signal(x.state, tk, x.glyph, x.id))
      .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(500).child(x.name))
      .child(div().flex_none().text_size(11).font_weight(600).text_color(stateColor(c, x.state)).child(x.word)))
    .when(Boolean(x.task), (el) => el.child(textLine(div().truncate().font_weight(500), c).child(x.task)))
    .when(Boolean(x.text) && self, (el) => el.child(textLine(div().max_h(LINE * SELF_LINES).overflow_hidden(), c).child(x.text)))
    .when(Boolean(x.text) && !self, (el) => el.child(textLine(div().truncate(), c).child(x.text)))
    .when(Boolean(x.cwd), (el) => el.child(div().pl(TEXT_FROM).truncate().font_family(MONO).text_size(11).text_color(c.fg3).child(x.cwd)));
}

export function peekView(m, tk, onHover) {
  const c = tk.color;
  const card = v_flex().id("pb-peek").max_h(PEEK_MAX_H).overflow_hidden().p(PAD).gap(ITEM_GAP).rounded(tk.size.rBox).bg(c.panel)
    .border_1().border_color(c.lineSoft ?? c.line).shadow_lg().font_family("Inter").text_color(c.fg).on_hover((on) => onHover(on))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(v_flex().flex_none()
      .child(div().text_size(13).font_weight(600).truncate().child(m.title))
      .when(Boolean(m.project), (el) => el.child(div().text_size(12).text_color(c.fg3).truncate().child(m.project))))
    .children(m.items.map((x) => item(x, tk)))
    .when(Boolean(m.more), (el) => el.child(div().pl(TEXT_FROM).flex_none().text_size(12).text_color(c.fg3).child(m.more)));
  return div().p(PEEK_MARGIN).child(card);
}
