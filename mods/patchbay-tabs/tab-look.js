import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";

export const SHEET_TAB_HEIGHT = 30;

function foot(side, c, tk) {
  return svg(`mods/patchbay-tabs/foot-${side}.svg`).size(tk.size.rBox).absolute().bottom(0).text_color(c.panel);
}

export function sheetTab(v, tab, el, body) {
  const { tk, c } = v;
  const face = h_flex().id(`face-${tab.id}`).h(SHEET_TAB_HEIGHT).flex_none().rounded_t(tk.size.rBox).child(body)
    .when(tab.active, x => x.bg(c.panel))
    .when(!tab.active, x => x.rounded(tk.size.r).hover(s => s.bg(c.raise)));
  return el.h_full().relative().items_end().px(tk.size.rBox).child(face)
    .when(tab.active, x => x.child(foot("left", c, tk).left(0)).child(foot("right", c, tk).right(0)));
}
