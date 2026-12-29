import { h_flex } from "gpui-base";
import { ICONS } from "./icons.js";
import { statusButton } from "./status-button.js";

const PLUG = `${ICONS}/ports.svg`;

export function buttonView({ own }, tk, _lang, h) {
  const c = tk.color;
  const anchor = (e) => h.anchor(e.bounds);
  return h_flex().id("pb-ports-block").size_full().items_center().bg(c.side).on_mouse_move(anchor).on_mouse_down("left", anchor)
    .child(statusButton("pb-ports-button", { icon: PLUG, mark: c.fg3, tone: own ? c.fg2 : c.fg3, text: own }, tk, { open: h.open }));
}
