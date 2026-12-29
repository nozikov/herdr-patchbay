import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

export const actOf = (tk) => (id, label, fn) => h_flex().id(id).h(20).px(4).flex_none().items_center().rounded(tk.size.r).cursor_pointer()
  .text_size(12).text_color(tk.color.fg2).hover((s) => s.bg(tk.color.line).text_color(tk.color.fg))
  .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); }).child(label);

export function quietLine(id, words, acts, tk) {
  return h_flex().id(id).w_full().h(tk.size.row).pl(8).pr(4).gap(8).items_center().rounded(tk.size.r).bg(tk.color.raise)
    .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(tk.color.fg3).child(words))
    .children(acts);
}
