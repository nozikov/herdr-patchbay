import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";

export const STATUS_BUTTON = Object.freeze({ gap: 4, mark: 13, text: 12, plate: 22, px: 6 });

export function statusButton(id, { icon, mark, tone, text = null, trail = null }, tk, h) {
  const c = tk.color;
  return h_flex().id(id).h(STATUS_BUTTON.plate).flex_none().px(STATUS_BUTTON.px).gap(STATUS_BUTTON.gap).items_center()
    .rounded(tk.size.tileR).cursor_pointer().hover((s) => s.bg(c.raise).text_color(c.fg))
    .font_family(tk.font?.ui ?? "Inter").text_size(STATUS_BUTTON.text).text_color(tone)
    .on_click((_e, cx) => h.open(cx))
    .child(svg(icon).size(STATUS_BUTTON.mark).flex_none().text_color(mark))
    .when(text != null, (s) => s.child(String(text)))
    .when(trail != null, (s) => s.child(svg(trail).size(STATUS_BUTTON.mark).flex_none().text_color(mark)));
}
