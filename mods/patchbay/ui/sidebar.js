import { v_flex, h_flex } from "gpui-base";
import { div } from "gpui-kit";
import { TABS } from "../lib/tree.js";
import { icon } from "./icons.js";
import { viewTabs } from "./kit.js";
import { sidebarCtx } from "./sidebar-rows.js";
import { worldsView } from "./sidebar-worlds.js";
import { statusView } from "./sidebar-status.js";
import { worldPick } from "./world-pick.js";
import { leadBlock } from "./lead.js";

const HEAD_CELL = 24;

export function sidebarView(model, ui, tk, lang, handlers) {
  const v = sidebarCtx(model, ui, tk, lang, handlers);
  const head = headRow(v);
  const rows = (model.tab === "status" ? statusView : worldsView)(v);
  const list = v_flex().id("pb-list").flex_1().min_h(0).pt(4).pb(8).gap(1).overflow_y_scrollbar().children(rows)
    .on_mouse_up("left", (_e, cx) => handlers.dragEnd(cx))
    .on_hover((on, cx) => { if (!on) { handlers.dragCancel(cx); handlers.peekOut?.(cx); } });
  return [head, ...(model.tab === "status" ? leadBlock(v) : []), list];
}

const headCell = (id, name, color, tk) => div().id(id).size(HEAD_CELL).flex_none().flex().items_center().justify_center()
  .rounded(tk.size.r).cursor_pointer().child(icon(name, color, tk));

function headRow(v) {
  const { model, ui, tk, c, tr, handlers } = v;
  const tabs = () => viewTabs("pb-tabs", TABS.map((id) => ({ id, label: tr(`sidebar.tab.${id}`),
    ...(id === "status" && model.waiting > 0 ? { count: model.waiting, countColor: c.wait } : {}) })),
  model.tab, (id, _e, cx) => handlers.tab(id, cx), tk);
  const plus = () => headCell("pb-new", "plus", c.fg2, tk).hover((h) => h.bg(c.raise))
    .on_click((_e, cx) => { cx.stop_propagation(); handlers.add(ui.project ?? null, cx); });
  return h_flex().id("pb-tabs-row").h(tk.size.head).flex_none().pl(14).pr(10).gap(4).items_center()
    .child(tabs()).child(div().flex_1()).when(model.tab === "status" && Boolean(model.world), (x) => x.child(worldPick(v))).child(plus());
}
