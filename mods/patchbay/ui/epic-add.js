import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { worldMark } from "./kit.js";
import { textInput } from "./controls.js";

const LIST_WIDTH = 440;
const LIST_PAD = 4;
const LIST_BORDER = 1;
const ROW_PX = 8;
const KEY_WIDTH = 160;
const ROWS_SHOWN = 10;
const UNDER_TRIGGER = 4;

const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };

function itemRow(item, pinned, tk, h) {
  const c = tk.color;
  return h_flex().id(`pb-epic-add-${item.ref}`).h(tk.size.row).flex_none().px(ROW_PX).gap(8).items_center()
    .rounded(tk.size.r).cursor_pointer().hover((s) => s.bg(c.raise))
    .on_click(stop((cx) => h.addPick(item.ref, cx)))
    .child(h_flex().size(tk.size.icon).flex_none().items_center().justify_center()
      .when(item.hue != null, (x) => x.child(worldMark(item.hue, tk, item.pic))))
    .child(div().w(KEY_WIDTH).flex_none().truncate().font_family(tk.font.mono).text_size(11).font_weight(500).text_color(c.fg2).child(item.key))
    .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(pinned ? c.fg3 : c.fg).child(item.title))
    .when(pinned, (x) => x.child(icon("check", c.fg3, tk)));
}

const quiet = (text, color, tk) => h_flex().h(tk.size.row).flex_none().px(ROW_PX).items_center()
  .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(color).child(text));

function stateLine(m, tk, t) {
  if (m.loading) return quiet(t("epic.add.loading"), tk.color.fg3, tk);
  if (m.error) return quiet(String(m.error), tk.color.fg3, tk);
  return m.items.length ? null : quiet(t("epic.add.none"), tk.color.fg3, tk);
}

export function epicAddList(m, tk, t, h) {
  const c = tk.color;
  const pinned = new Set(m.pinned ?? []);
  const state = stateLine(m, tk, t);
  const field = textInput("pb-epic-add-field", m.input, { focused: m.focused === true, width: LIST_WIDTH - 2 * (LIST_PAD + LIST_BORDER) }, tk);
  return v_flex().id("pb-epic-add").w(LIST_WIDTH).mt(UNDER_TRIGGER).p(LIST_PAD).rounded(tk.size.rBox).border_1().border_color(c.line).bg(c.panel)
    .text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .on_mouse_down_out((e, cx) => h.addOut(e, cx))
    .child(v_flex().id("pb-epic-add-rows").max_h(ROWS_SHOWN * tk.size.row).overflow_y_scrollbar()
      .children(m.items.map((item) => itemRow(item, pinned.has(item.ref), tk, h))))
    .when(Boolean(state), (x) => x.child(state))
    .child(h_flex().mt(LIST_PAD).flex_none().child(field))
    .when(m.bad === true, (x) => x.child(quiet(t("epic.add.bad"), c.wait, tk)));
}
