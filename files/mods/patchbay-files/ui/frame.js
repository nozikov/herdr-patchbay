import { v_flex, h_flex } from "gpui-base";
import { div } from "gpui-kit";
import { layout, run } from "herdr";
import { layoutNode, escRuns, workViewActive } from "../lib.js";
import { MONO } from "./look.js";

function headerEl(tk, where) {
  const c = tk.color, T = tk.text;
  return h_flex().h(tk.size.head).flex_none().px(12).gap(8).items_center().border_b(1).border_color(c.line)
    .child(div().flex_none().font_semibold().child(T.title))
    .child(div().flex_1().min_w(0).truncate().text_right().font_family(MONO).text_size(12).text_color(c.fg3).child(where));
}

function escKey(files) {
  return (e, cx) => {
    if (e.keystroke !== "escape") return;
    cx.stop_propagation();
    for (const a of escRuns(workViewActive(layoutNode(layout(), "work-view")))) run(...a);
    files.publishDebug();
  };
}

export function frame(files, tk, where, content) {
  const c = tk.color;
  return v_flex().id("files").size_full().min_h(0).overflow_hidden().bg(c.panel).text_color(c.fg).text_size(13)
    .track_focus(files.h)
    .on_key_down(escKey(files))
    .child(headerEl(tk, where))
    .child(content);
}
