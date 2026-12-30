import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { tile, glyphOf } from "./signal.js";
import { unreadDot } from "./unread.js";
import { priorityMarks } from "./priority.js";
import { icon } from "./icons.js";
import { groupHead, listBlock, worldMark, smallPic } from "./kit.js";
import {
  MONO, LINE2, CROSS, STAR, line, starName, none, editingRow, escRename, more, over, nameField, parkedMark, asleepMark, asksPress,
} from "./sidebar-rows.js";
import { groupOf } from "../lib/status-tree.js";
import { finishedUnread } from "../lib/unread.js";
import { dayWord, OWN } from "../lib/status-days.js";

const PLACE_MAX = 110;
const PIC_LEFT = 3;
const PIC_GAP = 4;
const PIC_ROOM = 14;
const CHIP_H = 16;
const CHIP_PX = 6;
const CHIP_RADIUS = 4;
const CHIP_TEXT = 11;
const CHIP_WEIGHT = 500;
const LINE2_GAP = 6;
const ROW_PAD = 8;
const ROW_GAP = 8;
const LIVE_GAP = 4;
const LIVE_PX = 8;
const LIVE_TEXT = 11;
const slot = (v, child) => {
  const el = div().w(v.tk.size.tile).h(v.tk.size.icon).flex_none().flex().items_center().justify_center();
  return child ? el.child(child) : el;
};
export const lineFrom = (v) => ROW_PAD + v.tk.size.tile + ROW_GAP;
const openRow = (v, r) => (_e, cx) => v.handlers.open({ id: r.sessionId, tab: r.tab, state: r.state }, cx);
const menuRow = (v, r) => (_e, cx) => { cx.stop_propagation(); v.handlers.menu({ id: r.sessionId, projectId: r.projectId }, cx); };

function sleepingHead(v, id, n) {
  return line(v, id).child(slot(v)).child(groupHead(v.tr("status.sleeping"), { count: n, dim: true }, v.tk).flex_1());
}

function lineText(v, r) {
  if (r.lineKind === "permission") return v.tr("queue.permission");
  if (r.lineKind === "subagent") return v.tr("queue.subagent");
  return r.line;
}

function statusCross(v, r) {
  return div().id(`pb-x-${r.sessionId}`).flex_none().size(v.tk.size.icon).flex().items_center().justify_center()
    .rounded(3).cursor_pointer().hover((h) => h.bg(v.c.line)).tooltip(v.tr("queue.dismiss"))
    .child(icon("x", v.c.fg2, v.tk).size(CROSS))
    .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.dismiss(r.sessionId, cx); });
}


function chipLook(v, r) {
  if (r.hue == null) return { bg: v.c.raise, text: v.c.fg2 };
  const channel = v.tk.channel(r.hue);
  return { bg: v.tk.tint?.halo?.(channel) ?? `${channel}33`, text: channel };
}

function placePart(v, r) {
  const look = chipLook(v, r);
  const chip = h_flex().flex_none().h(CHIP_H).max_w(PLACE_MAX).px(CHIP_PX).items_center().rounded(CHIP_RADIUS).bg(look.bg);
  return (r.pic ? chip.max_w(PLACE_MAX + PIC_ROOM).pl(PIC_LEFT).gap(PIC_GAP).child(smallPic(r.pic)) : chip)
    .child(div().truncate().text_size(CHIP_TEXT).font_weight(CHIP_WEIGHT).text_color(look.text).child(r.project ?? v.tr("sidebar.other")));
}

const waits = (r) => groupOf(r) === "waiting";
export const quiet = (v) => v.tk.color.blockQuiet ?? v.tk.color.fg3;

function secondLine(v, r, text, chip) {
  const words = (el) => el.text_size(12).text_color(waits(r) ? v.c.fg : quiet(v));
  const isCommand = r.lineKind === "command" && Boolean(r.line);
  const command = () => {
    const [pre, post] = v.tr("queue.allow", { cmd: "\u0000" }).split("\u0000");
    return [pre && words(div().flex_none()).child(pre), words(div().flex_1().min_w(0).truncate().font_family(MONO)).child(r.line),
      post && words(div().flex_none()).child(post)].filter(Boolean);
  };
  return h_flex().id(`pb-st2-${r.sessionId}`).h(LINE2).flex_none().gap(LINE2_GAP).items_center().when(chip, (x) => x.child(placePart(v, r)))
    .when(isCommand, (x) => x.children(command()))
    .when(r.lineKind !== "command" && Boolean(text), (x) => x.child(words(div().flex_1().min_w(0).truncate()).child(text)));
}

function liveLine(v, r) {
  const { tk } = v;
  return h_flex().id(`pb-st3-${r.sessionId}`).h(tk.size.live).flex_none().mt(LIVE_GAP).px(LIVE_PX).items_center().rounded(tk.size.r - 2)
    .bg(v.c.side).child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(LIVE_TEXT).text_color(v.c.fg2).child(r.live));
}

function ageText(v, r) {
  const when = r.state === "working" ? "" : v.age(r.since);
  return when && div().flex_none().text_size(11).text_color(waits(r) ? v.c.wait : quiet(v)).child(when);
}

function rightPart(v, r, ed) {
  const pointed = v.ui.over === `s:${r.sessionId}`;
  const crossed = r.dismissable && (v.ui.hovered === r.sessionId || pointed);
  if (pointed && !ed) return [...(crossed ? [statusCross(v, r)] : []), more(v, `st-${r.sessionId}`, { id: r.sessionId, projectId: r.projectId })];
  if (crossed) return [statusCross(v, r)];
  return [...priorityMarks(r.priority, v.tk), r.parked && parkedMark(v, r.parked, `st-${r.sessionId}`, quiet(v)), r.asleep && asleepMark(v, r.asleep, `st-${r.sessionId}`, quiet(v)), ageText(v, r), finishedUnread(r) && unreadDot(v.tk)].filter(Boolean);
}

const asksPart = (v, r, ed) => (r.asks && !ed ? [asksPress(v, r.coordinates, r.asks, `st-${r.sessionId}`)] : []);

function paintRow(v, r, el, tinted) {
  if (r.shown) return el.bg(v.c.sel);
  return (tinted ? el.bg(v.waitTint) : el).hover((h) => h.bg(v.c.raise));
}

export function statusRow(v, r, group, chip = true) {
  const ed = editingRow(v, "session", r.sessionId);
  const el = statusLine(v, r, chip, ed);
  return ed ? el : paintRow(v, r, el, !chip && group === "waiting");
}

function statusLine(v, r, chip, ed) {
  const { tk } = v;
  const top = h_flex().h(20).gap(ROW_GAP).items_center()
    .child(ed ? nameField(v, ed.state) : starName(v, r, { text: r.name, state: r.state, shown: r.shown || r.state === "done", bright: !r.asleep }))
    .children([...asksPart(v, r, ed), ...rightPart(v, r, ed)]);
  const height = r.live ? tk.size.row2 + tk.size.live + LIVE_GAP : tk.size.row2;
  const el = h_flex().id(`pb-st-${r.sessionId}`).h(height).flex_none().px(ROW_PAD).gap(ROW_GAP).items_center()
    .child(tile(r.state, tk, glyphOf(r.program), r.sessionId))
    .child(v_flex().flex_1().min_w(0).justify_center().child(top).child(secondLine(v, r, lineText(v, r), chip))
      .when(Boolean(r.live), (x) => x.child(liveLine(v, r))))
    .on_mouse_down("right", menuRow(v, r));
  if (ed) return escRename(v, r.shown ? el.bg(v.c.sel) : el);
  return over(v, el, `s:${r.sessionId}`).on_mouse_move((e, cx) => v.handlers.peek?.(r, e, cx)).cursor_pointer().on_click(openRow(v, r));
}

function projectHead(v, g) {
  const meta = g.waitsSince ? v.tr("status.waits", { age: v.age(g.waitsSince) }) : null;
  return line(v, `pb-sth-project-${g.key}`).child(slot(v, worldMark(g.hue, v.tk, g.pic)))
    .child(groupHead(g.project, { count: g.total, meta, metaColor: v.c.wait }, v.tk).flex_1());
}

function foldRow(v, f) {
  const { c, tk } = v;
  return h_flex().id(`pb-fold-${f.key}`).h(tk.size.row).flex_none().px(ROW_PAD).gap(ROW_GAP).items_center().cursor_pointer()
    .hover((h) => h.bg(c.raise))
    .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.toggleFold(f.key, cx); })
    .child(slot(v, icon(f.open ? "chevron-down" : "chevron-right", c.fg3, tk)))
    .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_size(13).font_weight(500).text_color(c.fg3)
      .child(div().truncate().child(f.label))
      .child(div().font_family(MONO).text_size(11).font_weight(600).child(String(f.n))));
}

const projectFold = (v, g) => ({ key: g.key, label: v.tr("status.free"), n: g.folded.length, open: g.unfolded });

function projectBlock(v, g) {
  const row = (r) => statusRow(v, r, groupOf(r), false);
  const rows = [...g.rows.map(row), ...(g.folded.length ? [foldRow(v, projectFold(v, g))] : []), ...(g.unfolded ? g.folded.map(row) : [])];
  return [projectHead(v, g), listBlock(rows, { lineFrom: lineFrom(v) }, v.tk)];
}

function stateHead(v, g) {
  const { c } = v;
  const colors = { waiting: c.wait, working: c.run, done: c.done, free: c.fg3 };
  return line(v, `pb-sth-${g.id}`).child(slot(v))
    .child(groupHead(v.tr(`status.${g.id}`), { count: g.rows.length, countColor: colors[g.id] }, v.tk).flex_1());
}

const dayLabel = (v, d) => (d.day === OWN ? `${v.tr("star.own")}${v.sep}${d.rows.length}` : dayWord(v.tr, d.day, d.rows[0].since));
const dayMark = (v, d) => (d.day === OWN ? icon("star", v.c.star, v.tk).size(STAR) : null);

function dayHead(v, d) {
  const { c, tk } = v;
  return line(v, `pb-day-${d.key}`).child(slot(v, dayMark(v, d))).cursor_pointer()
    .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.toggleFold(d.key, cx); })
    .child(h_flex().gap(4).items_center().text_size(13).font_weight(500).text_color(c.fg3).hover((h) => h.text_color(c.fg2))
      .child(div().child(dayLabel(v, d)))
      .child(icon(d.open ? "chevron-down" : "chevron-right", c.fg3, tk)));
}

function dayBlock(v, d) {
  const rows = d.open ? d.rows : d.rows.filter((r) => r.shown);
  return [dayHead(v, d), ...(rows.length ? [listBlock(rows.map((r) => statusRow(v, r, "free")), { lineFrom: lineFrom(v) }, v.tk)] : [])];
}

export function statusView(v) {
  const s = v.model.status;
  if (!s || (!s.groups.length && !s.sleeping)) return [none(v, v.model.lead?.kind === "row" ? "status.lead.alone" : undefined)];
  const out = [];
  for (const g of s.groups) {
    if (g.id === "project") { out.push(...projectBlock(v, g)); continue; }
    out.push(stateHead(v, g));
    if (g.days) { out.push(...g.days.flatMap((d) => dayBlock(v, d))); continue; }
    out.push(listBlock(g.rows.map((r) => statusRow(v, r, g.id)), { fill: g.id === "waiting" ? v.waitTint : null, lineFrom: lineFrom(v) }, v.tk));
  }
  if (s.sleeping > 0) out.push(sleepingHead(v, "pb-sth-sleeping", s.sleeping));
  return out;
}
