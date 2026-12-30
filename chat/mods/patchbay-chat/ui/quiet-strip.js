import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { rBox } from "./look.js";
import { cutLine, glyph, inMiddle, mono, onPress, spring, words } from "./blocks.js";

export const markCell = (tk, mark) => inMiddle(div().size(tk.size.icon)).child(mark);

export function stripRow(tk, id, { mark, title, ink, time, under }) {
  const top = h_flex().w_full().gap(8).items_center().children([cutLine(title, 12.5, ink).font_weight(500), time].filter(Boolean));
  return h_flex().id(id).w_full().h(tk.size.row2).px(8).gap(8).items_center()
    .children([markCell(tk, mark), v_flex().flex_1().min_w(0).children([top, div().w_full().truncate().text_size(12).text_color(tk.color.fg3).child(under)])]);
}

export function stripHead(tk, id, { mark, title, count, busy, note, open, press }) {
  const { color: c } = tk;
  const free = note ? [div().min_w(0).truncate().text_size(11).text_color(c.fg3).child(note)] : [];
  return h_flex().id(id).w_full().h(tk.size.row).px(8).gap(8).items_center().rounded(rBox(tk)).cursor_pointer()
    .hover((look) => look.opacity(0.88)).on_click(onPress(press))
    .children([markCell(tk, mark), words(title, 12.5, c.fg).font_weight(600), mono(count, 11, busy ? c.run : c.fg3).font_weight(600),
      spring(), ...free, glyph(tk, open ? "chevron-down" : "chevron-right", c.fg3)]);
}

export const quietStrip = (tk, id, head) => v_flex().id(id).flex_none().w_full().mb(8).rounded(rBox(tk)).bg(tk.color.raise).child(head);
