import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

export function sidebarRoot(tk) {
  return v_flex().id("pb-root").size_full().bg(tk.color.side).text_color(tk.color.fg)
    .font_family("Inter").text_size(13);
}

export function loadingRoot(root, tk, text) {
  return root.p(12).child(div().text_color(tk.color.fg3).child(text));
}

export function railList(children) {
  return v_flex().id("pb-rail").flex_1().min_h(0).overflow_y_scrollbar()
    .children(children);
}
