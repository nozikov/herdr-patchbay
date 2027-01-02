import { div } from "gpui-kit";
import { v_flex, h_flex, Input, v_virtual_list, Scrollbar } from "gpui-base";
import { formatAge } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { kbd, smallPic } from "./kit.js";
import { segmented } from "./controls.js";
import { historyPreview, sectionHead, quietOnBlock, FIELD_HEIGHT, ROW_PX, BLOCK_EDGE, NAMES_FROM } from "./history-preview.js";

const FIND_WIDTH = 320;
const FIND_KEY = "⌘F";
const LIST_WIDTH = 536;
const HIT_LINE = 18;
const CHIP_MAX = 110;
const PIC_LEFT = 3, PIC_GAP = 4, PIC_ROOM = 14;
const LIST_ID = "pb-history-list";
export const KEY_CONTEXT = "pb_history";
export const FIND_ACTION = "pb_history_find";
export const ESCAPE_ACTION = "pb_history_escape";

export const historyRowHeight = (tk) => tk.size.row2 + HIT_LINE;

const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };
const programOf = (m, agent) => (m.programs ?? []).find((p) => p.key === agent) ?? null;

function findField(m, tk, h) {
  const c = tk.color;
  const typed = Boolean(m.query);
  return h_flex().id("pb-history-find").h(FIELD_HEIGHT).w(FIND_WIDTH).flex_none().px(8).gap(6).items_center()
    .rounded(tk.size.r).bg(c.raise).when(typed, (x) => x.border_1().border_color(c.acc))
    .child(icon("search", c.fg3, tk))
    .child(Input.new(m.input).flex_1().min_w(0).text_size(12).text_color(c.fg))
    .child(typed
      ? div().id("pb-history-clear").flex().flex_none().cursor_pointer().child(icon("x", c.fg3, tk)).on_click(stop((cx) => h.clear(cx)))
      : kbd(FIND_KEY, tk));
}

function head(m, tk, t, h) {
  const c = tk.color, B = tk.board;
  return h_flex().h(B.head).flex_none().px(B.pad).gap(B.gap).items_center()
    .child(div().flex_none().text_size(16).font_weight(600).child(t("history.title")))
    .child(findField(m, tk, h))
    .when(Boolean(m.project), (x) => x.child(segmented("pb-history-scope",
      [["all", t("history.all")], ["one", m.project.name]], m.scope, (v, _e, cx) => h.scope(v, cx), tk)))
    .child(div().flex_1().min_w(0))
    .child(div().id("pb-history-x").flex().flex_none().cursor_pointer().child(icon("x", c.fg3, tk))
      .on_click(stop((cx) => h.close(cx))));
}

export function hitLine(r, query, quiet, tk) {
  if (!query || !r.hit) return div().truncate().text_size(12).text_color(quiet).child(r.lastWords ?? "");
  return h_flex().min_w(0).text_size(12).text_color(quiet).whitespace_nowrap().overflow_hidden()
    .child(div().flex_none().child(r.hit.before))
    .child(div().flex_none().font_weight(600).text_color(tk.color.fg).child(r.hit.match))
    .child(div().flex_1().min_w(0).truncate().child(r.hit.after));
}

function chipLook(r, tk) {
  if (r.projectId == null || r.hue == null) return { fill: tk.color.raise, text: tk.color.fg2 };
  const hue = tk.channel(r.hue);
  return { fill: tk.tint.halo(hue), text: hue };
}

export function projectChip(r, tk, none) {
  const look = chipLook(r, tk);
  return h_flex().h(16).max_w(CHIP_MAX).flex_none().px(6).items_center().rounded(4).bg(look.fill)
    .text_size(11).font_weight(500).when(Boolean(r.pic), (x) => x.max_w(CHIP_MAX + PIC_ROOM).pl(PIC_LEFT).gap(PIC_GAP).child(smallPic(r.pic)))
    .child(div().truncate().text_color(look.text)
      .child(r.projectId == null ? none : r.projectName ?? r.projectId));
}

function placeLine(r, m, quiet, tk, t) {
  return h_flex().h(16).gap(6).items_center()
    .when(m.scope === "all", (x) => x.child(projectChip(r, tk, t("sidebar.other"))))
    .when(Boolean(r.task), (x) => x.child(div().flex_none().font_family(tk.font.mono).text_size(11).font_weight(500)
      .text_color(tk.color.fg2).child(r.task)))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(quiet)
      .child(r.count == null ? "" : t("history.messages", { n: r.count })));
}

function resultRow(r, m, place, tk, t) {
  const c = tk.color;
  const on = r.id === m.picked;
  const quiet = on ? c.fg2 : quietOnBlock(tk);
  const radius = tk.size.rBox;
  return h_flex().id(`pb-history-row-${r.id}`).relative().h(historyRowHeight(tk)).flex_none().px(ROW_PX).gap(8).items_start().cursor_pointer()
    .when(place.first, (x) => x.rounded_t(radius)).when(place.last, (x) => x.rounded_b(radius))
    .when(on, (x) => x.bg(c.sel)).when(!on, (x) => x.hover((s) => s.bg(c.raise)))
    .when(!place.first, (x) => x.child(div().absolute().top_0().left(NAMES_FROM).right_0().h(1).bg(c.line)))
    .child(h_flex().h(20).mt(4).flex_none().items_center().child(signal(r.live?.state ?? "idle", tk, glyphOf(programOf(m, r.agent)), r.id)))
    .child(v_flex().flex_1().min_w(0).pt(4)
      .child(h_flex().h(20).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(on ? 600 : 500).text_color(c.fg).child(r.title))
        .child(div().flex_none().text_size(11).text_color(quiet).child(formatAge(m.lang, Math.max(0, m.now - r.at)))))
      .child(placeLine(r, m, quiet, tk, t))
      .child(h_flex().h(HIT_LINE).items_center().child(hitLine(r, m.query, quiet, tk))));
}

function countOf(m, tk, t) {
  if (m.state === "searching") return { count: t("history.searching") };
  if (m.state === "failed") return { count: t("history.failed"), countColor: tk.color.wait };
  return { count: m.more ? `${m.rows.length}+` : m.rows.length };
}

const listHead = (m, tk, t) => sectionHead(m.query ? t("history.found") : t("history.recent"), countOf(m, tk, t), tk);

function rowsBlock(m, tk, t, h) {
  const rows = m.rows;
  const size = historyRowHeight(tk);
  const draw = (r, i) => resultRow(r, m, { first: i === 0, last: i === rows.length - 1 }, tk, t);
  return div().relative().h(size * rows.length).min_h(0).flex_shrink(1).mx(BLOCK_EDGE).mb(6)
    .rounded(tk.size.rBox).overflow_hidden().bg(tk.color.block ?? tk.color.panel)
    .on_scroll_wheel((_e, cx) => h.wheel(cx))
    .child(v_virtual_list(LIST_ID, rows.length, size, (i) => rows[i].id,
      (range) => { h.seen(range.end); return rows.slice(range.start, range.end).map((r, k) => draw(r, range.start + k)); })
      .when(Boolean(m.scroll), (x) => x.track_scroll(m.scroll)).size_full()
      .on_item_click((id, cx) => h.pick(id, cx)))
    .child(Scrollbar.vertical(LIST_ID).absolute().inset_0());
}

const nothingLine = (m, tk, t) => h_flex().h(tk.size.row).flex_none().px(BLOCK_EDGE + ROW_PX).items_center()
  .text_size(12).text_color(tk.color.fg3).child(div().truncate().child(t("history.nothing", { q: m.query })));

function listSide(m, tk, t, h) {
  return v_flex().w(LIST_WIDTH).flex_none().h_full().min_h(0)
    .child(listHead(m, tk, t))
    .when(m.rows.length > 0, (x) => x.child(rowsBlock(m, tk, t, h)))
    .when(m.rows.length === 0 && Boolean(m.query) && m.state === "idle", (x) => x.child(nothingLine(m, tk, t)));
}

function panes(m, tk, t, h) {
  const B = tk.board;
  const row = m.rows.find((r) => r.id === m.picked) ?? null;
  return h_flex().flex_1().min_h(0).px(B.pad - BLOCK_EDGE - ROW_PX).pb(B.pad).gap(B.gap - BLOCK_EDGE).items_start()
    .child(listSide(m, tk, t, h))
    .when(Boolean(row && m.preview), (x) => x.child(historyPreview(
      { row, preview: m.preview, lang: m.lang, now: m.now, program: programOf(m, row.agent) }, tk, t, h)));
}

export function historyView(m, tk, t, h) {
  const c = tk.color;
  return v_flex().id("pb-history").size_full().overflow_hidden().rounded(tk.size.rBox).border_1().border_color(c.line)
    .bg(c.panel).text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .when(Boolean(m.handle), (x) => x.track_focus(m.handle)).key_context(KEY_CONTEXT)
    .on_action(FIND_ACTION, (_e, cx) => h.find(cx)).on_action(ESCAPE_ACTION, (_e, cx) => h.escape(cx))
    .on_key_down((e, cx) => h.key(e, cx))
    .child(head(m, tk, t, h))
    .child(panes(m, tk, t, h));
}
