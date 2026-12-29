import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { COLUMN, MONO, icon } from "./look.js";

const SMALL_BUTTON = 20;

export const onPress = (act) => (e, cx) => {
  cx.stop_propagation();
  act(cx, e);
  cx.notify();
};

export function glyph(tk, name, color = null, size = tk.size.icon) {
  const drawn = svg(icon(name)).size(size).flex_none();
  return color ? drawn.text_color(color) : drawn;
}

export const words = (text, size, color) => div().flex_none().text_size(size).text_color(color).child(text);
export const cutLine = (text, size, color) => div().flex_1().min_w(0).truncate().text_size(size).text_color(color).child(text);
export const mono = (text, size, color) => words(text, size, color).font_family(MONO);
export const spring = () => div().flex_1().min_w(0);

export const inMiddle = (box) => box.flex_none().flex().items_center().justify_center();

export function iconButton(tk, id, { name, tip, press, over = tk.color.raise }) {
  const button = inMiddle(div().id(id).size(SMALL_BUTTON)).rounded(tk.size.r).text_color(tk.color.fg3).tooltip(tip);
  const live = press ? button.cursor_pointer().hover((look) => look.bg(over).text_color(tk.color.fg)).on_click(onPress(press)) : button.opacity(0.5);
  return live.child(glyph(tk, name));
}

export function inColumn(chat, children) {
  const gutter = chat.gutter();
  return h_flex().flex_none().w_full().justify_center()
    .child(v_flex().w_full().max_w(COLUMN + 2 * gutter).px(gutter).children(children.filter(Boolean)));
}
