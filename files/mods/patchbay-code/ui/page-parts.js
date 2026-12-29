import { div, image } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";

const LIST = "pb-page-parts";
const PAGE_PAD = 12;
const PAGE_WIDEST = 1280;
const NOTE_LINE = 28;

export function pageButton(id, words, tk, press) {
  const c = tk.color;
  return h_flex().id(id).h(26).px(8).flex_none().items_center().whitespace_nowrap().rounded(tk.size.r).cursor_pointer()
    .text_size(12).text_color(c.fg2).hover((s) => s.bg(c.raise).text_color(c.fg))
    .on_click((_e, cx) => { cx.stop_propagation(); press(cx); }).child(words);
}

const quietLine = (words, tk) => h_flex().id("pb-page-note").flex_1().min_h(0).p(PAGE_PAD).items_center().justify_center().text_size(13).text_color(tk.color.fg3).child(words);

const NOTE_WORDS = Object.freeze({ net: "page.net", still: "page.still", cut: "page.cut" });
const STATE_WORDS = Object.freeze({ drawing: "page.drawing", gone: "page.gone", empty: "page.empty", big: "page.big", blank: "page.blank" });

function noteLine(page, tk) {
  const said = page.notes.map((k) => tk.text[NOTE_WORDS[k]]).join(" ");
  return h_flex().id("pb-page-notes").h(NOTE_LINE).flex_none().px(PAGE_PAD).items_center().text_size(12).text_color(tk.color.fg3)
    .child(div().flex_1().min_w(0).truncate().child(said));
}

const stripRow = ({ path, top, partH, h }, w) => h_flex().w_full().h(h).justify_center()
  .child(div().relative().w(w).h(h).flex_none().overflow_hidden().child(image(path).absolute().top(-top).left(0).w(w).h(partH)));

export function pageParts(page, tk, room) {
  if (!page.view) return quietLine(tk.text[STATE_WORDS[page.state] ?? "page.failed"], tk);
  const w = Math.max(1, Math.round(Math.min(PAGE_WIDEST, room - 2 * PAGE_PAD))), strips = page.laid(w);
  return v_flex().id("pb-page").flex_1().min_h(0)
    .when(page.notes.length > 0, (x) => x.child(noteLine(page, tk)))
    .child(div().relative().flex_1().min_h(0).bg(tk.color.canvas)
      .child(v_virtual_list(LIST, strips.length, strips.map((s) => s.h), (i) => String(i), (range) => strips.slice(range.start, range.end).map((s) => stripRow(s, w)))
        .size_full().track_scroll(page.scroll))
      .child(Scrollbar.vertical(LIST).absolute().inset_0()));
}
