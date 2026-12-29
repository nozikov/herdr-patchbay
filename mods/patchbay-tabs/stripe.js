import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { SHEET_TAB_HEIGHT } from "./tab-look.js";

export const STRIPE = Object.freeze({ width: 40, button: 28, icon: 18, gap: 8 });
export const TIP = Object.freeze({ width: 240, gap: 6, px: 10, keyGap: 12 });
export const COUNT = Object.freeze({ height: 16, px: 4, text: 10, most: 99, out: 4 });

export const TOOL_PANELS = Object.freeze([
  Object.freeze({ id: "files", icon: "mods/files/file.svg" }),
  Object.freeze({ id: "changes", icon: "mods/changes/changes.svg" }),
]);

const OWN_ICONS = "mods/patchbay/icons";
export const TOOL_WINDOWS = Object.freeze([
  Object.freeze({ id: "tasks", icon: `${OWN_ICONS}/tasks.svg` }),
  Object.freeze({ id: "ideas", icon: `${OWN_ICONS}/idea.svg` }),
  Object.freeze({ id: "git", icon: `${OWN_ICONS}/branch.svg` }),
  Object.freeze({ id: "history", icon: `${OWN_ICONS}/history.svg` }),
  Object.freeze({ id: "settings", icon: `${OWN_ICONS}/gear.svg` }),
]);

function stripeButton(v, item) {
  const { c } = v;
  return div().id(`stripe-${item.id}`).size(STRIPE.button).flex_none().flex().items_center().justify_center()
    .rounded(v.tk.size.r).cursor_pointer()
    .bg(item.on ? c.sel : c.side).hover((s) => s.bg(item.on ? c.sel : c.raise))
    .on_hover((hovered, cx) => v.hover(item, hovered, cx))
    .on_mouse_move((e, cx) => v.place(item, e, cx))
    .on_mouse_down("left", (e, cx) => { v.press(item); v.stop(e, cx); }).on_click((_e, cx) => (item.open ?? v.toggle)(item.id, cx))
    .relative().child(svg(item.icon).size(STRIPE.icon).text_color(item.on ? c.fg : c.fg2))
    .when(item.count > 0, (el) => el.child(countPill(v, item)));
}

export const countText = (n) => (n > COUNT.most ? `${COUNT.most}+` : String(n));

function countPill(v, item) {
  const { c } = v;
  return h_flex().id(`stripe-${item.id}-count`).absolute().top(-COUNT.out).right(-COUNT.out).h(COUNT.height).min_w(COUNT.height).px(COUNT.px)
    .justify_center().items_center().rounded(COUNT.height / 2).bg(item.fresh ? c.acc : c.fg2).border_2().border_color(c.side)
    .text_size(COUNT.text).font_weight(600).text_color(item.fresh ? c.accFg : c.side).child(countText(item.count));
}


export function stripeView(v, items, tools = []) {
  const { tk, c } = v;
  const edge = tk.size.head - (SHEET_TAB_HEIGHT + STRIPE.button) / 2;
  const group = (id, list) => v_flex().id(id).flex_none().items_center().gap(STRIPE.gap).children(list.map((item) => stripeButton(v, item)));
  return v_flex().id("tool-stripe").size_full().items_center().pt(edge).pb(edge).bg(c.side)
    .child(group("tool-stripe-panels", items)).child(div().flex_1()).child(group("tool-stripe-windows", tools));
}

export function tipView(v, label, key = null) {
  const { tk, c } = v;
  return h_flex().id("stripe-tip").size_full().justify_end().items_center()
    .child(h_flex().h(tk.size.row).px(TIP.px).flex_none().items_center().rounded(tk.size.r).bg(c.panel)
      .border_1().border_color(c.line).font_family("Inter").text_size(13).text_color(c.fg).gap(TIP.keyGap).child(label)
      .when(Boolean(key), (el) => el.child(div().text_color(c.fg3).child(key))));
}
