import { div } from "gpui-kit";
import { v_flex } from "gpui-base";

export const errorLine = (c, text, color = c.wait) => (text ? div().text_size(11).line_height("16px").text_color(color).child(text) : null);

export const withError = (control, text, c, color = c.wait) =>
  v_flex().flex_none().items_end().gap(2).child(control).when(Boolean(text), (x) => x.child(errorLine(c, text, color)));
