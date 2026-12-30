import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shownChildren } from "../lib/children.js";
import { signal, glyphOf } from "./signal.js";
import { unreadDot, waitDot } from "./unread.js";
import { priorityMarks } from "./priority.js";
import { icon } from "./icons.js";
import { worldMark } from "./kit.js";
import { queuedInProject } from "./queue.js";
import { finishedUnread, foldedDot } from "../lib/unread.js";
import {
  MONO, PLACE_W, line, paint, starName, meta, slot, none, countsText, chevron, editingRow, escRename, draggable,
  more, over, nameField, parkedMark, asleepMark, asksPress,
} from "./sidebar-rows.js";

const FOLDED_DOT = { wait: waitDot, unread: unreadDot };
const foldedMark = (v, counts) => FOLDED_DOT[foldedDot(counts)]?.(v.tk);

const CHILD_INDENT = 28, GROUP_STEP = 24, ROW_PL = 8;
const depthPl = (depth) => ROW_PL + depth * GROUP_STEP;

const headButton = (id) => div().id(id).flex().flex_none().cursor_pointer().on_mouse_down("left", (_e, cx) => cx.stop_propagation());
const headLight = (v, s) => over(v, headButton(`pb-lead-${s.id}`).child(signal(s.state, v.tk, glyphOf({ ...s.program, pic: null }), s.id))
  .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); v.handlers.menu(s, cx); })
  .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.open(s, cx); }), `s:${s.id}`);
const headStart = (v, w) => headButton(`pb-lead-new-${w.key}`).rounded(3).hover((h) => h.bg(v.c.line)).tooltip(v.tr("menu.coordinator"))
  .child(icon("coordinator", v.c.fg3, v.tk))
  .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.coordinator?.(w.id, cx); });

const lightsOf = (w) => w.coordinators ?? [];

const headAsks = (v, w) => (w.asks ? [asksPress(v, w.id, w.asks, `w-${w.id}`)] : []);

function headMarks(v, w) {
  const lights = lightsOf(w);
  if (lights.length) return lights.flatMap((s) => [headLight(v, s), ...(s.asleep ? [asleepMark(v, s.asleep, `lead-${s.id}`)] : [])]).concat(headAsks(v, w));
  const offered = Boolean(w.id) && v.ui.over === `w:${w.id}` && !v.ui.drag;
  return [...(offered ? [headStart(v, w)] : []), ...headAsks(v, w)];
}

function worldName(v, w) {
  const { c, tr } = v;
  const words = (el) => el.min_w(0).truncate().text_size(13).font_weight(600).text_color(w.collapsed ? c.fg2 : c.fg).child(w.name ?? tr("sidebar.other"));
  const marks = headMarks(v, w);
  if (!marks.length) return words(div().flex_1());
  return h_flex().flex_1().min_w(0).gap(8).items_center().child(words(div())).children(marks);
}

function foldedWords(v, w) {
  const projects = lightsOf(w).length ? null : v.tr(w.projects.length === 1 ? "sidebar.project" : "sidebar.projects", { n: w.projects.length });
  return [countsText(v, w.counts), projects].filter(Boolean).join(v.sep);
}

const lightPeek = (v, w) => (e, cx) => {
  const s = lightsOf(w).find((x) => v.ui.over === `s:${x.id}`);
  if (s) { v.handlers.peek?.({ sessionId: s.id, name: s.name, state: s.state }, e, cx); return; }
  if (lightsOf(w).length && w.id && v.ui.over !== `w:${w.id}`) v.handlers.over(`w:${w.id}`, true, cx);
};

function worldHead(v, w) {
  const { tk, ui, handlers } = v;
  const ed = editingRow(v, "world", w.id);
  const right = foldedWords(v, w);
  const el = draggable(v, paint(v, line(v, `pb-w-${w.key}`).cursor_pointer(), { shown: lightsOf(w).some((s) => s.shown) }), { kind: "world", id: w.id }, lightPeek(v, w))
    .child(slot(v, worldMark(w.hue, tk, w.pic)))
    .child(ed ? nameField(v, ed.state) : worldName(v, w))
    .when(w.collapsed && !ed && Boolean(right), (x) => x.child(meta(v, right)))
    .when(Boolean(w.id) && ui.over === `w:${w.id}` && !ed && !ui.drag, (x) => x.child(more(v, `w-${w.id}`, { kind: "world", id: w.id })))
    .when(w.collapsed && !ed && Boolean(foldedDot(w.counts)), (x) => x.child(foldedMark(v, w.counts)))
    .child(chevron(v, !w.collapsed));
  return ed ? escRename(v, el) : over(v, el, `w:${w.id}`).on_click((_e, cx) => handlers.toggle("world", w.key, !w.collapsed, cx));
}

function projectHead(v, p, wkey, worldId) {
  const { c, tk, ui, tr, handlers } = v;
  const rowKey = `${wkey}-${p.key}`;
  const sleeping = p.sleeping > 0 ? tr("sidebar.sleepingN", { n: p.sleeping }) : null;
  const right = (p.open ? [sleeping] : [countsText(v, p.counts), sleeping]).filter(Boolean).join(v.sep);
  const add = div().id(`pb-add-${rowKey}`).flex_none().flex().rounded(tk.size.r).cursor_pointer()
    .hover((h) => h.bg(c.line)).child(icon("plus", c.fg2, tk))
    .on_click((_e, cx) => { cx.stop_propagation(); handlers.add(p.id, cx); });
  const ed = editingRow(v, "project", p.id);
  const el = draggable(v, line(v, `pb-p-${rowKey}`).cursor_pointer().hover((h) => h.bg(c.raise)), { kind: "project", id: p.id, worldId })
    .on_hover((on, cx) => handlers.hoverProject(rowKey, on, cx))
    .child(slot(v, icon("folder", c.fg2, tk)))
    .child(ed ? nameField(v, ed.state) : div().flex_1().min_w(0).truncate().text_size(13).font_weight(600).text_color(p.open ? c.fg : c.fg2)
      .child(p.name || p.id))
    .when(!p.open && p.worktrees > 0 && !ed, (x) => x.child(h_flex().flex_none().items_center().gap(2)
      .child(icon("branch", c.fg3, tk)).child(meta(v, String(p.worktrees)))))
    .when(Boolean(right) && !ed, (x) => x.child(meta(v, right)))
    .when(Boolean(p.id) && ui.hoveredProject === rowKey && !ed && !ui.drag, (x) => x.child(more(v, `p-${p.id}`, { kind: "project", id: p.id })).child(add))
    .when(!p.open && !ed && Boolean(foldedDot(p.counts)), (x) => x.child(foldedMark(v, p.counts)))
    .child(chevron(v, p.open));
  return ed ? escRename(v, el) : el.on_click((_e, cx) => handlers.toggle("project", p.key, p.open, cx));
}

function childRows(v, s, depth) {
  const { c, tk, ui, tr, handlers } = v;
  if (!(ui.openChildren ?? []).includes(s.id)) return [];
  const indent = CHILD_INDENT + depth * GROUP_STEP;
  const { rows: shown, more: rest } = shownChildren(s.children);
  const out = shown.map((k) => {
    const key = `c:${s.id}:${k.id}`;
    const item = { kind: "child", id: k.id, sessionId: s.id };
    const el = line(v, `pb-c-${s.id}-${k.id}`).pl(indent)
      .child(signal(k.state, tk, glyphOf(k.program), k.id))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(c.fg2).child(k.name))
      .child(ui.over === key && k.kind === "terminal" ? more(v, `c-${s.id}-${k.id}`, item)
        : meta(v, k.beside ? tr("sidebar.child.beside") : k.what ?? (k.kind === "task" ? tr("sidebar.child.task") : "")))
      .when(k.kind === "terminal", (x) => x.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); handlers.menu(item, cx); }));
    return over(v, el, key).hover((h) => h.bg(c.raise)).cursor_pointer().on_click((_e, cx) => handlers.openChild?.(s, k, cx));
  });
  if (rest > 0) {
    out.push(line(v, `pb-c-${s.id}-more`).pl(indent).text_size(12).text_color(c.fg3).child(slot(v))
      .child(div().flex_1().min_w(0).truncate().child(tr("sidebar.children.more", { n: rest }))));
  }
  return out;
}

function kidsMark(v, s) {
  const { c, ui, tr, handlers } = v;
  return h_flex().id(`pb-kids-${s.id}`).h(20).flex_none().pl(2).pr(4).gap(0).items_center().rounded(3)
    .cursor_pointer().hover((h) => h.bg(c.line)).tooltip(tr("sidebar.children.tip", { n: s.children.length }))
    .child(chevron(v, (ui.openChildren ?? []).includes(s.id)))
    .child(meta(v, String(s.children.length), c.fg2))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); handlers.toggleChildren?.(s.id, cx); });
}

function sessionMeta(v, s, place, waiting) {
  if (place) return div().flex_none().max_w(PLACE_W).truncate().text_size(11).text_color(v.c.fg3).child(s.project ?? v.tr("sidebar.other"));
  if (s.asleep?.stopped) return meta(v, v.tr("sessions.stopped"), waiting ? v.c.wait : v.c.fg3);
  return meta(v, v.age(s.lastAt), waiting ? v.c.wait : v.c.fg3);
}

function withMarks(v, el, s) {
  const marked = s.priority ? el.children(priorityMarks(s.priority, v.tk)) : el;
  const locked = s.parked ? marked.child(parkedMark(v, s.parked, s.id)) : marked;
  return s.asleep ? locked.child(asleepMark(v, s.asleep, s.id)) : locked;
}

function sessionRow(v, s, depth, place = false) {
  const { c, tk, ui, handlers } = v;
  const editing = Boolean(editingRow(v, "session", s.id));
  const waiting = s.state === "waiting";
  const el = paint(v, line(v, `pb-s-${s.id}`), { shown: s.shown, waiting }).when(depth > 0, (x) => x.pl(depthPl(depth)))
    .child(signal(s.state, tk, glyphOf(s.program), s.id))
    .child(editing ? nameField(v, ui.editing.state) : starName(v, s, { text: s.name, state: s.state, shown: s.shown }))
    .when((s.children?.length ?? 0) > 0 && !editing, (x) => x.child(kidsMark(v, s)))
    .when(Boolean(s.worktree), (x) => x.child(icon("branch", c.fg3, tk)))
    .when(Boolean(s.parked || s.asleep || s.priority), (x) => withMarks(v, x, s))
    .child(ui.over === `s:${s.id}` && !editing ? more(v, `s-${s.id}`, s) : sessionMeta(v, s, place, waiting))
    .when(finishedUnread(s) && !editing && ui.over !== `s:${s.id}`, (x) => x.child(unreadDot(tk)))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); handlers.menu(s, cx); });
  if (editing) return escRename(v, el);
  const peek = { sessionId: s.id, name: s.name, state: s.state };
  return over(v, el, `s:${s.id}`).on_mouse_move((e, cx) => { handlers.dragMove(null, e, cx); handlers.peek?.(peek, e, cx); })
    .cursor_pointer().on_click((_e, cx) => handlers.open(s, cx));
}

function shellRow(v, sh) {
  const { c, ui, tr, handlers } = v;
  const key = `sh:${sh.address}`;
  const item = { kind: "shell", id: sh.address };
  const el = line(v, `pb-sh-${sh.address}`)
    .child(slot(v))
    .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12).text_color(c.fg2)
      .child(sh.title || tr("sidebar.shell")))
    .when(ui.over === key, (x) => x.child(more(v, `sh-${sh.address}`, item)))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); handlers.menu(item, cx); });
  return over(v, paint(v, el, { shown: sh.shown }), key).cursor_pointer().on_click((_e, cx) => handlers.open(sh, cx));
}

function pinnedRows(v, pinned) {
  const out = [];
  if (!pinned.length) return out;
  const { c, tk, tr } = v;
  out.push(line(v, "pb-pinned").child(slot(v, icon("pin", c.fg3, tk)))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(600).text_color(c.fg).child(tr("sidebar.pinned"))));
  for (const s of pinned) out.push(sessionRow(v, s, 0, true), ...childRows(v, s, 0));
  return out;
}

function groupRow(v, item, ch, pkey) {
  const { c, handlers } = v;
  const folded = !item.open;
  const summaryText = folded ? countsText(v, item.counts) : null;
  return line(v, `pb-g-${pkey}-${item.task}`).cursor_pointer().hover((h) => h.bg(c.raise))
    .child(slot(v, chevron(v, item.open)))
    .child(div().flex_none().font_family(MONO).text_size(11).font_weight(600).text_color(ch).child(item.task))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(500).text_color(c.fg2).child(item.title ?? ""))
    .when(Boolean(summaryText), (x) => x.child(meta(v, summaryText)))
    .child(div().flex_none().font_family(MONO).text_size(11).font_weight(600).text_color(c.fg3).child(String(item.sessions.length)))
    .when(folded && Boolean(foldedDot(item.counts)), (x) => x.child(foldedMark(v, item.counts)))
    .on_click((_e, cx) => handlers.toggle("group", `${pkey}:${item.task}`, item.open, cx));
}

const sessionWithKids = (v, s, depth) => [sessionRow(v, s, depth), ...childRows(v, s, depth)];

function itemRows(v, item, ch, pkey) {
  if (item.kind === "session") return sessionWithKids(v, item.session, 0);
  if (item.kind === "shell") return [shellRow(v, item.shell)];
  const head = groupRow(v, item, ch, pkey);
  return item.open ? [head, ...item.sessions.flatMap((s) => sessionWithKids(v, s, 1))] : [head];
}

const otherSleepingRow = (v, w, p) => line(v, `pb-z-${w.key}-${p.key}`).text_size(12).text_color(v.c.fg3).child(slot(v))
  .child(v.tr("sidebar.sleepingN", { n: p.sleeping }));

function projectRows(v, w, p, ch) {
  const out = [];
  const isOther = w.id === null;
  if (!isOther) out.push(projectHead(v, p, w.key, w.id));
  if (!isOther && !p.open) return out;
  for (const item of p.items) out.push(...itemRows(v, item, ch, p.key));
  if (!isOther) out.push(...queuedInProject(v, p.id));
  if (isOther && p.sleeping > 0) out.push(otherSleepingRow(v, w, p));
  return out;
}

function worldRows(v, w, i, pinned) {
  const out = [];
  if (i > 0 || pinned.length) out.push(div().id(`pb-wrule-${w.key}`).h(1).flex_none().mx(6).my(4).bg(v.c.line));
  out.push(worldHead(v, w));
  if (w.collapsed) return out;
  const ch = w.hue == null ? v.c.fg3 : v.tk.channel(w.hue);
  for (const p of w.projects) out.push(...projectRows(v, w, p, ch));
  return out;
}

export function worldsView(v) {
  const worlds = v.model.worlds ?? [];
  if (!worlds.length && !v.model.pinned?.length) return [none(v)];
  const pinned = v.model.pinned ?? [];
  const out = pinnedRows(v, pinned);
  worlds.forEach((w, i) => out.push(...worldRows(v, w, i, pinned)));
  return out;
}
