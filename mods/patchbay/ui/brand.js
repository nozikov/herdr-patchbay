import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { icon } from "./icons.js";

const BUTTON_SIZE = 24;
const LOGO_SIZE = 20;
const LOGO_R = 5;
const LEFT = 14;
const LEFT_PAST_TRAFFIC_LIGHTS = 76;

const press = (el, label, action) => el.cursor_pointer().tooltip(label)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => action());

const logo = () => image("frame/welcome/herdr.png").size(LOGO_SIZE).rounded(LOGO_R);

const logoButton = (tk, t, h) => press(div().id("pb-brand-toggle").size(tk.size.tile).flex_none().flex().items_center().justify_center()
  .rounded(tk.size.tileR).hover((s) => s.bg(tk.color.raise)), t("brand.sidebar"), h.toggle).child(logo());

export function brandView(m, tk, t, h) {
  const c = tk.color;
  const root = h_flex().id("pb-brand").size_full().bg(c.side).items_center().gap(4).text_size(13).font_family("Inter");
  if (m.rail) return m.mac ? root : root.justify_center().child(logoButton(tk, t, h));
  const logoInset = (tk.size.tile - LOGO_SIZE) / 2;
  return root.pl((m.mac ? LEFT_PAST_TRAFFIC_LIGHTS : LEFT) - logoInset).pr(10)
    .child(h_flex().flex_1().min_w(0).gap(8 - logoInset).items_center()
      .child(logoButton(tk, t, h))
      .child(div().font_weight(600).text_color(c.fg).child("Herdr")))
    .child(press(div().id("pb-brand-jump").size(BUTTON_SIZE).flex_none().flex().items_center().justify_center()
      .rounded(tk.size.r).hover((s) => s.bg(c.raise)), t("brand.find"), h.jump).child(icon("search", c.fg2, tk)));
}
