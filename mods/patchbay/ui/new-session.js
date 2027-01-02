import { div } from "gpui-kit";
import { v_flex, h_flex, Input, v_virtual_list, Scrollbar } from "gpui-base";
import { t } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { worldMark, worldCell, somePic } from "./kit.js";
import { floatingList } from "./controls.js";
import { createPart } from "./new-project.js";
import { priorityField } from "./new-priority.js";
import { launchPart } from "./new-launch.js";

const MONO = "JetBrains Mono";
const UI_FONT = "Inter";
const SWATCH = 8;
const LIST_ROWS = 8;
export const BODY_PAD = 16;
const LIST_GAP = 4;
const stop = (f) => (e, cx) => { cx.stop_propagation(); f(e, cx); };

function focusRing(el, focused, c) {
  return el.when(focused, (x) => x.border_1().border_color(c.acc));
}

function buttonLook(el, ghost, fill, c, { primary, textFg, enabled, onClick }) {
  return el.text_size(12).font_weight(primary ? 600 : 500).whitespace_nowrap()
    .bg(primary ? c.btn ?? c.acc : c.raise)
    .text_color(primary ? c.accFg : textFg)
    .when(!enabled, (x) => x.opacity(0.5))
    .when(enabled, (x) => x.cursor_pointer().hover((s) => s.opacity(0.85))
      .on_click(stop((e, cx) => onClick(e, cx))));
}

const HEAD_HEIGHT = 48, FOOTER_PAD = 24, EDGES = 4, POPUP_SHARE = 0.85;

export const popupRoom = (windowHeight, zoom) => Math.floor((windowHeight * POPUP_SHARE) / (zoom > 0 ? zoom : 1)) - EDGES;

export const bodyMaxOf = (windowHeight, zoom, row) => (Number.isFinite(windowHeight)
  ? Math.max(row * 4, popupRoom(windowHeight, zoom) - HEAD_HEIGHT - row - FOOTER_PAD) : null);

export function newSessionView(m, tk, lang, h) {
  const v = { m, tk, lang, h, c: tk.color };
  const { c } = v;
  const body = fieldsPart(v);
  return v_flex().id("pb-new").w_full().bg(c.panel).text_color(c.fg).font_family(UI_FONT).text_size(13)
    .on_key_down((e, cx) => h.keys(e, cx))
    .child(h_flex().h(HEAD_HEIGHT).flex_none().px(16).items_center().text_size(14).font_weight(600)
      .child(div().flex_1().child(t(lang, "new.title")))
      .child(div().id("pb-new-x").flex().cursor_pointer().child(icon("x", c.fg3, tk))
        .on_click((_e, cx) => h.close(cx))))
    .child(v_flex().id("pb-new-body").when(m.bodyMax != null, (x) => x.max_h(m.bodyMax)).overflow_y_scroll()
      .px(BODY_PAD).pb(BODY_PAD).gap(12).children(body))
    .child(footerPart(v));
}

export const label = (v, text, optional) => h_flex().gap(4).text_size(12).font_weight(500).text_color(v.c.fg2)
  .child(div().child(text))
  .when(Boolean(optional), (x) => x.child(div().font_weight(400).text_color(v.c.fg3)
    .child(typeof optional === "string" ? optional : t(v.lang, "new.optional"))));
export const field = (v, text, control, optional) => v_flex().gap(4).child(label(v, text, optional)).child(control);
export function box(v, id, focused) {
  const { c, tk } = v;
  return focusRing(h_flex().id(id).h(tk.size.row).px(8).gap(8).items_center().rounded(tk.size.r), focused, c)
    .bg(c.raise);
}
export const input = (v, key, mono, leading) => box(v, `pb-new-${key}`, v.m.focus === key).when(Boolean(leading), (x) => x.child(leading))
  .child(Input.new(v.m.inputs[key]).flex_1().min_w(0).text_size(13).text_color(v.c.fg)
    .when(Boolean(mono), (x) => x.font_family(v.tk.font?.mono ?? MONO)));
export const option = (v, id, on, children, onClick) => h_flex().id(id).h(v.tk.size.row).flex_none().px(8).gap(8).items_center()
  .rounded(v.tk.size.r).cursor_pointer().when(on, (x) => x.bg(v.c.sel)).when(!on, (x) => x.hover((s) => s.bg(v.c.raise)))
  .children(children).on_click(stop(onClick));
export const listWidthOf = (windowWidth) => (Number.isFinite(windowWidth) ? windowWidth - 2 * BODY_PAD : null);
const pressStays = (_e, cx) => cx.stop_propagation();
export const listBox = (v, children, width = null) => v_flex().p(4).rounded(v.tk.size.r).border_1().border_color(v.c.line).bg(v.c.panel)
  .when(width != null, (x) => x.w(width)).children(children);
export const select = (v, id, children, o) => floatingList(id, box(v, id, o.ring ?? o.open).w_full().cursor_pointer()
  .children(children)
  .child(icon(o.open ? "chevron-down" : "chevron-right", v.c.fg3, v.tk)), {
  open: o.open, anchor: o.anchor, onToggle: (_e, cx) => v.h.toggleList(o.which, cx),
  list: (out) => o.list().id(`${id}-list`).mt(LIST_GAP).font_family(UI_FONT).text_size(13).text_color(v.c.fg)
    .on_mouse_down("left", pressStays).on_click(pressStays).on_mouse_down_out(out),
}).w_full();

function fieldsPart(v) {
  const { m, c, lang } = v;
  const where = wherePart(v);
  const advHead = advancedHead(v);
  const advanced = advancedPart(v);
  if (m.loading) return [div().text_size(12).text_color(c.fg3).child(t(lang, "new.loading"))];
  return [
    field(v, t(lang, "new.name"), input(v, "name")),
    field(v, t(lang, "new.project"), projectSelect(v, listWidthOf(m.width))),
    ...(m.create ? createPart(v) : [field(v, t(lang, "new.where"), where)]),
    advHead,
    ...(m.advanced ? advanced : []),
    ...noticesPart(v),
  ];
}

function projectSelected(v) {
  const { m, c, tk, lang } = v;
  if (m.create) return [icon("plus", c.fg2, tk), div().flex_1().min_w(0).truncate().child(t(lang, "new.project.new"))];
  if (!m.project) return [div().flex_1().min_w(0).truncate().text_color(c.fg3).child(m.noProject ?? t(lang, "new.project.none"))];
  return [worldMark(m.project.hue, tk, m.project.pic), div().flex_1().min_w(0).truncate().child(`${m.project.world}${t(lang, "sep")}${m.project.name}`)];
}
export function projectList(v, width = null) {
  const { m, c, tk, lang } = v;
  const query = m.inputs.find?.value().trim() ?? "";
  const createText = query ? t(lang, "new.project.newNamed", { name: query }) : t(lang, "new.project.new");
  const head = v_flex().p(4).gap(4).rounded(tk.size.r).border_1().border_color(c.line).bg(c.panel)
    .when(width != null, (x) => x.w(width))
    .child(input(v, "find", false, icon("search", c.fg3, tk)));
  const withCreate = m.canCreateProject === false ? head : head.child(option(v, "pb-new-p-create", Boolean(m.create),
    [icon("plus", c.fg2, tk), div().truncate().child(createText)], (_e, cx) => v.h.createProject(cx)));
  return withCreate
    .child(m.choices.length ? projectRows(v)
      : div().px(8).h(tk.size.row).flex().items_center().text_size(12).text_color(c.fg3).child(t(lang, "new.project.nothing")));
}

export const projectSelect = (v, width) => select(v, "pb-new-project", projectSelected(v), {
  open: v.m.list === "project", ring: v.m.list === "project" || v.m.focus === "project", which: "project",
  list: () => projectList(v, width),
});

function projectRows(v) {
  const { m, c, tk } = v;
  const rows = m.choices.flatMap((w) => [{ key: `w:${w.worldId}`, world: w }, ...w.projects.map((p) => ({ key: p.id, project: p }))]);
  const inLine = somePic(m.choices);
  const sizes = rows.map((r) => (r.world ? tk.size.dense : tk.size.row));
  const draw = (r) => (r.world
    ? h_flex().w_full().h(tk.size.dense).px(8).gap(8).items_center().text_size(12).font_weight(600).text_color(c.fg2)
      .child(worldCell(r.world, inLine, tk)).child(div().child(r.world.world))
    : h_flex().w_full().h(tk.size.row).px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
      .when(!m.create && r.key === m.project?.id, (x) => x.bg(c.sel)).when(m.create || r.key !== m.project?.id, (x) => x.hover((s) => s.bg(c.raise)))
      .child(div().pl(inLine ? tk.size.icon + 8 : 16).flex_1().min_w(0).truncate().child(r.project.name)));
  const height = Math.min(sizes.reduce((a, b) => a + b, 0), tk.size.row * LIST_ROWS);
  return div().relative().h(height).flex_none()
    .child(v_virtual_list("pb-new-plist", rows.length, sizes, (i) => rows[i].key, (range) => rows.slice(range.start, range.end).map(draw))
      .when(Boolean(m.listScroll), (x) => x.track_scroll(m.listScroll)).size_full()
      .on_item_click((key, cx) => { if (!key.startsWith("w:")) v.h.pickProject(key, cx); }))
    .child(Scrollbar.vertical("pb-new-plist").absolute().inset_0());
}

function wherePart(v) {
  const { m, c, tk, lang } = v;
  const tile = (w, ic, title, sub, off) => v_flex().id(`pb-new-where-${w}`).flex_1().min_w(0).px(12).py(8).gap(2).rounded(tk.size.r)
    .when(m.where === w, (x) => x.bg(c.sel)).when(m.where !== w, (x) => x.bg(c.raise)).when(off, (x) => x.opacity(0.5))
    .child(h_flex().gap(4).items_center().font_weight(m.where === w ? 600 : 500).child(icon(ic, c.fg2, tk)).child(div().child(title)))
    .child(div().text_size(12).text_color(c.fg2).child(sub))
    .when(!off, (x) => x.cursor_pointer().on_click((_e, cx) => v.h.where(w, cx)));
  const noGit = Boolean(m.noGit);
  return h_flex().gap(6)
    .child(tile("project", "folder", t(lang, "new.where.project"), t(lang, "new.where.project.sub"), false))
    .child(tile("worktree", "branch", t(lang, "new.where.worktree"), t(lang, noGit ? "new.where.worktree.noGit" : "new.where.worktree.sub"), noGit));
}

const advancedHead = (v) => h_flex().id("pb-new-adv").h(v.tk.size.dense).gap(4).items_center().cursor_pointer().text_size(12)
  .font_weight(500).text_color(v.c.fg2)
  .child(icon(v.m.advanced ? "chevron-down" : "chevron-right", v.c.fg3, v.tk))
  .child(div().child(t(v.lang, "new.advanced")))
  .when(!v.m.advanced, (x) => x.child(div().font_weight(400).text_color(v.c.fg3)
    .child(t(v.lang, v.m.resume ? "new.advanced.hint.resume" : "new.advanced.hint"))))
  .on_click((_e, cx) => v.h.advanced(cx));

function agentSelect(v) {
  const { m, lang } = v;
  return select(v, "pb-new-agent", [div().flex_1().min_w(0).truncate().child(m.agent?.name ?? t(lang, "new.agent.none"))], {
    open: m.list === "agent", which: "agent",
    list: () => listBox(v, m.agents.map((a) => option(v, `pb-new-a-${a.key}`, a.key === m.agent?.key,
      [div().truncate().child(a.name)], (_e, cx) => v.h.pickAgent(a.key, cx))), listWidthOf(m.width)),
  });
}

function advancedPart(v) {
  const { m, lang } = v;
  const agent = m.resume ? null : agentSelect(v);
  return [
    h_flex().gap(12)
      .child(div().flex_1().min_w(0).child(field(v, t(lang, "new.task"), input(v, "task", true), true)))
      .child(div().flex_1().min_w(0).child(field(v, t(lang, "new.branch"), input(v, "branch", true), true))),
    field(v, t(lang, "new.from"), input(v, "from", true), m.fromDefault ? t(lang, "new.from.default", { from: m.fromDefault }) : true),
    ...(m.priority ? [priorityField(v)] : []),
    ...(agent ? [field(v, t(lang, "new.agent"), agent)] : []),
    ...launchPart(v),
    ...(agent ? [field(v, t(lang, "new.first"), input(v, "first"), true)] : []),
  ];
}

function noticesPart(v) {
  const { m, c, tk } = v;
  return [
    ...(m.warn ? [h_flex().gap(8).items_start().p(8).rounded(tk.size.r).bg(tk.tint?.run ?? `${c.run}24`)
      .text_size(12).text_color(c.fg2)
      .child(div().mt(4).size(SWATCH).flex_none().rounded(SWATCH / 2).bg(c.run))
      .child(div().flex_1().min_w(0).whitespace_normal().child(m.warn))] : []),
    ...(m.gitError ? [div().p(8).rounded(tk.size.r).bg(c.raise).text_size(12).font_family(tk.font?.mono ?? MONO).text_color(c.wait)
      .whitespace_normal().child(m.gitError)] : []),
  ];
}

export function windowButton(v, id, text, { primary = false, enabled = true, onClick }) {
  const { c, tk } = v;
  const textFg = c.fg;
  return buttonLook(h_flex().id(id).h(tk.size.row).px(12).gap(4).items_center().rounded(tk.size.r),
    false, null, c, { primary, textFg, enabled, onClick })
    .child(div().child(text));
}

function footerPart(v) {
  const { m, c, lang, h } = v;
  return h_flex().flex_none().px(16).py(12).gap(8).items_center().border_t_1().border_color(c.line)
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(m.hint.error ? c.wait : c.fg3).child(m.hint.text))
    .child(windowButton(v, "pb-new-cancel", t(lang, "new.cancel"), { onClick: (_e, cx) => h.close(cx) }))
    .child(windowButton(v, "pb-new-create", t(lang, "new.create"), { primary: true, enabled: m.canCreate, onClick: (_e, cx) => h.create(cx) }));
}
