import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { countText, sizeText } from "../lib/words.js";
import { STATUS_BUTTON } from "./status-button.js";

const PY = 10, TITLE = 20, LINE = 17;
export const ASK_LINES = Object.freeze({ one: 2, all: 3 });
export const askHeight = (lines) => 3 * PY + TITLE + LINE * lines + STATUS_BUTTON.plate;

const BUTTON_PX = 9;
const redText = (v) => (v.tk.dark ? v.c.canvas : v.c.accFg);

export function smallButton(v, id, text, { danger = false, onClick }) {
  return h_flex().id(id).h(STATUS_BUTTON.plate).flex_none().px(BUTTON_PX).items_center().rounded(v.tk.size.tileR).cursor_pointer()
    .text_size(STATUS_BUTTON.text).font_weight(500).bg(danger ? v.c.wait : v.c.raise).text_color(danger ? redText(v) : v.c.fg)
    .hover((s) => (danger ? s.opacity(0.9) : s.bg(v.c.line)))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(text);
}

function askBlock(v, { title, body, ids, left, lines }) {
  return v_flex().id("pb-disk-ask").h(askHeight(lines)).flex_none().pl(left).pr(PY).py(PY)
    .child(div().h(TITLE).flex_none().font_weight(600).truncate().child(title))
    .child(div().h(LINE * lines).flex_none().overflow_hidden().whitespace_normal().text_size(12).line_height(`${LINE}px`).text_color(v.c.fg2).child(body))
    .child(h_flex().mt(PY).gap(8).justify_end()
      .child(smallButton(v, "pb-disk-cancel", t(v.lang, "cancel"), { onClick: (cx) => v.h.ask(null, cx) }))
      .child(smallButton(v, "pb-disk-confirm", t(v.lang, "remove"), { danger: true, onClick: (cx) => v.h.remove(ids, cx) })));
}

export const askOne = (v, row, left) => askBlock(v, { left, lines: ASK_LINES.one, ids: [row.id], title: t(v.lang, "ask.title"),
  body: t(v.lang, "ask.body", { base: row.verdict.base, size: row.kb == null ? t(v.lang, "size.none") : sizeText(row.kb, v.lang) }) });

export const askAll = (v, ready, left) => askBlock(v, { left, lines: ASK_LINES.all, ids: ready.ids, title: countText("all.title", ready.n, v.lang), body: t(v.lang, "all.body") });
