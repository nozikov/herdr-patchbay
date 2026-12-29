import { v_flex } from "gpui-base";
import { pageButton, pageParts } from "./page-parts.js";

const WIDE_ROOM = 1304;

export const pageButtons = (tab, tk) => [
  ...(tab.shown && !tab.shown.busy() ? [pageButton("code-page-refresh", tk.text["page.refresh"], tk, (cx) => tab.refreshPage(cx))] : []),
  pageButton("code-page-open", tk.text["page.browser"], tk, (cx) => tab.openInBrowser(cx)),
];

export function pageBody(tab, tk) {
  const page = tab.shown ?? { view: null, state: "drawing" };
  return v_flex().id("code-page").flex_1().min_h(0).track_focus(tab.pageFocus).on_mouse_down("left", () => tab.pageFocus.focus())
    .child(pageParts(page, tk, tab.area?.width ?? WIDE_ROOM));
}
