import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { clock } from "../chat/press.js";
import { designPx } from "../zoom.js";
import { findBar } from "./find-bar.js";
import { icon, rBox } from "./look.js";

export const DOTS_W = 16, DOTS_MAX = 40;
export const DOT_STEP = 12;
const DOT = 5, DOT_NOW = 7, CARD_W = 300, CARD_GAP = 6, ROUND = 28;
const EDGE = 10, DOTS_MIN_LEFT = 1;
const QUESTION_LINES = 2, ANSWER_LINES = 3, QUESTION_LINE_H = 18, ANSWER_LINE_H = 16;
const lines = (n, h) => div().line_height(`${h}px`).max_h(n * h).overflow_hidden().whitespace_normal();

function dot(tk, mark, { now, hovered }, on) {
  const c = tk.color, strong = now || hovered;
  return div().id(`pb-chat-dot-${mark.id}`).w(DOTS_W).h(DOT_STEP).flex_none().flex().items_center().justify_center().cursor_pointer()
    .on_hover((over, cx) => { if (over) on.hover(mark.id, cx); })
    .on_click((_e, cx) => { cx.stop_propagation(); on.go(mark.id, cx); })
    .child(div().size(strong ? DOT_NOW : DOT).rounded(DOT_NOW).bg(strong ? c.fg : c.fg3).when(!strong, (el) => el.opacity(0.6)));
}

export function markCard(tk, mark, total) {
  const c = tk.color;
  return v_flex().w(CARD_W).flex_none().p(12).gap(6).rounded(rBox(tk)).bg(c.panel).border_1().border_color(c.line)
    .child(lines(QUESTION_LINES, QUESTION_LINE_H).text_size(13).font_weight(600).text_color(c.fg).child(mark.ask))
    .when(Boolean(mark.answer), (el) => el.child(lines(ANSWER_LINES, ANSWER_LINE_H).text_size(12).text_color(c.fg2).child(mark.answer)))
    .child(h_flex().justify_between().text_size(11.5).text_color(c.fg3)
      .child(say(tk.text, "nav.of", { n: mark.n, total })).child(clock(mark.at, tk.text.months)));
}

export function dots(tk, { marks, total, now, hovered }, on) {
  const at = marks.findIndex((m) => m.id === hovered);
  return div().id("pb-chat-dots").relative().w(DOTS_W).flex_none()
    .on_hover((over, cx) => { if (!over) on.hover(null, cx); })
    .on_scroll_wheel((e, cx) => { cx.stop_propagation(); on.wheel(designPx(e.delta?.y ?? 0), cx); })
    .child(v_flex().children(marks.map((m) => dot(tk, m, { now: m.id === now, hovered: m.id === hovered }, on))))
    .when(at >= 0, (el) => el.child(div().absolute().left(DOTS_W + CARD_GAP).top(at * DOT_STEP - ROUND).child(markCard(tk, marks[at], total))));
}

export function roundArrow(tk, id, name, tip, onClick) {
  const c = tk.color;
  return div().id(id).size(ROUND).flex_none().flex().items_center().justify_center().rounded(ROUND / 2).cursor_pointer()
    .bg(c.panel).border_1().border_color(c.line).text_color(c.fg2).hover((s) => s.bg(c.raise).text_color(c.fg)).tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(svg(icon(name)).size(tk.size.icon));
}

const centred = (el) => h_flex().absolute().left(0).right(0).justify_center().child(el);

function dotsLayer(chat, tk, rows) {
  const shown = chat.dotsShown(rows);
  if (!shown.marks.length) return div();
  return h_flex().absolute().top(0).bottom(0).left(Math.max(DOTS_MIN_LEFT, (chat.gutter() - DOTS_W) / 2)).items_center()
    .child(dots(tk, shown, { hover: (id, cx) => chat.overDot(id, cx), go: (id, cx) => chat.toMark(id, cx),
      wheel: (y, cx) => { if (chat.wheelDots(y)) cx.notify(); } }));
}

function findLayer(chat, tk) {
  const f = chat.find, total = chat.findHits().length;
  return div().absolute().top(EDGE).right(EDGE + ROUND / 2).key_context("pb_chat_find")
    .on_action("pb_chat_find_close", (_e, cx) => { cx.stop_propagation(); chat.closeFind(cx); })
    .on_action("pb_chat_find_prev", (_e, cx) => { cx.stop_propagation(); chat.findStep(-1, cx); })
    .on_action("pb_chat_find_next", (_e, cx) => { cx.stop_propagation(); chat.findStep(1, cx); })
    .child(findBar(tk, { input: f.input, query: f.query, at: chat.findAt(), total, busy: Boolean(chat.readingTexts), room: chat.width - 2 * (EDGE + ROUND / 2) },
      { prev: (cx) => chat.findStep(-1, cx), next: (cx) => chat.findStep(1, cx), close: (cx) => chat.closeFind(cx) }));
}

export function navLayers(chat, tk, rows) {
  const T = tk.text, finding = Boolean(chat.find?.open);
  const up = !chat.side && !finding && Boolean(chat.upMark(rows));
  return [
    !chat.side && dotsLayer(chat, tk, rows),
    up && centred(roundArrow(tk, "pb-chat-up", "arrow-up", T["nav.up"], (cx) => chat.goUp(cx))).top(EDGE),
    !chat.pinned && centred(roundArrow(tk, "pb-chat-end", "arrow-down", T["nav.end"], (cx) => chat.goEnd(cx))).bottom(EDGE),
    finding && findLayer(chat, tk),
  ].filter(Boolean);
}
