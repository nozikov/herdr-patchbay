import { v_flex, h_flex, TextView } from "gpui-base";
import { div, svg } from "gpui-kit";
import { MONO, NO_LINE, icon } from "./look.js";

function tabLook(el, on, c) {
  return el.text_size(13).font_weight(on ? 600 : 500).text_color(on ? c.fg : c.fg3)
    .border_b_2().border_color(on ? c.acc : NO_LINE);
}

export function switcher(files, tk) {
  const c = tk.color, T = tk.text;
  const opt = (v, label) => {
    const on = files.view === v;
    return tabLook(h_flex().id(`files-view-${v}`).h(26).flex_none().items_center().whitespace_nowrap().cursor_pointer(), on, c)
      .on_click((_e, cx) => files.setView(v, cx))
      .child(label);
  };
  return h_flex().id("files-view").flex_none().gap(14).items_center()
    .child(opt("source", T.source)).child(opt("preview", T.preview));
}

export function codeBlock(files, p, n, tk) {
  const c = tk.color, T = tk.text, r = tk.size.r, id = `${files.gen}-${n}`, done = files.copied === id;
  return v_flex().w_full().flex_none()
    .child(h_flex().h(28).pl(12).pr(4).items_center().rounded_t(r).bg(c.canvas).border_1().border_b(0).border_color(c.line)
      .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12).text_color(c.fg3).child(p.lang || T.code))
      .child(h_flex().id(`files-copy-${id}`).h(22).px(6).gap(5).items_center().rounded(r).cursor_pointer().text_size(12).text_color(done ? c.fg : c.fg3)
        .hover(s => s.bg(c.raise).text_color(c.fg))
        .on_click((_e, cx) => files.copy(p.code, id, cx))
        .child(svg(icon(done ? "check" : "copy")).size(tk.size.icon).flex_none()).child(done ? T.copied : T.copy)))
    .child(div().w_full().px(12).py(8).rounded_b(r).bg(c.canvas).border_1().border_color(c.line).overflow_hidden()
      .font_family(MONO).text_size(12.5).text_color(c.fg)
      .child(v_flex().w_full().flex_none().children(p.code.split("\n").map(l => div().min_h(19).child(l || " ")))));
}

export function markdownBody(tab, tk) {
  return v_flex().id("code-markdown").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(12)
    .children((tab.parts ?? []).map((part, n) => part.type === "code" ? codeBlock(tab, part, n, tk)
      : TextView.markdown(`code-md-${tab.gen}-${n}`, part.text).selectable(true).on_link_click((url, cx) => tab.link(url, cx))));
}
