import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";

export function gitMenu(m, tk, h) {
  return v_flex().id("pb-git-menu")
    .w(232).p(4).rounded(tk.size.r).bg(tk.color.panel).border_1().border_color(tk.color.line)
    .children((m.menuItems ?? []).map((item, i) => h_flex().id(`pb-git-menu-${i}`)
      .h(tk.size.dense).px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
      .when(item.on, (x) => x.bg(tk.color.sel)).hover((x) => x.bg(tk.color.raise)).on_click((_e, cx) => h.menuPick(m.menu, item.value, cx))
      .child(div().w(tk.size.icon).child(item.on ? icon("check", tk.color.acc, tk) : ""))
      .child(div().truncate().text_size(12).text_color(tk.color.fg).child(item.label))));
}
