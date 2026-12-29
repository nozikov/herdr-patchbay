import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { statusButton, STATUS_BUTTON } from "./status-button.js";

export const STATUS = Object.freeze({ px: 14, gap: 16, inner: 6, icon: 13 });
const ICONS = "mods/workspace-chrome";
const icon = (name) => `${ICONS}/${name}.svg`;

function label(v, name, text) {
  return h_flex().gap(STATUS.inner).items_center().child(svg(icon(name)).size(STATUS.icon).flex_none().text_color(v.c.fg3)).child(text);
}

function machineButton(v, m, h) {
  const { c } = v;
  return statusButton("pb-status-machine", { icon: icon(m.machine ? "server" : "monitor"), mark: c.fg3, tone: c.fg2,
    text: m.machine ?? v.text.here, trail: icon("chevron-down") }, v.tk, { open: () => h.machines?.() });
}

export function statusView(v, m, h = {}) {
  const { c } = v;
  const anchor = (e) => h.anchor?.(e.bounds);
  return h_flex().id("pb-status").size_full().on_mouse_move(anchor).on_mouse_down("left", anchor).pl(STATUS.px - STATUS_BUTTON.px).pr(STATUS.px).gap(STATUS.gap - STATUS_BUTTON.px)
    .items_center().bg(c.side).font_family("Inter").text_size(12).text_color(c.fg2)
    .child(machineButton(v, m, h))
    .when(Boolean(m.branch), (el) => el.child(label(v, "branch", m.branch)));
}
