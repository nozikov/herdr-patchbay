import { div } from "gpui-kit";
import { Scrollbar } from "gpui-base";

export const BAR_ROOM = 12;

export const scrollBox = (id, most, content) => div().relative().w_full().flex_none()
  .child(content.id(id).w_full().max_h(most).overflow_y_scroll())
  .child(Scrollbar.vertical(id).mode("always").absolute().inset_0());
