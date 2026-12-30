import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { icon } from "./icons.js";
import { signal } from "./signal.js";
import { priorityIcon, priorityMarks } from "./priority.js";
import { groupHead, listBlock, worldMark } from "./kit.js";
import { MONO, LINE2, line, meta, more, over } from "./sidebar-rows.js";
import { ROW_GAP, ROW_PAD, foldRow, lineFrom, placePart, quiet, slot } from "./status-parts.js";
import { QUEUE_KEY, placeWords } from "../lib/queue-view.js";

const TOP_LINE = 20;
const NO_PLACE = "!";
const NARROW = 230;

const menuOf = (row) => ({ kind: "queued", id: row.id });

function rankTile(v, row) {
  const { tk, c } = v;
  return h_flex().size(tk.size.tile).flex_none().items_center().justify_center().rounded(tk.size.tileR).bg(c.raise)
    .font_family(MONO).text_size(12).font_weight(600).text_color(row.failed ? c.wait : c.fg2).child(row.failed ? NO_PLACE : String(row.place));
}

const startNow = (v, row) => div().id(`pb-q-now-${row.id}`).size(v.tk.size.icon).flex_none().flex().items_center().justify_center().rounded(3).cursor_pointer()
  .hover((h) => h.bg(v.c.line)).tooltip(v.tr("menu.startNow")).child(icon("play", v.c.fg2, v.tk))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.startNow(row.id, cx); });

const pointed = (v, row) => v.ui.over === `${QUEUE_KEY}${row.id}`;
const pressed = (v, el, row) => over(v, el, `${QUEUE_KEY}${row.id}`)
  .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); v.handlers.menu(menuOf(row), cx); });
const peekOf = (row) => ({ sessionId: `${QUEUE_KEY}${row.id}`, queued: row });

function queueRow(v, row) {
  const { tk, c } = v;
  const right = pointed(v, row) ? [startNow(v, row), more(v, `q-${row.id}`, menuOf(row))] : [priorityIcon(row.priority, tk), meta(v, v.age(row.at), quiet(v))];
  const top = h_flex().h(TOP_LINE).gap(ROW_GAP).items_center().child(div().flex_1().min_w(0).truncate().font_weight(500).text_color(c.fg).child(row.name)).children(right);
  const second = h_flex().h(LINE2).gap(6).items_center().children(row.project ? [placePart(v, row)] : [])
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(row.failed ? c.fg2 : quiet(v)).child(row.note));
  const el = h_flex().id(`pb-q-${row.id}`).h(tk.size.row2).flex_none().px(ROW_PAD).gap(ROW_GAP).items_center().hover((h) => h.bg(c.raise))
    .child(rankTile(v, row)).child(v_flex().flex_1().min_w(0).justify_center().child(top).child(second));
  return pressed(v, el, row).on_mouse_move((e, cx) => v.handlers.peek?.(peekOf(row), e, cx));
}

const worldLine = (v, { world, all }) => line(v, `pb-qw-${world.id}`).child(slot(v, worldMark(world.hue, v.tk, world.pic)))
  .child(h_flex().min_w(0).gap(6).items_center().text_size(13).font_weight(500).text_color(v.c.fg3).child(div().truncate().child(world.name))
    .child(div().font_family(MONO).text_size(11).font_weight(600).child(String(all.length))));

function worldRows(v, list) {
  const rows = list.rows.map((row) => queueRow(v, row));
  const fold = list.rest ? [foldRow(v, { key: list.key, label: v.tr("queue.more"), n: list.rest, open: list.open })] : [];
  return listBlock([...rows, ...fold], { lineFrom: lineFrom(v) }, v.tk);
}

export function queueGroup(v) {
  const queue = v.model.queue;
  if (!queue?.lists.length) return [];
  const { lists, total, room } = queue;
  const isNarrow = v.ui.width != null && v.ui.width < NARROW;
  const words = room && !isNarrow ? { meta: v.tr(`queue.room.${room}`) } : {};
  return [line(v, "pb-sth-queue").child(slot(v)).child(groupHead(v.tr("queue.group"), { count: total, ...words }, v.tk).flex_1()),
    ...lists.flatMap((list) => [...(lists.length > 1 ? [worldLine(v, list)] : []), worldRows(v, list)])];
}

export function queuedInProject(v, projectId) {
  const rows = (v.model.queue?.starts ?? []).filter((row) => row.projectId === projectId);
  return rows.map((row) => pressed(v, line(v, `pb-qp-${row.id}`).hover((h) => h.bg(v.c.raise))
    .child(signal("idle", v.tk, row.glyph, row.id))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(500).text_color(v.c.fg2).child(row.name))
    .children(priorityMarks(row.priority, v.tk))
    .child(pointed(v, row) ? more(v, `q-${row.id}`, menuOf(row)) : meta(v, row.failed ? v.tr("queue.failed") : placeWords(row.place, v.tr))), row)
    .on_mouse_move((e, cx) => { v.handlers.dragMove(null, e, cx); v.handlers.peek?.(peekOf(row), e, cx); }));
}
