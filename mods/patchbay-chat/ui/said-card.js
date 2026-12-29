import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { CARD_PX, CARD_PY, CARD_COPY, CARD_COPY_IN, CARD_COPY_W, icon, rBox } from "./look.js";
import { clipped } from "./rich.js";

function copyMark({ chat, x, tk }) {
  const c = tk.color, done = chat.copied === x.id;
  const mark = h_flex().absolute().top(CARD_COPY_IN).right(CARD_COPY_IN).h(CARD_COPY).items_center().justify_center().rounded(tk.size.r);
  if (!done) {
    return mark.w(CARD_COPY).cursor_pointer().text_color(c.fg2).hover((s) => s.bg(c.raise).text_color(c.fg))
      .child(svg(icon("copy")).size(tk.size.icon).flex_none());
  }
  return mark.px(CARD_COPY_IN).gap(4).bg(c.raise).text_size(12).text_color(c.fg)
    .child(svg(icon("check")).size(tk.size.icon).flex_none()).child(tk.text.copied);
}

export function quoteRow(d) {
  const { x, tk, col, g, words } = d, c = tk.color;
  const said = div().w_full().text_color(c.fg).child(words());
  return col(div().relative().w_full().pl(CARD_PX).pr(CARD_COPY_W).py(CARD_PY).rounded(rBox(tk)).border_1().border_color(c.line).bg(c.panel)
    .child(x.clip ? clipped(c.panel, x.clip, said) : said).child(copyMark(d)), g, 6);
}
