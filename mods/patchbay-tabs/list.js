import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { signal, icon } from "./signal.js";

export const LIST = Object.freeze({ width: 320, pad: 4, maxRows: 14 });

export const listHeight = (count, row) => Math.min(count, LIST.maxRows) * row + 2 * LIST.pad;

function closeCell(v, row, over) {
  const { tk, c } = v;
  return div().id(`tab-list-close-${row.id}`).size(tk.size.icon).flex_none().flex().items_center().justify_center()
    .when(over, (el) => el.on_mouse_down("left", v.stop).on_click((_e, cx) => { cx.stop_propagation(); v.close(row.id, cx); })
      .child(icon("x", c.fg3, tk)));
}

function listRow(v, row) {
  const { tk, c } = v;
  const over = v.at === row.id;
  return h_flex().id(`tab-list-${row.id}`).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r)
    .cursor_pointer().when(over, (el) => el.bg(c.sel))
    .on_hover((hovered, cx) => { if (hovered) v.over(row.id, cx); })
    .on_click((_e, cx) => v.pick(row.id, cx))
    .child(signal(row.state, tk, row.glyph, row.id))
    .child(div().flex_1().min_w(0).truncate().child(row.name))
    .when(row.current, (el) => el.child(icon("check", c.acc, tk)))
    .child(closeCell(v, row, over));
}

export function tabListView(v, rows) {
  const { c } = v;
  return v_flex().id("tab-list").size_full().p(LIST.pad).bg(c.panel).text_color(c.fg).font_family("Inter").text_size(13)
    .overflow_y_scrollbar().children(rows.map((row) => listRow(v, row)));
}
