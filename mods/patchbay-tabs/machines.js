import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./signal.js";
import { listBlock } from "./kit.js";
import { popupFrame, popupEnd, popupCell, POPUP_FRAME } from "./popup-frame.js";

export const MACHINES = Object.freeze({ width: 260, px: 8, gap: 8, mx: 6, line: 1, mb: 6 });
const CHROME = "mods/workspace-chrome";
const mark = (machine, color, tk) => svg(`${CHROME}/${machine ? "server" : "monitor"}.svg`).size(tk.size.icon).flex_none().text_color(color);

export function machineList(spaceList, known, core) {
  const active = spaceList.find((s) => s.active)?.machine ?? null;
  const by = new Map([[null, null]]);
  for (const s of spaceList) {
    const name = s.machine ?? null;
    if (!by.get(name) || s.active) by.set(name, s);
  }
  for (const name of [...known, ...(core ?? [])].map((m) => m?.name).filter(Boolean).sort()) if (!by.has(name)) by.set(name, null);
  return [...by].map(([machine, space]) => ({ machine, space: space?.id ?? null, current: machine === active }));
}

export const machinesHeight = (count, size) =>
  POPUP_FRAME.edge + count * size.row + (count - 1) * MACHINES.line + MACHINES.mb + 2 * size.row + POPUP_FRAME.edge;

const line = (v, id, glyph, label, onClick) => h_flex().id(id).h(v.tk.size.row).flex_none().px(MACHINES.px).gap(MACHINES.gap).items_center()
  .cursor_pointer().hover((s) => s.bg(v.c.raise)).on_click((_e, cx) => onClick(cx))
  .child(popupCell(v.tk, glyph))
  .child(div().flex_1().min_w(0).truncate().child(label));

const machineRow = (v, m, i) => line(v, `pb-machine-${i}`, mark(m.machine, v.c.fg3, v.tk), m.machine ?? v.text.here, (cx) => v.h.pick(m, cx))
  .when(m.current, (x) => x.child(icon("check", v.c.acc, v.tk)));

const action = (v, id, glyph, label, onClick) => line(v, id, icon(glyph, v.c.fg3, v.tk), label, onClick)
  .mx(MACHINES.mx).rounded(v.tk.size.r).text_size(12).text_color(v.c.fg2);

export function machinesView(list, v) {
  const lineFrom = MACHINES.px + v.tk.size.icon + MACHINES.gap;
  return popupFrame("pb-machines", machinesHeight(list.length, v.tk.size), v.tk)
    .child(popupEnd())
    .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
      .child(listBlock(list.map((m, i) => machineRow(v, m, i)), { lineFrom }, v.tk)))
    .child(action(v, "pb-machine-add", "plus", v.text.machineAdd, (cx) => v.h.add(cx)))
    .child(action(v, "pb-machine-manage", "gear", v.text.machineManage, (cx) => v.h.manage(cx)))
    .child(popupEnd());
}
