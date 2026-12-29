import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { button } from "./controls.js";

const TEXT_WIDTH = 420;

const line = (text, size, color) => div().w_full().text_center().whitespace_normal().text_size(size).line_height(`${size + 7}px`)
  .text_color(color).child(text);

export function startView(tk, t, onNew) {
  const c = tk.color;
  return v_flex().id("pb-start").size_full().items_center().justify_center().bg(c.panel).font_family("Inter")
    .child(v_flex().w(TEXT_WIDTH).items_center().gap(10)
      .child(line(t("start.title"), 18, c.fg).font_weight(600))
      .child(line(t("start.body"), 13, c.fg2))
      .child(div().mt(6).child(button("pb-start-new", t("new.title"), { primary: true, onClick: onNew }, tk)))
      .child(line(t("start.hint"), 12, c.fg3)));
}
