import { div } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { formatAge } from "../lib/i18n.js";
import { ideaGroups, ideaNote } from "../lib/ideas.js";
import { icon } from "./icons.js";
import { signal } from "./signal.js";
import { worldMark, groupHead } from "./kit.js";
import { button } from "./controls.js";
import { popupRoom, projectList as projectPickList } from "./new-session.js";

const SHOWN_LINES = 12, LEAST_LINES = 4;
const PAD = 4;
const STATE_COLOR = new Map([["waiting", "wait"], ["working", "run"], ["done", "done"]]);
const stateColor = (s, c) => c[STATE_COLOR.get(s) ?? "fg3"];
const age = (m, r) => formatAge(m.lang, Math.max(0, m.now - r.at));

const cell = (r, tk) => (r.work ? signal(r.work.state, tk, r.work.glyph, r.id)
  : div().size(tk.size.icon).flex_none().flex().items_center().justify_center()
    .child(r.hue == null ? div().size(tk.size.led) : worldMark(r.hue, tk, r.pic)));
const group = (title, count, tk) => h_flex().h(tk.size.row).flex_none().px(12).items_center().child(groupHead(title, { count }, tk));
export function listMaxOf(windowHeight, zoom, size) {
  const full = SHOWN_LINES * size.row2 + 2 * PAD;
  if (!Number.isFinite(windowHeight)) return full;
  return Math.min(full, Math.max(LEAST_LINES * size.row, popupRoom(windowHeight, zoom) - size.head - size.row));
}

export function ideasView(m, ui, tk, t, h) {
  const v = { m, ui, tk, t, h, c: tk.color, cur: ui.current, INDENT: tk.size.icon + 8 };
  const { rest, work } = ideaGroups(m.rows);
  const item = (r) => (v.cur?.id === r.id ? ideaCard(v, r) : ideaRow(v, r));
  const parts = [...(rest.length ? [group(t("ideas.rest"), rest.length, tk), ...rest.map(item)] : []),
    ...(work.length ? [group(t("ideas.work"), work.length, tk), ...work.map(item)] : [])];
  const list = m.rows.length
    ? v_flex().id("pb-ideas-list").flex_none().py(PAD).max_h(ui.listMax ?? listMaxOf(null, 1, tk.size)).overflow_y_scroll().track_scroll(ui.scroll).children(parts)
    : h_flex().h(tk.size.head).flex_none().px(12).items_center().text_size(12).text_color(v.c.fg3).child(t("ideas.empty"));
  return v_flex().id("pb-ideas").w_full().bg(v.c.panel).text_color(v.c.fg).font_family(tk.font.ui).text_size(13)
    .key_context(ui.editing ? "pb_idea_edit" : "pb_ideas").on_action("pb_idea_edit_cancel", (_e, cx) => h.cancel(cx))
    .on_action("pb_idea_edit_save", (_e, cx) => h.save(v.cur, cx)).on_key_down((e, cx) => ideaKeys(v, e, cx))
    .child(ideasHead(v))
    .child(list)
    .when(Boolean(v.cur), (x) => x.child(h_flex().h(tk.size.row).flex_none().px(12).items_center().border_t(1).border_color(v.c.line)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(v.c.fg3).child(keysHint(v)))));
}

const ideasHead = (v) => h_flex().h(v.tk.size.head).flex_none().px(12).gap(8).items_center().border_b(1).border_color(v.c.line)
  .child(icon("plus", v.c.fg3, v.tk))
  .child(Input.new(v.ui.input).flex_1().min_w(0).text_size(13).text_color(v.c.fg));

function keysHint(v) {
  const { t } = v;
  if (v.ui.editing) return t("ideas.hint.edit");
  if (v.ui.picking) return t("ideas.hint.project");
  return t(v.cur.work ? "ideas.hint.work" : "ideas.hint.idea");
}

const words = (v, ...parts) => parts.filter(Boolean).join(v.t("sep"));
const byCoordinator = (v, r, key) => (r.byCoordinator ? v.t(key) : null);

const ideaRow = (v, r) => h_flex().w_full().h(v.tk.size.row).flex_none().px(PAD).child(
  h_flex().id(`pb-idea-${r.id}`).flex_1().min_w(0).h_full().px(8).gap(8).items_center().rounded(v.tk.size.r).cursor_pointer()
    .hover((s) => s.bg(v.c.raise))
    .on_click((_e, cx) => v.h.select(r.id, cx))
    .child(cell(r, v.tk))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(500).text_color(v.c.fg).child(r.title))
    .child(div().flex_none().text_size(12).text_color(r.work ? stateColor(r.work.state, v.c) : v.c.fg3)
      .child(r.work ? v.t(`ideas.note.${ideaNote(r.work.state)}`) : words(v, byCoordinator(v, r, "ideas.by.short"), age(v.m, r)))));

function ideaCard(v, r) {
  const { c, tk, ui } = v;
  return div().w_full().flex_none().px(PAD).py(2).child(
    v_flex().id(`pb-idea-${r.id}`).p(8).gap(8).rounded(tk.size.rBox).bg(c.side)
      .child(h_flex().gap(8).items_start()
        .child(h_flex().h(20).flex_none().items_center().child(cell(r, tk)))
        .child(v_flex().flex_1().min_w(0)
          .child(div().whitespace_normal().text_size(13).line_height("20px").font_weight(600).text_color(c.fg).child(r.title))
          .child(cardMeta(v, r))))
      .when(Boolean(ui.picking), (x) => x.child(div().ml(v.INDENT).child(projectList(v, r))))
      .when(bodyShown(v, r) && !ui.picking, (x) => x.child(cardBody(v, r)))
      .when(Boolean(r.work) && !ui.editing && !ui.picking, (x) => x.child(cardSays(v, r)))
      .when(!ui.picking, (x) => x.child(cardButtons(v, r))));
}

function cardMeta(v, r) {
  const { c, h, ui } = v;
  const name = div().id("pb-idea-project").min_w(0).truncate().cursor_pointer()
    .text_color(ui.picking ? c.fg : c.fg3).hover((s) => s.text_color(c.fg))
    .on_click((_e, cx) => h.toggleProject(r, cx)).child(r.project ?? v.t("ideas.project.none"));
  return h_flex().min_w(0).text_size(12).line_height("16px").text_color(c.fg3)
    .child(name).child(div().flex_none().child(`${v.t("sep")}${words(v, age(v.m, r), byCoordinator(v, r, "ideas.by"))}`));
}

function projectList(v, r) {
  const p = v.ui.picking;
  const pick = { choices: p.choices, inputs: { find: p.find }, list: "project", focus: "find", canCreateProject: false,
    project: r.projectId ? { id: r.projectId } : null };
  return projectPickList({ m: pick, tk: v.tk, lang: v.m.lang, c: v.c, h: v.h });
}

const bodyShown = (v, r) => v.ui.editing || Boolean(r.body) || !r.work;

function cardBody(v, r) {
  const { c, tk, ui, h, INDENT } = v;
  if (ui.editing) {
    return v_flex().ml(INDENT).px(10).py(8).rounded(tk.size.rBox).bg(c.panel).border_1().border_color(c.acc)
      .child(Textarea.new(ui.note).w_full().text_size(13).text_color(c.fg));
  }
  if (r.body) {
    return div().id("pb-idea-body").ml(INDENT).whitespace_normal().text_size(13).line_height("20px").text_color(c.fg2).cursor_pointer()
      .on_click((_e, cx) => h.edit(r, cx)).child(r.body);
  }
  return div().id("pb-idea-body").ml(INDENT).text_size(12).line_height("20px").text_color(c.fg3).cursor_pointer()
    .hover((s) => s.text_color(c.fg)).on_click((_e, cx) => h.edit(r, cx)).child(v.t("ideas.describe"));
}

const cardSays = (v, r) => v_flex().ml(v.INDENT).gap(2)
  .child(div().text_size(12).line_height("16px").text_color(stateColor(r.work.state, v.c)).child(v.t(`ideas.note.${ideaNote(r.work.state)}`)))
  .when(Boolean(r.work.line), (x) => x.child(div().whitespace_normal().text_size(13).line_height("20px")
    .text_color(r.work.state === "waiting" ? v.c.fg : v.c.fg2).child(r.work.line)));

function cardButtons(v, r) {
  const { ui, h } = v;
  const B = (id, key, opts) => button(id, v.t(key), opts, v.tk);
  return h_flex().ml(v.INDENT).gap(4).items_center().justify_end()
    .when(ui.editing, (x) => x
      .child(B("pb-idea-cancel", "ideas.cancel", { ghost: true, onClick: (_e, cx) => h.cancel(cx) }))
      .child(B("pb-idea-save", "ideas.save", { primary: true, onClick: (_e, cx) => h.save(r, cx) })))
    .when(!ui.editing, (x) => x
      .child(B("pb-idea-del", "ideas.delete", { ghost: true, onClick: (_e, cx) => h.remove(r, cx) }))
      .when(Boolean(r.work), (y) => y
        .child(B("pb-idea-again", "ideas.again", { ghost: true, onClick: (_e, cx) => h.start(r, cx) }))
        .child(B("pb-idea-go", "ideas.go", { onClick: (_e, cx) => h.go(r, cx) })))
      .when(!r.work, (y) => y
        .child(B("pb-idea-issue", "ideas.issue", { ghost: true, enabled: Boolean(r.projectId), onClick: (_e, cx) => h.issue(r, cx) }))
        .child(B("pb-idea-start", "ideas.start", { onClick: (_e, cx) => h.start(r, cx) }))));
}

function ideaKeys(v, e, cx) {
  const handled = keyMode(v)(v, e, cx);
  if (handled) cx.stop_propagation();
}
function keyMode(v) {
  if (v.ui.editing) return editKey;
  return v.ui.picking ? pickKey : listKey;
}
function editKey(v, e, cx) {
  if (e.key !== "escape") return false;
  v.h.cancel(cx);
  return true;
}
const ARROWS = ["up", "down"];
function pickKey(v, e, cx) {
  const k = e.keystroke ?? e.key;
  if (e.key === "escape" || k === "cmd-p") v.h.closeProject(cx);
  return e.key === "escape" || k === "cmd-p" || ARROWS.includes(e.key);
}
function cardKey(v, k, cx) {
  const { h, cur, ui } = v;
  const empty = !ui.input.value().trim();
  if (k === "cmd-p") h.toggleProject(cur, cx);
  else if (k === "tab") h.edit(cur, cx);
  else if (k === "cmd-enter" && !cur.work && empty) h.issue(cur, cx);
  else if (k === "cmd-backspace" && empty) h.remove(cur, cx);
  else return false;
  return true;
}
function listKey(v, e, cx) {
  const { h, cur } = v;
  if (e.key === "escape") h.close(cx);
  else if (e.key === "down") h.move(1, cx);
  else if (e.key === "up") h.move(-1, cx);
  else return Boolean(cur) && cardKey(v, e.keystroke ?? e.key, cx);
  return true;
}
