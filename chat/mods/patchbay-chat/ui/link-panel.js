import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { designPx } from "../zoom.js";
import { icon, ACT, CHAR_W } from "./look.js";

const PANEL_GAP = 4, PANEL_PL = 8, PANEL_PR = 3, PANEL_PY = 3, PARTS_GAP = 10, CELL_GAP = 2, BORDERS = 2;
const LINE_H = 16, SHOWN_CHARS = 600, SLACK = 4;

const words = (tip) => (tip.shown.length > SHOWN_CHARS ? `${tip.shown.slice(0, SHOWN_CHARS)}…` : tip.shown);
const cellsW = (n) => n * ACT + (n - 1) * CELL_GAP;

function placeOf(chat, tip) {
  const { left, right } = chat.edges(), room = right - left;
  const aside = PANEL_PL + PARTS_GAP + cellsW(1 + chat.linkBrowsers().length) + PANEL_PR + BORDERS;
  const lines = Math.max(1, Math.ceil((words(tip).length * CHAR_W) / (room - aside)));
  const w = tip.size?.w ?? (lines > 1 ? room : words(tip).length * CHAR_W + aside);
  const h = tip.size?.h ?? Math.max(ACT, lines * LINE_H) + 2 * PANEL_PY + BORDERS;
  const below = tip.bottom + h <= (chat.listH || Number.POSITIVE_INFINITY);
  return { room, w, h, left: Math.max(left, Math.min(left + tip.from, right - w)), top: below ? tip.bottom : Math.max(0, tip.top + PANEL_GAP - h) };
}

export function onLinkPanel(chat, { x, y }) {
  const at = placeOf(chat, chat.linkTip);
  return x >= at.left - SLACK && x <= at.left + at.w + SLACK && y >= at.top - SLACK && y <= at.top + at.h + SLACK;
}

const cell = (tk, id, tip, onPress) => h_flex().id(id).size(ACT).flex_none().items_center().justify_center().rounded(tk.size.r).cursor_pointer()
  .text_color(tk.color.fg3).hover((s) => s.bg(tk.color.sel).text_color(tk.color.fg)).tooltip(tip)
  .on_click((_e, cx) => { cx.stop_propagation(); onPress(cx); });

const sign = (tk, name) => svg(icon(name)).size(tk.size.icon).flex_none();

function cells(chat, tk, url) {
  const T = tk.text, done = chat.copied === `link:${url}`;
  return h_flex().flex_none().gap(CELL_GAP)
    .child(cell(tk, "pb-link-copy", done ? T.copied : T.copy, (cx) => chat.copyLink(url, cx)).child(sign(tk, done ? "check" : "copy")))
    .children(chat.linkBrowsers().map((b) => cell(tk, `pb-link-in-${b.key}`, say(T, "link.openIn", { name: b.name }), (cx) => chat.openLinkIn(url, b.key, cx))
      .child(b.icon ? image(b.icon).size(tk.size.icon).flex_none() : sign(tk, "globe"))));
}

function measured(chat, tip, size, cx) {
  const w = designPx(size.width), h = designPx(size.height);
  if (tip.size?.w === w && tip.size.h === h) return;
  tip.size = { w, h };
  cx.notify();
}

export function linkPanel(chat, tk, rows) {
  const tip = chat.linkTip;
  if (!tip?.open || !rows.some((r) => r.id === tip.row) || Math.abs((chat.scroll.offset?.().y ?? 0) - tip.offset) > 1) return null;
  const c = tk.color, at = placeOf(chat, tip);
  return h_flex().id("pb-link-panel").absolute().left(at.left).top(at.top).max_w(at.room).pl(PANEL_PL).pr(PANEL_PR).py(PANEL_PY).gap(PARTS_GAP).items_center()
    .rounded(tk.size.r).bg(c.panel).border_1().border_color(c.line)
    .on_size_change((size, cx) => measured(chat, tip, size, cx))
    .on_hover((over, cx) => chat.overLinkPanel(over, cx))
    .on_click((_e, cx) => cx.stop_propagation())
    .child(div().min_w(0).text_size(12).line_height(`${LINE_H}px`).text_color(c.fg2).child(words(tip)))
    .child(cells(chat, tk, tip.url));
}
