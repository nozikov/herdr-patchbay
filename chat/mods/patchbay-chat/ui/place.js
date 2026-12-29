import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

export function newRow({ tk, col, g }) {
  const c = tk.color;
  const hair = () => div().flex_1().h(1).bg(c.lineSoft);
  return col(h_flex().w_full().items_center().gap(8).child(hair())
    .child(div().flex_none().text_size(12).font_weight(500).text_color(c.acc).child(tk.text.new)).child(hair()), g, 0);
}
