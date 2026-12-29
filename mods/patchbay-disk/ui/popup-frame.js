import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";

export const POPUP_FRAME = Object.freeze({ head: 36, mx: 6, px: 8, gap: 8, edge: 6, line: 1, mb: 6 });

export const popupCell = (tk, child = null) => div().size(tk.size.icon).flex_none().flex().items_center().justify_center()
  .when(child != null, (x) => x.child(child));

export const popupBlockHeight = (count, size) => count * size.row2 + (count - 1) * POPUP_FRAME.line + POPUP_FRAME.mb;

export function popupHead(mark, title, right, tk) {
  return h_flex().h(POPUP_FRAME.head).flex_none().px(POPUP_FRAME.mx + POPUP_FRAME.px).gap(POPUP_FRAME.gap).items_center()
    .child(popupCell(tk, mark))
    .child(div().flex_1().min_w(0).truncate().font_weight(500).child(title))
    .when(right != null, (x) => x.child(right));
}

export function popupFrame(id, height, tk) {
  return v_flex().id(id).w_full().h(height).flex_none().bg(tk.color.side).text_color(tk.color.fg).font_family(tk.font?.ui ?? "Inter").text_size(13);
}

export const popupEnd = () => div().h(POPUP_FRAME.edge).flex_none();
