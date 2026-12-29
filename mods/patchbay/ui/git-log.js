import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar, Popup } from "gpui-base";
import { formatAge } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { searchField, menuButton, iconButton } from "./controls.js";
import { graphCell } from "./git-graph.js";
import { refsColumn, detailColumn } from "./git-side.js";
import { gitMenu } from "./git-menu.js";
import { diffPanel } from "./git-diff.js";
import { pathsMenu, pathsText, pathsTree } from "./git-paths.js";
import { pathsLabel } from "../lib/git-paths.js";

const W = Object.freeze({ subject: 120, refs: 232, detail: 320, find: 260, author: 132, age: 72 });
const ROW_PX = 8;
const SPLIT_GRIP = 5;
const CHIP_MAX = 140;
const GRAPH_MAX = 168;
const FILTERS = ["branch", "user", "date", "paths"];
const TOOLS = [["refresh", "refresh"], ["cherry", "cherryPick"], ["eye", "view"]];
const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };

function findField(m, tk, t, h) {
  const flags = m.flags ?? {};
  const toggle = (key, label) => ({ key, label, on: Boolean(flags[key]), tip: t(`git.${key}`),
    onToggle: (on, _e, cx) => h.flag(key, on, cx) });
  return searchField("pb-git-find", m.findInput, { width: W.find, onClear: (_e, cx) => h.clear(cx),
    toggles: [toggle("regex", ".*"), toggle("case", "Cc")] }, tk);
}

function popupOf(key, m, tk, t, h) {
  if (key !== "paths") return m.menu === key ? gitMenu(m, tk, h) : null;
  if (m.menu === "paths") return pathsMenu(m, tk, t, h);
  return m.menu === "paths-text" ? pathsText(m, tk, t) : null;
}

const anchored = (el, key, { m, tk, t, h }) => {
  const content = popupOf(key, m, tk, t, h);
  return Popup.new(`pb-git-popup-${key}`, el).anchor("top_left").when(Boolean(content), (x) => x.content(content));
};

const filterValue = (key, m) => (key === "paths" ? pathsLabel(m.paths) : m.filters?.[key] ?? null);

const filter = (key, m, tk, t, h) => anchored(menuButton(`pb-git-filter-${key}`, t(`git.${key}`),
  { value: filterValue(key, m), open: m.menu === key || m.menu === `${key}-text`, onClick: (_e, cx) => h.filter(key, cx) }, tk), key, { m, tk, t, h });

const tool = ([name, key], m, tk, t, h) => anchored(iconButton(`pb-git-${key}`, name,
  { enabled: key !== "cherryPick" || m.canCherryPick, tip: t(`git.${key}`),
    onClick: (_e, cx) => h.tool(key, cx) }, tk), key, { m, tk, t, h });

function head(m, tk, t, h) {
  const c = tk.color, B = tk.board;
  return h_flex().h(B.head).flex_none().px(B.pad).gap(B.gap).items_center()
    .child(div().flex_none().text_size(16).font_weight(600).child(t("git.title")))
    .child(div().flex_none().text_size(12).text_color(c.fg3).child(m.project))
    .child(findField(m, tk, t, h))
    .child(h_flex().flex_none().gap(2).items_center()
      .children(FILTERS.map((k) => filter(k, m, tk, t, h)))
      .child(tool(["sort", "sort"], m, tk, t, h)))
    .child(div().flex_1().min_w(0))
    .child(h_flex().flex_none().gap(2).items_center().children(TOOLS.map((x) => tool(x, m, tk, t, h))))
    .child(div().id("pb-git-x").flex().flex_none().cursor_pointer().child(icon("x", c.fg3, tk)).on_click(stop((cx) => h.close(cx))));
}

const CHIP_LOOK = {
  head: (tk) => ({ fill: tk.tint.halo(tk.color.acc), text: tk.color.acc }),
  local: (tk) => ({ fill: tk.color.raise, text: tk.color.fg2 }),
  remote: (tk) => ({ fill: tk.color.raise, text: tk.color.fg3 }),
  tag: (tk) => ({ fill: tk.tint.add, text: tk.color.done }),
};

function refChip(r, tk) {
  const look = (CHIP_LOOK[r.kind] ?? CHIP_LOOK.local)(tk);
  return h_flex().h(16).max_w(CHIP_MAX).flex_none().px(6).items_center().rounded(4).bg(look.fill)
    .text_size(11).font_weight(500).child(div().truncate().text_color(look.text).child(r.name));
}

function refChips(refs, tk) {
  if (!refs.length) return [];
  const more = refs.length - 1;
  return [refChip(refs[0], tk), ...(more ? [div().flex_none().text_size(11).text_color(tk.color.fg3).child(`+${more}`)] : [])];
}

function commitRow(cm, i, m, tk) {
  const c = tk.color;
  const on = cm.id === m.picked;
  const rowH = tk.size.dense;
  const quiet = cm.merge ? c.fg3 : c.fg;
  return h_flex().id(`pb-git-commit-${cm.id}`).w_full().h(rowH).flex_none().px(ROW_PX).gap(ROW_PX).items_center().cursor_pointer()
    .rounded(tk.size.r).when(on, (x) => x.bg(c.sel)).when(!on, (x) => x.hover((s) => s.bg(c.raise)))
    .child(div().max_w(GRAPH_MAX).flex_none().overflow_hidden().child(graphCell(m.graph.rows[i], m.graph.width, rowH, cm.id === m.head, tk)))
    .child(div().flex_1().min_w(W.subject).truncate().text_size(12).text_color(quiet).font_weight(on ? 600 : 400).child(cm.subject))
    .children(refChips(cm.refs ?? [], tk))
    .child(div().w(W.author).flex_none().truncate().text_size(12).text_color(c.fg2).child(cm.author))
    .child(div().w(W.age).flex_none().truncate().text_size(12).text_color(c.fg3).child(formatAge(m.lang, Math.max(0, m.now - cm.at))));
}

function commitsColumn(m, tk, h) {
  return div().relative().flex_1().min_w(0).h_full().p(ROW_PX / 2).overflow_hidden()
    .child(v_virtual_list("pb-git-commits", m.commits.length, tk.size.dense, (i) => m.commits[i].id,
      (range) => { h.seen(range.end); return m.commits.slice(range.start, range.end)
        .map((cm, k) => commitRow(cm, range.start + k, m, tk)); }).when(Boolean(m.scroll), (x) => x.track_scroll(m.scroll)).size_full()
      .on_item_click((id, cx) => h.pick(id, cx)))
    .child(Scrollbar.vertical("pb-git-commits").absolute().inset_0());
}

function stateLine(m, tk, t) {
  const key = { loading: "loading", norepo: "norepo", ready: "empty" }[m.state] ?? "empty";
  return div().flex_1().p(tk.board.pad).text_size(12)
    .text_color(m.state === "failed" ? tk.color.wait : tk.color.fg3)
    .when(m.state === "failed", (x) => x.font_family(tk.font.mono))
    .child(m.state === "failed" ? m.error : t(`git.${key}`));
}

function logBody(m, tk, t, h) {
  return h_flex().flex_1().min_h(0).border_t_1().border_color(tk.color.line)
    .when(m.show?.refs !== false, (x) => x.child(refsColumn(m, tk, t, h, W.refs)))
    .child(m.state === "ready" && m.commits.length ? commitsColumn(m, tk, h) : stateLine(m, tk, t))
    .when(m.show?.details !== false, (x) => x.child(detailColumn(m, tk, t, h, W.detail)));
}

function withDiff(m, tk, t, h) {
  const c = tk.color;
  return v_flex().flex_1().min_h(0)
    .on_mouse_move((e, cx) => h.splitMove(e, cx)).on_mouse_up("left", (_e, cx) => h.splitEnd(cx))
    .child(div().id("pb-git-diff").flex_grow(m.split ?? 0.5).flex_basis(0).min_h(0).border_t_1().border_color(c.line).child(diffPanel({ ...m.diff, files: m.detail?.files ?? [], filesOpen: m.menu === "files" }, tk, t, h, true)))
    .child(div().id("pb-git-split").h(SPLIT_GRIP).flex_none().cursor_row_resize().border_t_1().border_color(c.line).bg(c.side)
      .on_mouse_down("left", (e, cx) => h.splitStart(e, cx)))
    .child(logBody(m, tk, t, h).flex_grow(1 - (m.split ?? 0.5)).flex_basis(0));
}

export function gitLogView(m, tk, t, h) {
  return v_flex().id("pb-git").size_full().bg(tk.color.panel).text_color(tk.color.fg).font_family(tk.font.ui).text_size(13)
    .when(Boolean(m.handle), (x) => x.track_focus(m.handle)).key_context("pb_git")
    .on_action("pb_git_find", (_e, cx) => h.find(cx)).on_action("pb_git_escape", (_e, cx) => h.escape(cx))
    .on_action("pb_git_paths_clear", (_e, cx) => h.pathsClear(cx)).on_action("pb_git_paths_text", (_e, cx) => h.pathsText(cx))
    .rounded(tk.size.rBox).border_1().border_color(tk.color.line).overflow_hidden()
    .relative().child(head(m, tk, t, h))
    .when(Boolean(m.note), (x) => x.child(div().px(tk.board.pad).text_size(12).text_color(tk.color.fg3).child(m.note)))
    .child(m.diff ? withDiff(m, tk, t, h) : logBody(m, tk, t, h))
    .when(Boolean(m.pathTree), (x) => x.child(pathsTree(m, tk, t, h)));
}
