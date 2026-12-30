import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { LISTS, MENU, SEP } from "../lib/menu.js";
import { USUAL } from "../lib/priority.js";
import { priorityIcon } from "./priority.js";
import { icon } from "./icons.js";
import { worldMark } from "./kit.js";

const ROW_ICON = { pin: "pin", unpin: "pin", park: "lock", unpark: "lock", sleep: "moon", wake: "moon", markUnread: "ring", markRead: "check", rename: "pencil", copyId: "copy", sessionSettings: "gear", move: "folder", new: "plus", newProject: "plus", coordinator: "coordinator", cleanSlate: "refresh", updateNow: "arrow-up", updateRetry: "refresh", restartCoordinator: "refresh", settingsWorld: "gear", settingsProject: "gear",
  closeChild: "x", closeShell: "x", showChild: "external", finish: "trash", startNow: "play", unqueue: "x", worktrees: "branch" };

function item(id, on, tk, over) {
  const c = tk.color;
  return h_flex().id(id).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
    .when(on, (x) => x.bg(c.sel)).on_hover((hovered, cx) => { if (hovered) over?.(cx); });
}

function frame(id, ui, tk, keys) {
  return v_flex().id(id).track_focus(ui.handle).size_full().p(MENU.pad).bg(tk.color.panel).text_color(tk.color.fg)
    .font_family("Inter").text_size(13).on_key_down(keys);
}

const quietWords = (c, words) => div().flex_none().text_size(12).text_color(c.fg3).child(words);

export function sessionMenuView(ui, tk, lang, handlers) {
  const c = tk.color;
  return frame("pb-menu", ui, tk, (e, cx) => handlers.keys(e, cx)).children(ui.items.map((name, i) => {
    if (name === SEP) return div().id(`pb-menu-sep-${i}`).h(1).flex_none().my((MENU.sep - 1) / 2).mx(4).bg(c.lineSoft);
    const el = item(`pb-menu-${name}`, ui.at === name, tk, (cx) => handlers.over?.(name, cx))
      .child(name === "priority" ? priorityIcon(ui.level, tk) : icon(ROW_ICON[name] ?? "chevron-right", c.fg2, tk))
      .child(div().flex_1().min_w(0).truncate().child(t(lang, `menu.${name}`)));
    if (!LISTS.has(name)) return el.on_click((_e, cx) => handlers.pick(name, cx)).children(name === "updateNow" && ui.update ? [quietWords(c, ui.update.to)] : []);
    return el.on_mouse_down("left", (e) => handlers.press(e)).on_click((_e, cx) => handlers.list(name, cx))
      .children(name === "priority" ? [quietWords(c, t(lang, `priority.${ui.level}`))] : [])
      .child(icon("chevron-right", c.fg3, tk));
  }));
}

function backRow(title, ui, tk, handlers) {
  const c = tk.color;
  return [item("pb-move-back", ui.at === "back", tk, (cx) => handlers.over?.("back", cx)).on_click((_e, cx) => handlers.back?.(cx))
    .child(icon("chevron-left", c.fg3, tk))
    .child(div().flex_1().min_w(0).truncate().font_weight(500).child(title)),
  div().id("pb-move-sep").h(1).flex_none().my((MENU.sep - 1) / 2).mx(4).bg(c.lineSoft)];
}

export function levelMenuView(rows, ui, tk, lang, handlers) {
  const c = tk.color;
  return frame("pb-level", ui, tk, (e, cx) => handlers.keys(e, cx)).children(backRow(t(lang, "menu.priority"), ui, tk, handlers))
    .children(rows.map((r, i) => item(`pb-level-${r.id}`, ui.at === i, tk, (cx) => handlers.over?.(i, cx)).on_click((_e, cx) => handlers.pick(r, cx))
      .child(priorityIcon(r.id, tk)).child(div().flex_1().min_w(0).truncate().child(t(lang, `priority.${r.id}`)))
      .children(r.id === USUAL && !r.checked ? [quietWords(c, t(lang, "priority.usual"))] : [])
      .children(r.checked ? [icon("check", c.acc, tk)] : [])));
}

export function moveMenuView(rows, ui, tk, lang, handlers) {
  const c = tk.color;
  return frame("pb-move", ui, tk, (e, cx) => handlers.keys(e, cx)).overflow_y_scrollbar()
    .children(backRow(t(lang, "menu.move"), ui, tk, handlers))
    .children(rows.map((r, i) => r.kind === "world"
      ? h_flex().id(`pb-move-w-${r.key}`).h(MENU.head).flex_none().px(8).gap(8).items_center()
        .child(div().size(tk.size.icon).flex_none().flex().items_center().justify_center().child(worldMark(r.hue, tk, r.pic)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_weight(600).text_color(c.fg2).child(r.name))
      : item(`pb-move-p-${r.id}`, ui.at === i, tk, (cx) => handlers.over?.(i, cx)).on_click((_e, cx) => handlers.pick(r, cx))
        .child(r.checked ? icon("check", c.acc, tk) : div().w(tk.size.icon).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(r.name))));
}
