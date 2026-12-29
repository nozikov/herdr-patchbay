import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { groupHead, listBlock } from "./kit.js";
import { stop, ROW_PX, BLOCK_EDGE, quietOn, monoText, chipOf, STORY_KEY_W, actRow, keyWidth, queueRow, queueWidths, doneRow, storyRow } from "./epic-rows.js";

const HEAD_GAP = 8;
const GROUPS = [["need", "wait"], ["auto", "run"], ["ready", "fg"]];

const inset = (el) => el.flex_none().px(BLOCK_EDGE + ROW_PX).gap(HEAD_GAP).items_center();

function headLine(title, opts, tk) {
  return inset(h_flex().h(tk.board.colHead)).child(groupHead(title, opts, tk).flex_1());
}

function leftColumn(m, tk, t, h) {
  const c = tk.color;
  const keyW = keyWidth(GROUPS.flatMap(([id]) => m.groups[id]));
  return GROUPS.flatMap(([id, tone]) => {
    const rows = m.groups[id];
    const head = headLine(t(`epic.${id}`), { count: rows.length, countColor: rows.length ? c[tone] : null, dim: !rows.length }, tk);
    const fill = id === "need" ? tk.tint.wait : c.side;
    return rows.length ? [head, listBlock(rows.map((r) => actRow(r, tk, t, h, { on: r.id === m.picked, keyW })), { fill, lineFrom: ROW_PX + tk.size.icon + HEAD_GAP }, tk)] : [head];
  });
}

function groupTitle(name, note, tk, { key = null, status = null } = {}) {
  const story = key != null;
  return inset(h_flex().h(tk.size.row)).when(story, (x) => x.child(monoText(key, tk, { width: STORY_KEY_W })))
    .child(div().flex_1().min_w(0).truncate().text_size(story ? 13 : 12).font_weight(story ? 600 : 500).text_color(story ? tk.color.fg : tk.color.fg2).child(name))
    .child(div().flex_none().text_size(11).text_color(tk.color.fg3).child(note))
    .when(Boolean(status), (x) => x.child(chipOf(status, tk)));
}

function doneGroup(m, open, tk, t, h) {
  if (!m.doneRows.length) return [];
  const toggle = inset(h_flex().id("pb-epic-done").h(tk.board.colHead)).cursor_pointer()
    .on_click(stop((cx) => h.doneToggle(cx)))
    .child(groupHead(t("epic.done"), { count: m.doneRows.length }, tk).flex_1())
    .child(icon(open ? "chevron-down" : "chevron-right", tk.color.fg3, tk));
  return open ? [toggle, listBlock(m.doneRows.map((r) => doneRow(r, tk, h, r.id === m.picked)), { fill: tk.color.side, lineFrom: ROW_PX }, tk)] : [toggle];
}

function queueColumn(m, open, tk, t, h) {
  const q = m.queue;
  const meta = q.top ? t("epic.top", { key: q.top.key, n: q.top.n }) : null;
  const repos = q.repos.flatMap((r) => {
    const title = groupTitle(r.name, t("epic.doneOf", { done: r.done, all: r.all }), tk);
    const widths = queueWidths(r.rows, t);
    return r.rows.length ? [title, listBlock(r.rows.map((x) => queueRow(x, tk, t, h, { on: x.id === m.picked, ...widths })), { fill: tk.color.side, lineFrom: ROW_PX }, tk)] : [title];
  });
  return [headLine(t("epic.queue"), { count: q.count, meta }, tk), ...repos, ...doneGroup(m, open, tk, t, h)];
}

function storiesColumn(m, tk, t, h) {
  const open = m.stories.reduce((n, s) => n + s.rows.length, 0);
  const stories = m.stories.flatMap((s) => {
    const title = groupTitle(s.title, t("epic.doneOf", { done: s.done, all: s.all }), tk, { key: s.key, status: s.status });
    return s.rows.length ? [title, listBlock(s.rows.map((x) => storyRow(x, tk, t, h, x.id === m.picked)), { fill: tk.color.side, lineFrom: ROW_PX }, tk)] : [title];
  });
  return [headLine(t("epic.stories"), { count: open }, tk), ...stories];
}

function column(id, parts) {
  return v_flex().id(id).flex_1().min_w(0).min_h(0).h_full().overflow_y_scrollbar().children(parts);
}

function columns(m, open, tk, t, h) {
  const B = tk.board;
  const right = () => column("pb-epic-right", m.source === "github" ? queueColumn(m, open, tk, t, h) : storiesColumn(m, tk, t, h));
  return h_flex().flex_1().min_h(0).px(B.pad - BLOCK_EDGE - ROW_PX).pb(B.pad).gap(B.gap).items_start()
    .child(column("pb-epic-left", leftColumn(m, tk, t, h)))
    .child(m.pane ? m.pane.flex_1().min_w(0).h_full().mx(BLOCK_EDGE) : right());
}

function quietLine(text, tk) {
  return h_flex().h(tk.size.row).flex_none().px(tk.board.pad).items_center().text_size(12).text_color(quietOn(tk))
    .child(div().min_w(0).truncate().child(text));
}

function partsOf(m, open, tk, t, h) {
  if (!m) return [quietLine(t("epic.loading"), tk)];
  const error = m.error ? [quietLine(m.error, tk)] : [];
  if (!m.loaded) return error.length ? error : [quietLine(t("epic.loading"), tk)];
  if (m.all === 0) return [...error, quietLine(t("epic.noItems"), tk)];
  return [...error, columns(m, open, tk, t, h)];
}

export function epicView(m, tk, t, h, { doneOpen = false, picked = null, pane = null } = {}) {
  return v_flex().id("pb-epic").flex_1().min_h(0).children(partsOf(m && { ...m, picked, pane }, doneOpen, tk, t, h));
}
