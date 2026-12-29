import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { formatAge } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { searchField } from "./controls.js";

const INDENT = 16;
const EDGE = 8;
const COLUMN_GAP = 6;
const MESSAGE_MAX = 220;
const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };

const FOLD_ICON = 12;
const fold = (open, tk) => h_flex().size(tk.size.icon).flex_none().items_center().justify_center()
  .child(icon(open ? "chevron-down" : "chevron-right", tk.color.fg3, tk).size(FOLD_ICON));

function treeRow(id, depth, tk, { on = false, onClick } = {}) {
  const c = tk.color;
  return h_flex().id(id).h(tk.size.dense).flex_none().pl(EDGE + depth * INDENT).pr(EDGE).gap(COLUMN_GAP).items_center()
    .rounded(tk.size.r).text_size(12).cursor_pointer()
    .when(on, (x) => x.bg(c.sel)).when(!on, (x) => x.hover((s) => s.bg(c.raise)))
    .when(Boolean(onClick), (x) => x.on_click(stop(onClick)));
}

function groupRow(key, label, open, tk, h) {
  return treeRow(`pb-git-group-${key}`, 0, tk, { onClick: (cx) => h.fold(key, cx) })
    .child(fold(open, tk)).child(div().truncate().text_color(tk.color.fg).font_weight(500).child(label));
}

function branchRow(b, m, tk, h) {
  const c = tk.color;
  const on = m.refs.picked === b.name;
  return treeRow(`pb-git-ref-${b.name}`, 1, tk, { on, onClick: (cx) => h.ref(b.name, cx) })
    .child(icon("branch", b.current ? c.acc : c.fg3, tk))
    .child(div().flex_1().min_w(0).truncate().text_color(c.fg).when(b.current, (x) => x.font_weight(600)).child(b.name))
    .when(b.ahead != null, (x) => x.child(div().flex_none().font_family(tk.font.mono).text_size(11).text_color(c.fg3).child(b.ahead)));
}

export function refsColumn(m, tk, t, h, width) {
  const R = m.refs;
  const open = R.open ?? {};
  const local = open.local ? R.local.map((b) => branchRow(b, m, tk, h)) : [];
  return v_flex().w(width).h_full().flex_none().p(EDGE).gap(EDGE).border_r_1().border_color(tk.color.line)
    .child(searchField("pb-git-find-ref", m.refInput, { width: width - 2 * EDGE }, tk))
    .child(v_flex().min_h(0).overflow_hidden()
      .child(treeRow("pb-git-head", 0, tk, { on: R.picked === "HEAD", onClick: (cx) => h.ref("HEAD", cx) })
        .child(div().w(tk.size.icon).flex_none()).child(div().truncate().text_color(tk.color.fg).child(t("git.head"))))
      .child(groupRow("local", t("git.local"), Boolean(open.local), tk, h))
      .children(local)
      .child(groupRow("remote", t("git.remote"), Boolean(open.remote), tk, h))
      .children(open.remote ? (R.remote ?? []).map((name) => branchRow({ name }, m, tk, h)) : [])
      .child(groupRow("tags", t("git.tags"), Boolean(open.tags), tk, h))
      .children(open.tags ? (R.tags ?? []).map((name) => branchRow({ name }, m, tk, h)) : []));
}

const CHANGE = { mod: "unread", ren: "unread", add: "done", del: "wait" };

export function fileRow(f, picked, tk, t, h) {
  const c = tk.color;
  const folder = f.kind === "folder";
  return treeRow(`pb-git-file-${f.path}`, f.depth, tk, { on: f.path === picked, onClick: folder ? null : (cx) => h.file(f.path, cx) })
    .child(folder ? fold(true, tk) : div().w(tk.size.icon).flex_none())
    .child(icon(folder ? "folder" : "file", c.fg3, tk))
    .child(div().flex_none().max_w_full().truncate().text_color(folder ? c.fg : c[CHANGE[f.change] ?? "fg"]).child(f.name))
    .when(folder, (x) => x.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(c.fg3).child(t("git.files", { n: f.count }))));
}

function refLine(names, tk) {
  const c = tk.color;
  return h_flex().gap(COLUMN_GAP).items_center().flex_wrap().text_size(12).text_color(c.fg2)
    .children(names.map((n) => h_flex().max_w_full().min_w(0).gap(4).items_center().child(icon("branch", c.fg3, tk)).child(div().min_w(0).truncate().child(n))));
}

function message(d, m, tk) {
  const c = tk.color;
  return v_flex().id("pb-git-message").flex_none().max_h(MESSAGE_MAX).overflow_y_scroll().p(EDGE * 2).gap(EDGE).border_t_1().border_color(c.line)
    .child(div().font_family(tk.font.mono).text_size(12).line_height("18px").font_weight(600).text_color(c.fg)
      .whitespace_normal().child(d.subject))
    .when(Boolean(d.body), (x) => x.child(div().font_family(tk.font.mono).text_size(12).line_height("18px")
      .text_color(c.fg2).whitespace_normal().child(d.body)))
    .child(h_flex().gap(COLUMN_GAP).items_center().text_size(12).text_color(c.fg2)
      .child(div().flex_none().font_family(tk.font.mono).text_size(11).text_color(c.fg3).child(d.hash))
      .child(div().truncate().child(d.author))
      .child(div().flex_none().text_color(c.fg3).child(formatAge(m.lang, Math.max(0, m.now - d.at)))))
    .when(d.branches.length > 0, (x) => x.child(refLine(d.branches, tk)));
}

export function detailColumn(m, tk, t, h, width) {
  const d = m.detail;
  const column = v_flex().w(width).h_full().flex_none().border_l_1().border_color(tk.color.line);
  if (!d) return column;
  return column
    .child(v_flex().id("pb-git-files").flex_1().min_h(0).overflow_y_scroll().p(EDGE).children(d.files.map((f) => fileRow(f, d.picked, tk, t, h))))
    .child(message(d, m, tk));
}
