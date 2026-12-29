import { div, svg } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { say } from "../phrases.js";
import { icon, rBox } from "./look.js";

const BAR_W = 340, BUTTON = 24;

function tool(tk, { id, name, tip, enabled = true, onClick }) {
  const c = tk.color;
  return div().id(id).size(BUTTON).flex_none().flex().items_center().justify_center().rounded(tk.size.r).text_color(c.fg2).tooltip(tip)
    .when(!enabled, (el) => el.opacity(0.5))
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(c.raise).text_color(c.fg)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .child(svg(icon(name)).size(tk.size.icon));
}

function countOf(tk, { query, at, total, busy }) {
  if (!query) return "";
  if (busy && !total) return tk.text["find.busy"];
  return total ? say(tk.text, "find.count", { n: at + 1, total }) : tk.text["find.none"];
}

export function findBar(tk, state, on) {
  const c = tk.color, T = tk.text, some = state.total > 0;
  return h_flex().id("pb-chat-find").w(Math.min(BAR_W, state.room ?? BAR_W)).h(36).pl(10).pr(6).gap(4).items_center().rounded(rBox(tk)).bg(c.panel).border_1().border_color(c.line)
    .child(svg(icon("search")).size(tk.size.icon).flex_none().text_color(c.fg3))
    .child(Input.new(state.input).flex_1().min_w(0).text_size(13).text_color(c.fg))
    .child(div().flex_none().px(4).text_size(12).text_color(c.fg3).child(countOf(tk, state)))
    .child(tool(tk, { id: "pb-chat-find-up", name: "chevron-up", tip: T["find.prev"], enabled: some, onClick: on.prev }))
    .child(tool(tk, { id: "pb-chat-find-down", name: "chevron-down", tip: T["find.next"], enabled: some, onClick: on.next }))
    .child(tool(tk, { id: "pb-chat-find-close", name: "x", tip: T["find.close"], onClick: on.close }));
}
