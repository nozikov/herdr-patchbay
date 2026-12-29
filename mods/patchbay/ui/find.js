import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { t } from "../lib/i18n.js";
import { TABS, WIDE_TABS, nextTab } from "../lib/find.js";
import { signal } from "./signal.js";
import { icon } from "./icons.js";
import { viewTabs, worldMark, kbd } from "./kit.js";
import { searchField, toggle, FILLED_HEIGHT } from "./controls.js";

export const FIND_WIDTH = 640;
export const FIND_ROWS = 12;
export const FIND_LIST_PAD = 4;
const FIELD_TOP = 8;
const FIELD_BOTTOM = 4;
const LINE = 1;
export const FIND_FIELD_BLOCK = FIELD_TOP + FILLED_HEIGHT + FIELD_BOTTOM + LINE;
export const FIND_FRAME = 2 * LINE;
export const KEY_CONTEXT = "pb_find";
export const FIND_TAB_NEXT = "pb_find_tab_next";
export const FIND_TAB_PREV = "pb_find_tab_prev";
export const FIND_ESCAPE = "pb_find_escape";

const SIDE = 12;
const META_W = 180;
const WIDE_H = 26;
const LIST_ID = "pb-find-list";
const KIND_ICON = { files: "file", history: "history", tasks: "tasks", ideas: "idea", settings: "gear" };
const STEP = { down: 1, up: -1 };

function leftCell(r, tk) {
  if (r.kind === "sessions") return signal(r.state, tk, r.glyph ?? null, r.id);
  return icon(KIND_ICON[r.kind], tk.color.fg2, tk);
}

function rightCell(r, tk) {
  const c = tk.color;
  return h_flex().flex_none().gap(6).items_center()
    .when(Boolean(r.key), (x) => x.child(div().font_family(tk.font.mono).text_size(11).text_color(c.fg3).child(r.key)))
    .child(div().max_w(META_W).truncate().text_size(11).text_color(c.fg3).child(r.meta ?? ""))
    .child(r.hue == null ? div().size(tk.size.led).flex_none() : worldMark(r.hue, tk, r.pic));
}

function nameCell(r, tk) {
  const c = tk.color;
  return h_flex().flex_1().min_w(0).gap(8).items_center()
    .child(div().min_w(0).truncate().text_size(13).font_weight(500).text_color(c.fg).child(r.title))
    .when(Boolean(r.dir), (x) => x.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(r.dir)));
}

function itemRow(r, ui, tk) {
  const c = tk.color, on = ui.current === r.id;
  return div().flex().w_full().h(tk.size.row).px(FIND_LIST_PAD)
    .child(h_flex().id(`pb-find-row-${r.id}`).flex_1().min_w(0).h_full().px(8).gap(8).items_center()
      .rounded(tk.size.r).cursor_pointer()
      .when(on, (x) => x.bg(c.sel)).when(!on, (x) => x.hover((h) => h.bg(c.raise)))
      .child(leftCell(r, tk)).child(nameCell(r, tk)).child(rightCell(r, tk)));
}

function wideSwitch(ui, tk, lang, handlers) {
  return h_flex().id("pb-find-wide").h(WIDE_H).gap(6).items_center()
    .child(toggle("pb-find-wide-toggle", ui.wide, handlers.wide, tk))
    .child(div().text_size(12).text_color(tk.color.fg2).child(t(lang, "find.wide")));
}

function tabsLine(ui, tk, lang, handlers) {
  const items = TABS.map((id) => ({ id, label: t(lang, `find.tab.${id}`) }));
  return h_flex().h(tk.size.head).flex_none().px(SIDE + 4).gap(12).items_end()
    .child(div().flex_1().min_w(0).child(viewTabs("pb-find-tabs", items, ui.tab, handlers.tab, tk)))
    .when(WIDE_TABS.has(ui.tab), (x) => x.child(wideSwitch(ui, tk, lang, handlers)));
}

function list(items, ui, tk, handlers) {
  const c = tk.color;
  const box = div().relative().h(FIND_ROWS * tk.size.row + 2 * FIND_LIST_PAD).flex_none().py(FIND_LIST_PAD);
  if (!items.length) {
    return box.child(h_flex().id(LIST_ID).h(tk.size.head).px(SIDE + 4).items_center()
      .text_size(12).text_color(c.fg3).child(ui.empty));
  }
  return box.on_scroll_wheel((_e, cx) => handlers.wheel(cx))
    .child(v_virtual_list(LIST_ID, items.length, items.map(() => tk.size.row),
      (i) => items[i].id, (range) => { handlers.seen(range.end); return items.slice(range.start, range.end).map((r) => itemRow(r, ui, tk)); })
      .track_scroll(ui.scroll).size_full()
      .on_item_click((id, cx) => {
        const row = items.find((r) => r.id === id);
        if (row) handlers.pick(row, cx);
      }))
    .child(Scrollbar.vertical(LIST_ID).absolute().inset_0());
}

function footer(ui, tk, lang) {
  const c = tk.color, where = ui.note ?? ui.selected?.where ?? "";
  return h_flex().id("pb-find-foot").h(tk.size.row).flex_none().px(SIDE + 4).gap(12).items_center()
    .border_t_1().border_color(c.line)
    .child(div().id("pb-find-where").flex_1().min_w(0).truncate().font_family(tk.font.mono).text_size(11).text_color(c.fg3).child(where))
    .child(h_flex().gap(4).items_center().child(kbd("↵", tk)).child(div().text_size(11).text_color(c.fg3).child(t(lang, "find.open"))));
}

function onKey(ui, handlers) {
  return (e, cx) => {
    if (STEP[e.key]) handlers.move(STEP[e.key], cx);
    else if (e.key === "enter") { if (ui.selected) handlers.pick(ui.selected, cx); }
    else return;
    cx.stop_propagation();
  };
}

export function findView(items, ui, tk, lang, handlers) {
  const c = tk.color;
  return v_flex().id("pb-find").size_full().overflow_hidden().rounded(tk.size.rBox).border_1().border_color(c.line)
    .bg(c.panel).text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .key_context(KEY_CONTEXT)
    .on_action(FIND_TAB_NEXT, (e, cx) => handlers.tab(nextTab(ui.tab, 1), e, cx))
    .on_action(FIND_TAB_PREV, (e, cx) => handlers.tab(nextTab(ui.tab, -1), e, cx))
    .on_action(FIND_ESCAPE, (_e, cx) => handlers.close(cx))
    .on_key_down(onKey(ui, handlers))
    .child(tabsLine(ui, tk, lang, handlers))
    .child(div().px(SIDE).pt(FIELD_TOP).pb(FIELD_BOTTOM).border_t_1().border_color(c.line)
      .child(searchField("pb-find-q", ui.input, { focused: true, width: FIND_WIDTH - FIND_FRAME - 2 * SIDE, onClear: handlers.clear }, tk)))
    .child(list(items, ui, tk, handlers))
    .child(footer(ui, tk, lang));
}
