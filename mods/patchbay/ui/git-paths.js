import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea } from "gpui-base";
import { icon } from "./icons.js";
import { checkbox, button } from "./controls.js";

const MENU_W = 264;
const TEXT_W = 420;
const TEXT_H = 72;
const TREE = Object.freeze({ width: 440, height: 460, indent: 16 });
const PAD = 8;
const FOLD_ICON = 12;
const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };

const frame = (id, width, tk) => v_flex().id(id).w(width).rounded(tk.size.r).bg(tk.color.panel)
  .border_1().border_color(tk.color.line).overflow_hidden();

function item(id, label, onClick, tk) {
  return h_flex().id(id).h(tk.size.dense).px(PAD).items_center().rounded(tk.size.r).cursor_pointer()
    .hover((x) => x.bg(tk.color.raise)).on_click(stop(onClick))
    .child(div().truncate().text_size(12).text_color(tk.color.fg).child(label));
}

const hint = (text, tk) => div().px(PAD + 4).py(PAD).border_t_1().border_color(tk.color.line).bg(tk.color.side)
  .whitespace_normal().text_size(12).line_height("16px").text_color(tk.color.fg3).child(text);

export function pathsMenu(m, tk, t, h) {
  return frame("pb-git-paths-menu", MENU_W, tk)
    .child(v_flex().p(4)
      .child(item("pb-git-paths-select", t("git.paths.select"), (cx) => h.pathsOpen("text", cx), tk))
      .child(item("pb-git-paths-tree", t("git.paths.tree"), (cx) => h.pathsOpen("tree", cx), tk)))
    .child(hint(t("git.paths.clear"), tk));
}

export function pathsText(m, tk, t) {
  return frame("pb-git-paths-text", TEXT_W, tk)
    .child(div().h(TEXT_H).p(PAD).child(Textarea.new(m.pathsText).w_full().text_size(13).text_color(tk.color.fg)))
    .child(hint(t("git.paths.hint"), tk));
}

function fold(r, tk, h) {
  const box = h_flex().size(tk.size.icon).flex_none().items_center().justify_center();
  if (!r.folder) return box;
  return box.id(`pb-git-tree-fold-${r.path}`).cursor_pointer().on_click(stop((cx) => h.treeFold(r.path, cx)))
    .child(icon(r.open ? "chevron-down" : "chevron-right", tk.color.fg3, tk).size(FOLD_ICON));
}

function treeRow(r, tk, h) {
  return h_flex().id(`pb-git-tree-${r.path}`).h(tk.size.dense).flex_none().pl(PAD + r.depth * TREE.indent).pr(PAD).gap(6)
    .items_center().rounded(tk.size.r).cursor_pointer().hover((x) => x.bg(tk.color.raise))
    .on_click(stop((cx) => h.treeCheck(r.path, r.check !== true, cx)))
    .child(fold(r, tk, h))
    .child(checkbox(`pb-git-tree-check-${r.path}`, r.check, (on, _e, cx) => h.treeCheck(r.path, on, cx), tk))
    .child(icon(r.folder ? "folder" : "file", tk.color.fg3, tk))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg).child(r.name));
}

export function pathsTree(m, tk, t, h) {
  const c = tk.color, T = m.pathTree;
  return div().id("pb-git-tree-layer").absolute().inset_0().flex().items_center().justify_center()
    .on_click(stop((cx) => h.treeClose(cx)))
    .child(frame("pb-git-tree", TREE.width, tk).h(TREE.height).rounded(tk.size.rBox).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().h(tk.size.head).flex_none().px(PAD * 2).items_center().border_b_1().border_color(c.line)
        .child(div().flex_1().text_size(14).font_weight(600).child(t("git.paths.title"))))
      .child(v_flex().id("pb-git-tree-rows").flex_1().min_h(0).p(PAD).overflow_y_scroll()
        .children(T.rows.map((r) => treeRow(r, tk, h))))
      .child(h_flex().flex_none().p(PAD * 1.5).gap(PAD).justify_end().border_t_1().border_color(c.line)
        .child(button("pb-git-tree-cancel", t("git.paths.cancel"), { ghost: true, onClick: (_e, cx) => h.treeClose(cx) }, tk))
        .child(button("pb-git-tree-ok", t("git.paths.ok"), { primary: true, enabled: T.changed, onClick: (_e, cx) => h.treeApply(cx) }, tk))));
}
