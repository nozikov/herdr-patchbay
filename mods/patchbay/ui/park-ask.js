import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { field, input, windowButton } from "./new-session.js";

export const PARK_ASK_WIDTH = 520;

export function parkAskView(m, tk, lang, h) {
  const c = tk.color;
  const v = { m, tk, lang, h, c };
  const who = h_flex().gap(8).items_center()
    .child(signal(m.state, tk, glyphOf(m.program), m.id))
    .child(div().flex_1().min_w(0).truncate().font_weight(500).text_color(c.fg2).child(m.name));
  return v_flex().id("pb-park").w_full().bg(c.panel).text_color(c.fg).font_family("Inter").text_size(13)
    .on_key_down((e, cx) => h.keys(e, cx))
    .child(h_flex().h(48).flex_none().px(16).items_center().text_size(14).font_weight(600)
      .child(div().flex_1().child(t(lang, "park.title")))
      .child(div().id("pb-park-x").flex().cursor_pointer().child(icon("x", c.fg3, tk)).on_click((_e, cx) => h.close(cx))))
    .child(v_flex().px(16).pb(16).gap(12).child(who).child(field(v, t(lang, "park.reason"), input(v, "reason"), true)))
    .child(h_flex().flex_none().px(16).py(12).gap(8).items_center().border_t_1().border_color(c.line)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(t(lang, "park.hint")))
      .child(windowButton(v, "pb-park-cancel", t(lang, "new.cancel"), { onClick: (_e, cx) => h.close(cx) }))
      .child(windowButton(v, "pb-park-set", t(lang, "park.set"), { primary: true, onClick: (_e, cx) => h.set(cx) })));
}
