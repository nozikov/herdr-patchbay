import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { formatAge } from "../lib/i18n.js";
import { ideaGroups, ideaNote } from "../lib/ideas.js";
import { queryOf } from "../lib/ideas-places.js";
import { snippetOf } from "../lib/history.js";
import { icon } from "./icons.js";
import { signal } from "./signal.js";
import { worldMark, groupHead } from "./kit.js";
import { checkbox } from "./controls.js";
import { hitLine, projectChip } from "./history.js";
import { quietOnBlock, BLOCK_EDGE, NAMES_FROM, ROW_PX } from "./history-preview.js";

const TITLE_LINE = 20;
const SECOND_LINE = 18;
const ROW_TOP = 4;
const WORDS_MAX = 160;
const STATE_COLOR = new Map([["waiting", "wait"], ["working", "run"], ["done", "done"]]);

export const stateColor = (r, c) => c[STATE_COLOR.get(r.work.state) ?? "fg3"];
export const stateWord = (r, t) => t(`ideas.note.${ideaNote(r.work.state)}`);
export const ageOf = (m, r) => formatAge(m.lang, Math.max(0, m.now - r.at));

const iconCell = (tk) => h_flex().size(tk.size.icon).flex_none().items_center().justify_center();
export const worldCell = (r, tk) => iconCell(tk).child(r.hue == null ? div().size(tk.size.led) : worldMark(r.hue, tk, r.pic));
export const ideaMark = (r, tk) => (r.work ? signal(r.work.state, tk, r.work.glyph, r.id) : worldCell(r, tk));

export const LIST_SIZES = (tk) => ({ head: tk.board.colHead, row: tk.size.row2 });

export function ideaTop({ rest }, i, tk) {
  const { head, row } = LIST_SIZES(tk);
  const heads = (rest.length ? 1 : 0) + (i >= rest.length ? 1 : 0);
  return heads * head + i * row;
}

function captureField(v) {
  const { m, ui, tk, c, t } = v;
  return h_flex().id("pb-ideas-new").h(tk.size.head).flex_none().px(ROW_PX).gap(8).items_center().rounded(tk.size.r).bg(c.raise)
    .border_1().border_color(ui.finding || ui.editing || ui.picking ? c.raise : c.acc)
    .on_click((_e, cx) => { cx.stop_propagation(); v.h.write(cx); })
    .child(icon("plus", c.fg3, tk))
    .child(Input.new(ui.input).flex_1().min_w(0).text_size(13).text_color(c.fg))
    .when(Boolean(m.target), (x) => x.child(div().max_w(160).flex_none().truncate().text_size(12).text_color(c.fg3).child(t("ideas.in", { project: m.target }))));
}

function markCell(r, v) {
  const on = Boolean(v.ui.marked?.some((x) => x.id === r.id));
  return h_flex().id(`pb-idea-mark-${r.id}`).h(TITLE_LINE).flex_none().items_center().cursor_pointer().tooltip(v.t("ideas.mark"))
    .on_click((_e, cx) => { cx.stop_propagation(); v.h.mark(r.id, cx); })
    .child(v.ui.marked ? iconCell(v.tk).child(checkbox(`pb-idea-box-${r.id}`, on, (_on, _e, cx) => v.h.mark(r.id, cx), v.tk)) : ideaMark(r, v.tk));
}

function firstLine(r, v, look) {
  const { tk, c } = v;
  return h_flex().h(TITLE_LINE).gap(6).items_center()
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(look.on ? 600 : 500).text_color(c.fg).child(r.title))
    .when(r.byCoordinator, (x) => x.child(icon("coordinator", look.soft, tk).size(tk.size.glyph)))
    .child(div().flex_none().text_size(11).text_color(r.work ? stateColor(r, c) : look.soft).child(r.work ? stateWord(r, v.t) : ageOf(v.m, r)));
}

const wordsOf = (r) => r.body.slice(0, WORDS_MAX).replaceAll(/[*`#]/g, "").replaceAll(/\s+/g, " ").trim();

function secondLine(r, v, look) {
  const hit = v.m.query ? snippetOf(r.body, queryOf(v.m.query)) : null;
  return h_flex().h(SECOND_LINE).gap(6).items_center()
    .when(!v.m.oneProject, (x) => x.child(projectChip({ ...r, projectName: r.project }, v.tk, v.t("ideas.project.none"))))
    .child(div().flex_1().min_w(0).child(hitLine({ hit, lastWords: wordsOf(r) }, v.m.query, look.soft, v.tk)));
}

function rowFill(r, v) {
  const { ui, c } = v;
  if (ui.marked) return ui.marked.some((x) => x.id === r.id) ? c.sel : null;
  return r.id === v.cur?.id ? c.sel : null;
}

function ideaRow(r, place, v) {
  const { tk, c } = v, radius = tk.size.rBox;
  const fill = rowFill(r, v), atCursor = Boolean(v.ui.marked) && r.id === v.cur?.id;
  const look = { on: Boolean(fill), soft: fill ? c.fg2 : quietOnBlock(tk) };
  return h_flex().id(`pb-idea-${r.id}`).relative().h(tk.size.row2).flex_none().mx(BLOCK_EDGE).px(ROW_PX).pt(ROW_TOP).gap(8).items_start().cursor_pointer()
    .bg(fill ?? (atCursor ? c.raise : c.block ?? c.panel)).when(!fill, (x) => x.hover((s) => s.bg(c.raise)))
    .when(place.first, (x) => x.rounded_t(radius)).when(place.last, (x) => x.rounded_b(radius))
    .on_click((e, cx) => v.h.click(r.id, e?.modifiers ?? {}, cx))
    .when(!place.first, (x) => x.child(div().absolute().top_0().left(NAMES_FROM).right_0().h(1).bg(c.line)))
    .child(markCell(r, v))
    .child(v_flex().flex_1().min_w(0).child(firstLine(r, v, look)).child(secondLine(r, v, look)));
}

const groupLine = (title, count, tk) => h_flex().h(tk.board.colHead).flex_none().px(BLOCK_EDGE + ROW_PX).items_center().child(groupHead(title, { count }, tk));
const rowsOf = (rows, v) => rows.map((r, i) => ideaRow(r, { first: i === 0, last: i === rows.length - 1 }, v));

function nothing(v) {
  const { m, tk, t } = v;
  const words = m.query ? t("history.nothing", { q: m.query }) : t(m.total ? "ideas.none.here" : "ideas.empty");
  return h_flex().h(tk.size.row).flex_none().px(BLOCK_EDGE + ROW_PX).items_center().text_size(12).text_color(v.c.fg3).child(div().truncate().child(words));
}

function scrolled(v) {
  const { rest, work } = ideaGroups(v.m.rows);
  return v_flex().id("pb-ideas-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(v.ui.scroll)
    .children([...(rest.length ? [groupLine(v.t(v.m.query ? "ideas.found" : "ideas.rest"), rest.length, v.tk), ...rowsOf(rest, v)] : []),
      ...(work.length ? [groupLine(v.t("ideas.work"), work.length, v.tk), ...rowsOf(work, v)] : [])]);
}

export function ideasList(v, above) {
  const width = v.sizes.list;
  return v_flex().h_full().min_h(0).when(width != null, (x) => x.w(width).flex_none()).when(width == null, (x) => x.flex_1().min_w(0))
    .child(v_flex().flex_none().px(BLOCK_EDGE).pb(ROW_TOP).gap(8).children(above ? [above] : []).child(captureField(v)))
    .child(v.m.rows.length ? scrolled(v) : nothing(v));
}
