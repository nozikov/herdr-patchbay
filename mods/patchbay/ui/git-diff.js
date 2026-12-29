import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar, Popup } from "gpui-base";
import { icon } from "./icons.js";
import { iconButton, segmented } from "./controls.js";
import { fileRow } from "./git-side.js";
import { rowKind, wordSpan } from "../lib/git-diff.js";

const LINE = 20;
const GUTTER = 52;
const TEXT_PX = 12;
const SEP_H = 16;
const LIST_W = 320;
const LIST_MAX = 360;
const SMALL_ICON = 12;
const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };

const sep = (tk) => div().w(1).h(SEP_H).flex_none().mx(4).bg(tk.color.line);
const tool = (id, name, opts, tk) => iconButton(`pb-diff-${id}`, name, opts, tk);

function fileMenu(m, tk, t, h) {
  const c = tk.color, open = Boolean(m.filesOpen);
  const trigger = h_flex().id("pb-diff-files").flex_none().h(tk.size.dense).px(6).gap(2).items_center().rounded(tk.size.r).cursor_pointer()
    .text_size(12).font_weight(500).text_color(c.acc).when(open, (x) => x.bg(c.raise)).when(!open, (x) => x.hover((s) => s.bg(c.raise)))
    .on_click(stop((cx) => h.filesMenu(cx)))
    .child(t("git.fileOf", { i: m.file.index, n: m.file.count }))
    .child(icon("chevron-down", c.fg3, tk).size(SMALL_ICON));
  return Popup.new("pb-diff-files-popup", trigger).anchor("top_left")
    .when(open && Boolean(m.files?.length), (x) => x.content(v_flex().id("pb-diff-files-list").w(LIST_W).max_h(LIST_MAX).overflow_y_scroll().p(4)
      .rounded(tk.size.r).bg(c.panel).border_1().border_color(c.line).children(m.files.map((f) => fileRow(f, m.file.path, tk, t, h)))));
}

function fileStep(m, tk, t, h) {
  return h_flex().flex_none().gap(2).items_center()
    .child(tool("prev-file", "chevron-left", { tip: t("git.prevFile"), onClick: (_e, cx) => h.fileStep(-1, cx), enabled: m.file.index > 1 }, tk))
    .child(fileMenu(m, tk, t, h))
    .child(tool("next-file", "chevron-right", { tip: t("git.nextFile"), onClick: (_e, cx) => h.fileStep(1, cx), enabled: m.file.index < m.file.count }, tk));
}

function toolbar(m, tk, t, h, inside) {
  const c = tk.color, B = tk.board;
  return h_flex().h(inside ? tk.size.head : B.head).flex_none().px(inside ? TEXT_PX : B.pad).gap(2).items_center()
    .child(tool("prev", "arrow-up", { tip: t("git.prevChange"), onClick: (_e, cx) => h.change(-1, cx) }, tk))
    .child(tool("next", "arrow-down", { tip: t("git.nextChange"), onClick: (_e, cx) => h.change(1, cx) }, tk))
    .child(sep(tk))
    .child(tool("edit", "pencil", { tip: t("git.edit"), onClick: (_e, cx) => h.edit(cx) }, tk))
    .child(sep(tk))
    .child(fileStep(m, tk, t, h))
    .child(div().flex_1().min_w(0))
    .child(div().flex_none().mr(B.gap).text_size(12).text_color(c.fg2).child(t("git.changes", { n: m.changes })))
    .child(segmented("pb-diff-mode", [["split", t("git.split")], ["unified", t("git.unified")]], m.mode, (v, _e, cx) => h.mode(v, cx), tk))
    .child(div().w(B.gap).flex_none())
    .child(tool("settings", "gear", { tip: t("git.diffSettings"), onClick: (_e, cx) => h.settings(cx) }, tk))
    .child(inside
      ? tool("x", "x", { tip: t("git.closeDiff"), onClick: (_e, cx) => h.closeDiff(cx) }, tk)
      : div().id("pb-diff-x").flex().flex_none().ml(B.gap).cursor_pointer().child(icon("x", c.fg3, tk)).on_click(stop((cx) => h.close(cx))));
}

function sideHead(rev, path, tk) {
  const c = tk.color;
  return h_flex().flex_1().min_w(0).h_full().px(TEXT_PX).gap(6).items_center()
    .child(icon("lock", c.fg3, tk))
    .child(div().flex_none().font_family(tk.font.mono).text_size(12).text_color(c.fg2).child(rev))
    .when(Boolean(path), (x) => x.child(div().min_w(0).truncate().text_size(12).text_color(c.fg3).child(path)));
}

const FILL = { add: (tk) => tk.tint.diffAdd, mod: (tk) => tk.tint.diffMod, gone: (tk) => tk.tint.diffGone };
const WORD = { add: (tk) => tk.tint.diffAddWord, mod: (tk) => tk.tint.diffModWord };

function lineText(text, span, kind, tk) {
  const box = div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_color(tk.color.fg);
  if (!span || span[0] >= span[1] || !WORD[kind]) return box.child(text);
  const part = (a, b) => div().flex_none().child(text.slice(a, b));
  return box.flex().child(part(0, span[0])).child(part(span[0], span[1]).bg(WORD[kind](tk)).rounded(2)).child(part(span[1], text.length));
}

function cell(s, r, side, tk) {
  const c = tk.color;
  const box = h_flex().relative().flex_1().min_w(0).h(LINE).items_center().font_family(tk.font.mono).text_size(12)
    .when(Boolean(FILL[r.kind]), (x) => x.bg(FILL[r.kind](tk)));
  if (r.active) box.child(changeMark(tk));
  if (!s) return box;
  return box
    .child(div().w(GUTTER).flex_none().pr(TEXT_PX).flex().justify_end().text_size(11).text_color(c.fg3).child(String(s.n)))
    .child(lineText(s.text, r.word?.[side], r.kind, tk));
}

const row = (r, tk) => h_flex().w_full().h(LINE).flex_none().child(cell(r.left, r, "left", tk))
  .child(div().w(1).h_full().flex_none().bg(tk.color.line)).child(cell(r.right, r, "right", tk));

const changeMark = (tk) => div().absolute().left(0).top(0).w(2).h_full().bg(tk.color.acc);

const gap = (n, tk, t) => h_flex().w_full().h(LINE).flex_none().justify_center().items_center().bg(tk.color.raise)
  .text_size(11).text_color(tk.color.fg3).child(t("git.unchanged", { n }));

function unifiedEntries(r) {
  const left = r.left, right = r.right;
  return left?.kind === "same" ? [{ left, right, text: right ?? left }]
    : [left && { left, text: left, side: "left" }, right && { right, text: right, side: "right" }].filter(Boolean);
}

function marked(r) {
  const kind = rowKind(r);
  return kind === "mod" ? { ...r, kind, word: wordSpan(r.left.text, r.right.text) } : { ...r, kind };
}

function flatDiffRows(blocks, mode) {
  let change = -1, changing = false;
  return blocks.flatMap((block) => {
    if (block.gap) { changing = false; return [{ gap: block.gap }]; }
    return block.rows.flatMap((r) => {
      const changed = r.left?.kind === "del" || r.right?.kind === "add";
      const first = changed && !changing;
      if (first) change++;
      changing = changed;
      const m = marked(r);
      const entries = mode === "unified" ? unifiedEntries(r).map((e) => ({ ...e, kind: m.kind, word: m.word })) : [m];
      return entries.map((entry, i) => ({ ...entry, change: first && i === 0 ? change : null }));
    });
  });
}

export function diffRowIndex(blocks, changeIndex, mode = "split") {
  return Math.max(0, flatDiffRows(blocks, mode).findIndex((r) => r.change === changeIndex));
}

function unifiedRow(entry, tk) {
  return h_flex().relative().w_full().h(LINE).flex_none().items_center().font_family(tk.font.mono)
    .when(Boolean(FILL[entry.kind]), (x) => x.bg(FILL[entry.kind](tk)))
    .children([entry.left, entry.right].map((side) => div().w(GUTTER).flex_none().pr(TEXT_PX)
      .flex().justify_end().text_size(11).text_color(tk.color.fg3).child(side ? String(side.n) : "")))
    .child(lineText(entry.text.text, entry.word?.[entry.side], entry.kind, tk).text_size(12))
    .when(entry.active, (x) => x.child(changeMark(tk)));
}

function diffBody(m, tk, t) {
  if (m.binary) return div().flex_1().p(TEXT_PX).text_size(12).text_color(tk.color.fg3).child(t("git.binary"));
  const rows = flatDiffRows(m.blocks, m.mode);
  const draw = (r) => {
    if (r.gap) return gap(r.gap, tk, t);
    const active = r.change != null && r.change === m.at;
    return m.mode === "unified" ? unifiedRow({ ...r, active }, tk) : row({ ...r, active }, tk);
  };
  return div().relative().flex_1().min_h(0).overflow_hidden()
    .child(v_virtual_list("pb-git-diff-rows", rows.length, LINE, (i) => String(i),
      (range) => rows.slice(range.start, range.end).map(draw))
      .when(Boolean(m.scroll), (x) => x.track_scroll(m.scroll)).size_full())
    .child(Scrollbar.vertical("pb-git-diff-rows").absolute().inset_0());
}

function sides(m, tk, t) {
  const c = tk.color;
  return v_flex().flex_1().min_w(0).h_full().min_h(0)
    .child(h_flex().h(tk.size.row).flex_none().border_b_1().border_color(c.line)
      .child(sideHead(m.left, m.file.path, tk))
      .child(div().w(1).h_full().flex_none().bg(c.line))
      .child(sideHead(m.right, null, tk)))
    .child(diffBody(m, tk, t));
}

export function diffPanel(m, tk, t, h, inside = false) {
  return v_flex().size_full().min_h(0)
    .child(toolbar(m, tk, t, h, inside))
    .child(div().flex_1().min_h(0).flex().border_t_1().border_color(tk.color.line).child(sides(m, tk, t)));
}
