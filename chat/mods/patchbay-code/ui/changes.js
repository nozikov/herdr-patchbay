import { div, svg } from "gpui-kit";
import { MONO, icon } from "./look.js";

export const CHANGES = Object.freeze({ popup: 560, button: 22, glyph: 14, edge: 12, gap: 2, line: 18, gutter: 60 });
const TONE = Object.freeze({ modified: "unread", added: "done", deleted: "fg3" });

export const changeTone = (kind, c) => c[TONE[kind] ?? "fg3"];

export function iconButton(id, name, tip, onClick, tk) {
  return div().id(id).size(CHANGES.button).flex_none().flex().items_center().justify_center().rounded(tk.size.r).cursor_pointer()
    .hover((s) => s.bg(tk.color.raise)).tooltip(tip).on_click(onClick)
    .child(svg(icon(name)).size(CHANGES.glyph).text_color(tk.color.fg2));
}

export function changeCounter(tab, tk) {
  const n = tab.changes?.length ?? 0, T = tk.text;
  if (!n) return null;
  return div().flex().flex_none().gap(2).items_center()
    .child(div().px(4).text_size(12).text_color(tk.color.fg3).child(T.changesCount.replace("{n}", String(n))))
    .child(iconButton("code-change-prev", "arrow-up", T.changePrev, (_e, cx) => tab.stepChange(-1, cx), tk))
    .child(iconButton("code-change-next", "arrow-down", T.changeNext, (_e, cx) => tab.stepChange(1, cx), tk));
}

export function placeChange(lineTop, area, height) {
  const width = Math.min(CHANGES.popup, area.width - 2 * CHANGES.edge);
  const below = lineTop + CHANGES.line + CHANGES.gap;
  const y = below + height <= area.height - CHANGES.edge ? below : Math.max(CHANGES.edge, lineTop - height - CHANGES.gap);
  return { x: Math.min(CHANGES.gutter, area.width - width - CHANGES.edge), y, width };
}

export function placeBeside(top, popup, height, area) {
  const below = top + popup + CHANGES.gap, above = top - CHANGES.gap - height, lowest = area.height - CHANGES.edge - height;
  if (below <= lowest) return below;
  return above >= CHANGES.edge ? above : lowest;
}

function toolbar(tab, tk) {
  const T = tk.text, at = tab.change.at, n = tab.changes.length;
  return div().flex().h(tk.size.dense + 8).flex_none().px(6).gap(2).items_center()
    .border_b_1().border_color(tk.color.lineSoft ?? tk.color.line)
    .child(iconButton("code-change-up", "arrow-up", T.changePrev, (_e, cx) => tab.stepChange(-1, cx), tk))
    .child(iconButton("code-change-down", "arrow-down", T.changeNext, (_e, cx) => tab.stepChange(1, cx), tk))
    .when(!tab.changes[at].whole, (el) => el.child(iconButton("code-change-undo", "undo", T.changeRollback, (_e, cx) => tab.rollbackChange(cx), tk)))
    .child(div().id("code-change-diff").h(CHANGES.button).px(8).ml(4).flex().items_center().rounded(tk.size.r).cursor_pointer()
      .text_size(12).text_color(tk.color.fg2).hover((s) => s.bg(tk.color.raise).text_color(tk.color.fg))
      .on_click((_e, cx) => tab.showDiff(cx)).child(T.changeDiff))
    .child(div().flex_1())
    .child(div().px(6).text_size(11).text_color(tk.color.fg3).child(T.changeOf.replace("{at}", String(at + 1)).replace("{n}", String(n))));
}

function oldLines(change, tk) {
  const c = tk.color, T = tk.text;
  if (change.kind === "added") return div().px(12).py(8).text_size(12).text_color(c.fg3).child(T.changeAdded);
  return div().flex().flex_col().py(4).font_family(MONO).text_size(12).text_color(c.fg)
    .children(change.old.map((line, i) => div().id(`code-change-old-${i}`).h(CHANGES.line).px(12).flex().items_center()
      .whitespace_nowrap().overflow_hidden().when(Boolean(tk.tint?.del), (x) => x.bg(tk.tint.del)).child(line || " ")));
}

export function changePopup(tab, tk) {
  const change = tab.changes?.[tab.change?.at];
  if (!change) return null;
  const c = tk.color, P = tab.change;
  return div().id("code-change").absolute().top(P.y).left(P.x).w(P.width).flex().flex_col()
    .rounded(tk.size.rBox).border_1().border_color(c.line).bg(c.panel).overflow_hidden()
    .on_mouse_down_out((_e, cx) => tab.closeChange(cx))
    .child(toolbar(tab, tk))
    .child(oldLines(change, tk));
}
