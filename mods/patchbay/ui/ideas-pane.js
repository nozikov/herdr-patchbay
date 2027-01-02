import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextView } from "gpui-base";
import { safeLinks } from "../lib/safe-links.js";
import { groupHead } from "./kit.js";
import { button, menuButton } from "./controls.js";
import { projectList as projectPickList } from "./new-session.js";
import { ageOf, ideaMark, stateColor, stateWord, worldCell } from "./ideas-list.js";

const PAD = 16;
const MENU_PX = 6;
const PROJECT_MAX = 130;
const LINE = "20px";

const paneBox = (v) => v_flex().id("pb-idea-pane").flex_1().min_w(0).h_full().min_h(0).rounded(v.tk.size.rBox).bg(v.c.side).overflow_hidden();
const scrolling = (id) => v_flex().id(id).flex_1().min_h(0).p(PAD).gap(12).overflow_y_scrollbar();
const foot = (v) => h_flex().h(v.tk.board.head).flex_none().px(PAD).gap(4).items_center().border_t_1().border_color(v.c.line);
const act = (v, id, words, opts) => button(`pb-idea-${id}`, words, opts, v.tk);
const on = (f, ...args) => (_e, cx) => f(...args, cx);

const softBreaks = (text) => text.replaceAll(/([^\n])\n(?=[^\n])/g, "$1  \n");
export const descriptionText = (body) => softBreaks(safeLinks(body));

function projectList(v) {
  const { ui, m, tk, c, h, cur } = v, p = ui.picking;
  const own = ui.marked ? null : cur?.projectId;
  const pick = { choices: p.choices, inputs: { find: p.find }, list: "project", focus: "find", canCreateProject: false, project: own ? { id: own } : null };
  return div().flex_none().child(projectPickList({ m: pick, tk, lang: m.lang, c, h }));
}

function paneHead(v) {
  const { cur: r, ui, t, h, tk, c } = v;
  const by = t(r.byCoordinator ? "ideas.by" : "ideas.by.you");
  return h_flex().flex_none().min_w(0).gap(8).items_center().child(worldCell(r, tk))
    .child(menuButton("pb-idea-project", r.project ?? t("ideas.project.none"), { open: Boolean(ui.picking), onClick: on(h.toggleProject, r) }, tk).ml(-MENU_PX))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(`${by}${t("sep")}${ageOf(v.m, r)}`));
}

const says = (v) => v_flex().flex_none().p(8).gap(2).rounded(v.tk.size.r).bg(v.c.block ?? v.c.panel)
  .child(div().text_size(12).line_height("16px").text_color(stateColor(v.cur, v.c)).child(stateWord(v.cur, v.t)))
  .when(Boolean(v.cur.work.line), (x) => x.child(div().whitespace_normal().text_size(13).line_height(LINE)
    .text_color(v.cur.work.state === "waiting" ? v.c.fg : v.c.fg2).child(v.cur.work.line)));

function description(v) {
  const { cur: r, ui, tk, c, h } = v;
  if (ui.editing) {
    const field = v_flex().flex_none().px(10).py(8).rounded(tk.size.rBox).bg(c.panel).border_1().border_color(c.acc)
      .child(Textarea.new(ui.note).w_full().text_size(13).text_color(c.fg));
    return ui.lost ? v_flex().flex_none().gap(8).child(div().whitespace_normal().text_size(12).line_height(LINE).text_color(c.fg2).child(v.t("ideas.lost"))).child(field) : field;
  }
  const box = div().id("pb-idea-body").w_full().flex_none().cursor_pointer().on_click(on(h.edit, r));
  if (!r.body) return box.text_size(12).line_height(LINE).text_color(c.fg3).hover((s) => s.text_color(c.fg)).child(v.t("ideas.describe"));
  return box.text_size(13).text_color(c.fg)
    .child(TextView.markdown(`pb-idea-md-${r.id}`, descriptionText(r.body)).on_link_click((url, cx) => { cx.stop_propagation(); h.link(url, cx); }));
}

function buttons(v) {
  const { cur: r, ui, t, h } = v, bar = foot(v);
  if (ui.editing) {
    return bar.child(div().flex_1()).child(act(v, "cancel", t("ideas.cancel"), { ghost: true, onClick: on(h.cancel) }))
      .child(act(v, "save", t("ideas.save"), { primary: true, onClick: on(h.save, r) }));
  }
  const left = bar.child(act(v, "del", t("ideas.delete"), { ghost: true, onClick: on(h.remove, r) })).child(div().flex_1());
  if (r.work) {
    return left.child(act(v, "again", t("ideas.again"), { ghost: true, onClick: on(h.start, r) })).child(act(v, "go", t("ideas.go"), { primary: true, onClick: on(h.go, r) }));
  }
  return left.child(act(v, "issue", t("ideas.issue"), { enabled: Boolean(r.projectId), onClick: on(h.issue, r) }))
    .child(act(v, "start", t("ideas.start"), { primary: true, onClick: on(h.start, r) }));
}

export function ideaPane(v) {
  const { cur: r, ui } = v, picking = Boolean(ui.picking);
  return paneBox(v).child(scrolling(`pb-idea-pane-${r.id}`)
    .child(paneHead(v))
    .when(picking, (x) => x.child(projectList(v)))
    .when(!picking, (x) => x.child(div().flex_none().whitespace_normal().text_size(14).line_height(LINE).font_weight(600).child(r.title))
      .when(Boolean(r.work) && !ui.editing, (y) => y.child(says(v)))
      .when(Boolean(ui.editing || r.body || !r.work), (y) => y.child(description(v)))))
    .when(!picking, (x) => x.child(buttons(v)));
}

function markedLine(r, v) {
  return h_flex().h(v.tk.size.row).flex_none().gap(8).items_center().child(ideaMark(r, v.tk))
    .child(div().flex_1().min_w(0).truncate().child(r.title))
    .child(div().max_w(PROJECT_MAX).flex_none().truncate().text_size(12).text_color(v.c.fg3).child(r.project ?? v.t("ideas.project.none")));
}

export function marksPane(v) {
  const { ui, t, h } = v, n = ui.marked.length, picking = Boolean(ui.picking);
  return paneBox(v).child(scrolling("pb-ideas-marked")
    .child(div().flex_none().child(groupHead(t("ideas.marked", { n }), {}, v.tk)))
    .when(picking, (x) => x.child(projectList(v)))
    .when(!picking, (x) => x.child(v_flex().flex_none().children(ui.marked.map((r) => markedLine(r, v))))))
    .when(!picking, (x) => x.child(foot(v).child(act(v, "del", t("ideas.delete.n", { n }), { ghost: true, onClick: on(h.remove, null) })).child(div().flex_1())
      .child(act(v, "unmark", t("ideas.unmark"), { ghost: true, onClick: on(h.unmark) }))
      .child(act(v, "move", t("ideas.move"), { onClick: on(h.toggleProject, v.cur) }))));
}
