import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { say } from "../phrases.js";
import { clock } from "../chat/press.js";
import { SIDE_PX } from "./look.js";
import { DIMMED } from "./question-form.js";
import { listOnly } from "../showing.js";
import { cutLine, glyph, iconButton, mono, onPress, spring, words } from "./blocks.js";

const HEAD = 36, TITLE_H = 24, TIME_H = 20;
const QUOTE_MAX_H = 84;

function branchTitle(chat, tk) {
  const { color: c, text: T } = tk, title = chat.branch?.title, open = Boolean(chat.branchListOpen);
  const name = div().min_w(0).truncate().text_size(12).text_color(title ? c.fg2 : c.fg3).child(title || T["side.new"]);
  const button = h_flex().id("pb-chat-side-title").flex_1().min_w(0).h(TITLE_H).px(6).gap(4).items_center().rounded(tk.size.r).cursor_pointer()
    .hover((over) => over.bg(c.raise)).tooltip(T["side.all"]).on_click(onPress((cx) => chat.toggleBranchList(cx)))
    .children([name, glyph(tk, open ? "chevron-up" : "chevron-down", c.fg3, tk.size.glyph)]);
  return open ? button.bg(c.raise) : button;
}

export function sideHead(chat, tk) {
  const { color: c, text: T } = tk;
  const add = { name: "plus", tip: `${T["side.new"]} · ${T["side.newKey"]}`, press: (cx) => chat.newBranch(cx) };
  const close = { name: "x", tip: T["side.close"], press: () => chat.closeSide() };
  return h_flex().id("pb-chat-head").flex_none().h(HEAD).px(SIDE_PX).gap(6).items_center().border_b(1).border_color(c.line).children([
    words(T["side.title"], 13, c.fg).font_weight(600), listOnly(chat.branch) ? spring() : branchTitle(chat, tk),
    iconButton(tk, "pb-chat-side-new", add), mono(T["side.key"], 11, c.fg3), iconButton(tk, "pb-chat-side-x", close)]);
}

const listRow = (tk, id) => h_flex().id(id).h(tk.size.row).px(8).gap(8).items_center().rounded(tk.size.r);
const usedAt = (tk, { usedAt: at }) => words(clock(at, tk.text.months), 11.5, tk.color.fg3);

function timeOrTrash(chat, tk, b) {
  const cell = div().relative().flex_none().h(TIME_H).flex().items_center();
  if (chat.branchOver !== b.id) return cell.child(usedAt(tk, b));
  const trash = iconButton(tk, `pb-chat-branch-x-${b.id}`, { name: "trash", tip: tk.text["side.remove"], press: (cx) => chat.removeBranch(b.id, cx) });
  return cell.children([usedAt(tk, b).opacity(0), div().absolute().top(0).right(0).child(trash)]);
}

function pointerOn(chat, id) {
  return (on, cx) => {
    chat.branchOver = on ? id : null;
    cx.notify();
  };
}

function branchRow(chat, tk, b) {
  const { color: c } = tk, row = listRow(tk, `pb-chat-branch-${b.id}`);
  if (b.busy) return row.opacity(DIMMED).children([cutLine(b.title, 13, c.fg2), usedAt(tk, b)]);
  const shown = b.id === chat.branch?.id, title = cutLine(b.title, 13, shown ? c.fg : c.fg2).font_weight(shown ? 600 : 400);
  return (shown ? row.bg(c.raise) : row).cursor_pointer().hover((over) => over.bg(c.raise)).on_hover(pointerOn(chat, b.id))
    .on_click(onPress((cx) => chat.openBranch(b.id, cx))).children([title, timeOrTrash(chat, tk, b)]);
}

export function branchList(chat, tk) {
  const { color: c, text: T } = tk;
  const heading = div().px(8).pb(4).truncate().text_size(11.5).text_color(c.fg3).child(say(T, "side.list", { name: chat.branch?.name ?? "" }));
  const add = listRow(tk, "pb-chat-branch-new").cursor_pointer().text_color(c.fg2).hover((over) => over.bg(c.raise).text_color(c.fg))
    .on_click(onPress((cx) => chat.newBranch(cx)))
    .children([glyph(tk, "plus"), div().flex_1().min_w(0).truncate().text_size(13).child(T["side.new"]), mono(T["side.newKey"], 11, c.fg3)]);
  return v_flex().id("pb-chat-branches").flex_1().min_h(0).px(SIDE_PX - 8).py(8).gap(2).overflow_y_scrollbar()
    .children([heading, ...(chat.branchRows ?? []).map((b) => branchRow(chat, tk, b)), add]);
}

export function replyingTo({ branch }, tk) {
  const { color: c } = tk;
  const quoted = div().max_h(QUOTE_MAX_H).overflow_hidden().px(8).py(6).rounded(tk.size.r).bg(c.raise).text_size(12).text_color(c.fg2).child(branch.quote);
  const head = h_flex().gap(4).items_center().children([glyph(tk, "quote", c.fg3, tk.size.glyph), words(tk.text["side.replyTo"], 11.5, c.fg3)]);
  return v_flex().id("pb-chat-side-quote").flex_none().px(SIDE_PX).pt(10).gap(4).children([head, quoted]);
}
