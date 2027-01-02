import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { IDEAS_KEYS, EDIT_KEYS, ideaKeys, removeKey } from "./ideas-keys.js";
import { ideasList } from "./ideas-list.js";
import { ideaPane, marksPane } from "./ideas-pane.js";
import { placesColumn, placesPick } from "./ideas-places.js";
import { icon } from "./icons.js";
import { searchField, segmented } from "./controls.js";

const SIDE = 12;
const GAP = 8;
const FIND_MAX = 320, FIND_MIN = 140, HEAD_REST = 410;
const ROOMY = 960, NARROW = 720;
const SIZES = { roomy: { places: 212, list: 440 }, tight: { places: 168, list: null }, narrow: { places: null, list: null } };
const FIND_KEY = "⌘F";

export function sizesOf(width) {
  if (width >= ROOMY) return SIZES.roomy;
  return width >= NARROW ? SIZES.tight : SIZES.narrow;
}

export const findWidth = (width) => Math.max(FIND_MIN, Math.min(FIND_MAX, width - HEAD_REST));

function head(v) {
  const { m, ui, tk, t, h } = v, B = tk.board;
  return h_flex().h(B.head).flex_none().px(B.pad).gap(B.gap).items_center()
    .child(div().flex_none().text_size(16).font_weight(600).child(t("ideas.title")))
    .child(div().id("pb-ideas-find-press").flex_none().on_click((_e, cx) => { cx.stop_propagation(); h.find(cx); })
      .child(searchField("pb-ideas-find", ui.find, { focused: ui.finding, width: findWidth(ui.width), hint: FIND_KEY, onClear: (_e, cx) => h.clear(cx) }, tk)))
    .child(segmented("pb-ideas-by", ["all", "me", "co"].map((by) => [by, t(`ideas.by.${by}`)]), m.by, (by, _e, cx) => h.by(by, cx), tk))
    .child(div().flex_1().min_w(0))
    .child(div().id("pb-ideas-x").flex().flex_none().cursor_pointer().child(icon("x", v.c.fg3, tk))
      .on_click((_e, cx) => { cx.stop_propagation(); h.close(cx); }));
}

function rightSide(v) {
  if (v.ui.marked) return marksPane(v);
  return v.cur ? ideaPane(v) : div().flex_1().min_w(0);
}

function body(v) {
  const narrow = v.sizes.places == null;
  const list = ideasList(v, narrow ? placesPick(v) : null);
  return h_flex().flex_1().min_h(0).pl(SIDE).pr(v.tk.board.pad).pb(SIDE).gap(GAP).items_start()
    .when(!narrow, (x) => x.child(placesColumn(v)))
    .child(list)
    .child(rightSide(v));
}

function keysHint(v) {
  const { ui, t, cur } = v;
  if (ui.editing) return t("ideas.hint.edit");
  if (ui.picking) return t("ideas.hint.project");
  if (ui.marked) return t("ideas.hint.marks");
  if (!cur) return null;
  const work = cur.work ? "work" : null;
  return t(["ideas.hint", v.m.query ? "find" : work ?? "idea", v.m.query ? work : null].filter(Boolean).join("."));
}

const removedLine = (v) => h_flex().gap(4).text_size(12).text_color(v.c.fg2)
  .child(div().child(`${v.t("ideas.removed", { n: v.m.removed })}${v.t("sep")}`))
  .child(div().id("pb-ideas-restore").cursor_pointer().font_weight(600).text_color(v.c.fg).hover((s) => s.text_color(v.c.acc))
    .on_click((_e, cx) => { cx.stop_propagation(); v.h.restore(cx); }).child(v.t("ideas.restore")));

function bottomLine(v) {
  const hint = keysHint(v);
  if (!v.m.removed && !hint) return [];
  const line = h_flex().id("pb-ideas-foot").h(v.tk.size.row).flex_none().px(v.tk.board.pad).items_center().border_t_1().border_color(v.c.line);
  return [v.m.removed ? line.child(removedLine(v)) : line.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(v.c.fg3).child(hint))];
}

function withActions(root, v) {
  const { h, cur } = v;
  const actions = { pb_idea_edit_cancel: h.cancel, pb_idea_edit_save: (cx) => h.save(cur, cx), pb_ideas_escape: h.escape, pb_ideas_find: h.find,
    pb_ideas_project: (cx) => h.toggleProject(cur, cx), pb_ideas_remove: (cx) => removeKey(v, cx),
    pb_ideas_mark_up: (cx) => h.markMove(-1, cx), pb_ideas_mark_down: (cx) => h.markMove(1, cx), pb_ideas_mark_all: h.markAll,
    pb_ideas_place_up: (cx) => h.placeMove(-1, cx), pb_ideas_place_down: (cx) => h.placeMove(1, cx) };
  return Object.entries(actions).reduce((el, [name, act]) => el.on_action(name, (_e, cx) => act(cx)), root);
}

export function ideasView(m, ui, tk, t, h) {
  const v = { m, ui, tk, t, h, c: tk.color, cur: ui.current, sizes: sizesOf(ui.width) };
  const root = v_flex().id("pb-ideas").size_full().overflow_hidden().rounded(tk.size.rBox).border_1().border_color(v.c.line)
    .bg(v.c.panel).text_color(v.c.fg).font_family(tk.font.ui).text_size(13)
    .key_context(ui.editing ? EDIT_KEYS : IDEAS_KEYS).on_key_down((e, cx) => ideaKeys(v, e, cx)).on_click((_e, cx) => h.press(cx));
  return withActions(root, v).child(head(v)).child(body(v)).children(bottomLine(v));
}
