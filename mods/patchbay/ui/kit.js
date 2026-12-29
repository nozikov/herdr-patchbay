import { div, image } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { icon } from "./icons.js";

const MONO = "JetBrains Mono";
const NO_LINE = "#00000000";

function tabLook(el, on, c) {
  return el.text_size(13).font_weight(on ? 600 : 500).text_color(on ? c.fg : c.fg3)
    .border_b_2().border_color(on ? c.acc : NO_LINE);
}

function closeMark(tabId, x, tk) {
  const cell = div().size(tk.size.icon).flex().flex_none();
  if (!x.over) return cell;
  return cell.child(div().id(`${tabId}-close`).flex().cursor_pointer().when(Boolean(x.closeTip), (s) => s.tooltip(x.closeTip))
    .child(icon("x", tk.color.fg3, tk)).on_click((e, cx) => { cx.stop_propagation(); x.onClose(e, cx); }));
}

export function nameField(v, state) {
  return h_flex().flex_1().min_w(0).h(v.tk.size.dense).px(4).items_center()
    .rounded(v.tk.size.r).border_1().border_color(v.c.acc).bg(v.c.panel)
    .child(Input.new(state).flex_1().min_w(0).text_size(13).text_color(v.c.fg));
}

const tabBox = (tabId, on, c) => tabLook(h_flex().id(tabId).h(26).flex_none().gap(5).items_center().whitespace_nowrap().cursor_pointer(), on, c);

const editTab = (tabId, x, tk) => tabBox(tabId, false, tk.color)
  .child(h_flex().w(tk.board.tabField).flex_none().child(nameField({ tk, c: tk.color }, x.edit)));

function tabOf(id, x, on, onPick, tk) {
  const c = tk.color, tabId = `${id}-${x.id}`;
  if (x.edit) return editTab(tabId, x, tk);
  const tab = tabBox(tabId, on, c)
    .child(x.label)
    .when(x.count != null, (s) => s.child(div().font_family(MONO).text_size(11).font_weight(600)
      .text_color(x.countColor ?? c.fg3).child(String(x.count))));
  const pick = (e, cx) => { cx.stop_propagation(); onPick(x.id, e, cx); };
  if (!x.onClose) return tab.on_click(pick);
  return tab.child(closeMark(tabId, x, tk)).when(Boolean(x.onOver), (s) => s.on_hover((over, cx) => x.onOver(over, cx))).on_click(pick);
}

export function viewTabs(id, items, active, onPick, tk) {
  return h_flex().id(id).gap(14).items_center()
    .children(items.map((x) => tabOf(id, x, x.id === active, onPick, tk)));
}

export function groupHead(title, opts, tk) {
  const { count, countColor, meta, metaColor, dim = false } = opts ?? {};
  const c = tk.color;
  return h_flex().items_center().gap(6).min_w(0)
    .child(div().text_size(14).font_weight(600).text_color(dim ? c.fg3 : c.fg).truncate().child(title))
    .when(count != null, (s) => s.child(div().font_family(MONO).text_size(11).font_weight(600).text_color(countColor ?? c.fg3).child(String(count))))
    .when(meta != null, (s) => s.child(div().flex_1().min_w(0).flex().justify_end().text_size(11).text_color(metaColor ?? c.fg3).truncate().child(meta)));
}

const COUNT_H = 18;
const COUNT_PX = 5;

export const asksCount = (n, tk) => h_flex().h(COUNT_H).min_w(COUNT_H).px(COUNT_PX).flex_none().items_center().justify_center().rounded(COUNT_H / 2)
  .bg(tk.color.wait).text_color(tk.color.panel).text_size(11).font_weight(700).child(String(n));

const PIC_R = 4;
const SMALL_PIC = 12;
const SMALL_PIC_R = 3;

export const smallPic = (pic) => image(pic).size(SMALL_PIC).flex_none().rounded(SMALL_PIC_R);

export function worldMark(hue, tk, pic = null, size = tk.size.icon) {
  if (pic) return image(pic).size(size).flex_none().rounded(PIC_R);
  return div().size(tk.size.led ?? 8).flex_none().rounded(2).bg(hue == null ? tk.color.fg3 : tk.channel(hue));
}

const ALL_SQUARES = 4;
const ALL_SQUARE = 6;
const ALL_GAP = 2;

export function allWorldsMark(hues, tk) {
  const square = (hue) => div().size(ALL_SQUARE).flex_none().rounded(2).bg(hue == null ? tk.color.fg3 : tk.channel(hue));
  const pair = (from) => h_flex().gap(ALL_GAP).children([from, from + 1].map((i) => square(hues[i])));
  return v_flex().flex_none().gap(ALL_GAP).children(Array.from({ length: ALL_SQUARES / 2 }, (_, row) => pair(row * 2)));
}

export function worldCell(from, inLine, tk) {
  const mark = worldMark(from.hue, tk, from.pic);
  return inLine ? h_flex().w(tk.size.icon).flex_none().justify_center().child(mark) : mark;
}

export const somePic = (list) => list.some((x) => Boolean(x.pic));

export function kbd(text, tk) {
  const c = tk.color;
  return h_flex().h(20).flex_none().px(6).items_center().rounded(4).border_1().border_color(c.line).bg(c.panel)
    .font_family(MONO).text_size(11).text_color(c.fg2).whitespace_nowrap().child(text);
}

const BLOCK_MX = 6;

function roundedAt(row, i, n, radius) {
  const top = i === 0 ? row.rounded_t(radius) : row;
  return i === n - 1 ? top.rounded_b(radius) : top;
}

export function listBlock(rows, { fill, lineFrom }, tk) {
  const inner = [];
  rows.forEach((r, i) => {
    if (inner.length) inner.push(div().h(1).flex_none().ml(lineFrom).bg(tk.color.line));
    inner.push(roundedAt(r, i, rows.length, tk.size.rBox));
  });
  return v_flex().flex_none().mx(BLOCK_MX).mb(6).rounded(tk.size.rBox).overflow_hidden().bg(fill ?? tk.color.block ?? tk.color.panel).children(inner);
}
