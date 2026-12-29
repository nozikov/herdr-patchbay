import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { groupHead } from "./kit.js";
import { unreadDot } from "./unread.js";

export const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx, e); };
export const cardHeight = (b) => b.pt + b.line + b.gap + 2 * b.title + b.gap3 + b.foot + b.pb;

export function cardFrame(id, { picked = false, onClick }, tk) {
  const c = tk.color, CARD = tk.board.card;
  return v_flex().id(id).w_full().h(cardHeight(CARD)).flex_none().px(CARD.px).pt(CARD.pt).pb(CARD.pb)
    .rounded(tk.size.r).bg(picked ? c.sel : c.side).cursor_pointer().when(!picked, (x) => x.hover((s) => s.bg(c.raise)))
    .on_click(stop(onClick));
}

export const cardLine = (tk) => h_flex().h(tk.board.card.line).flex_none().gap(8).items_center();

export function cardTitle(text, fresh, tk) {
  const c = tk.color, CARD = tk.board.card;
  return h_flex().mt(CARD.gap).h(2 * CARD.title).flex_none().gap(8).items_start()
    .child(div().flex_1().min_w(0).max_h(2 * CARD.title).overflow_hidden().whitespace_normal()
      .text_size(13).line_height(`${CARD.title}px`).font_weight(fresh ? 600 : 500).text_color(c.fg).child(text))
    .when(fresh, (x) => x.child(unreadDot(tk).mt((CARD.title - tk.size.led) / 2)));
}

export const cardFoot = (tk) => h_flex().mt(tk.board.card.gap3).h(tk.board.card.foot).flex_none().gap(8).items_center();

export const quietRow = (text, tk) => h_flex().h(tk.size.row).flex_none().px(tk.board.inset).items_center()
  .text_size(12).text_color(tk.color.fg3).child(text);

export function moreRow(id, text, onClick, tk) {
  const c = tk.color;
  return h_flex().id(id).h(tk.size.dense).flex_none().px(tk.board.inset).items_center().cursor_pointer()
    .text_size(12).text_color(c.fg3).hover((s) => s.text_color(c.fg))
    .on_click(stop(onClick))
    .child(div().truncate().child(text));
}

export const columnBody = (id, tk) => v_flex().id(id).flex_1().min_h(0).gap(tk.board.card.between).overflow_y_scrollbar();

export function columnFrame(title, head, body, tk) {
  return v_flex().flex_1().min_w(0).min_h(0)
    .child(h_flex().h(tk.board.colHead).flex_none().px(tk.board.inset).items_center().child(groupHead(title, head, tk)))
    .child(body);
}

export function splitBoard(columns, { pane = null, paneColumn = null, draw }, tk) {
  const { pad: PAD, gap: GAP, inset } = tk.board;
  const left = new Set(columns.slice(0, Math.ceil(columns.length / 2)).map((col) => col.id));
  const paneSide = left.has(paneColumn) ? "right" : "left";
  const half = (side) => {
    const cols = columns.filter((col) => left.has(col.id) === (side === "left"));
    const share = (x) => x.flex_grow(cols.length).flex_shrink(1).flex_basis(0).min_w(0).h_full();
    if (pane && paneSide === side) return share(pane).border_1().border_color(tk.color.line);
    return share(h_flex()).gap(GAP).items_start().children(cols.map((col) => draw(col).h_full()));
  };
  return h_flex().flex_1().min_h(0).px(PAD - inset).pb(PAD - inset).gap(GAP).items_start().child(half("left")).child(half("right"));
}
