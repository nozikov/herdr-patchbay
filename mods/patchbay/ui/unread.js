import { div } from "gpui-kit";

const dot = (tk, color) => div().size(tk.size.led).flex_none().rounded(tk.size.led / 2).bg(color);
export const unreadDot = (tk) => dot(tk, tk.color.unread ?? tk.color.acc);
export const waitDot = (tk) => dot(tk, tk.color.wait);
