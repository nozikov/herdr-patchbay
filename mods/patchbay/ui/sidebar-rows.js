import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { t, formatAge } from "../lib/i18n.js";
import { summary } from "../lib/tree.js";
import { updateWord } from "../lib/update-word.js";
import { parkedTip } from "../lib/parked.js";
import { icon } from "./icons.js";
import { asksCount } from "./kit.js";

export const MONO = "JetBrains Mono";
export const LINE2 = 16;
export const CROSS = 12;
export const STAR = 13;
const STAR_GAP = 6;
export const PLACE_W = 120;
const NAME_IN_FG = new Set(["waiting", "working", "done"]);
const SUMMARY = { waiting: "count.waiting", working: "count.working", done: "count.done" };
const DROP_LINE = 2;

export function sidebarCtx(model, ui, tk, lang, handlers) {
  const c = tk.color;
  const tr = (key, params) => t(lang, key, params);
  const age = (at) => (at ? formatAge(lang, ui.now - at) : "");
  const waitTint = tk.tint?.wait ?? `${c.wait}24`;
  return { model, ui, tk, c, lang, handlers, tr, sep: tr("sep"), age, waitTint };
}

export const row = (v, el, id, height) => el.id(id).h(height).flex_none().mx(6).px(8).rounded(v.tk.size.r);
export const line = (v, id, height = v.tk.size.row) => row(v, h_flex(), id, height).gap(8).items_center();
export function paint(v, el, { shown, waiting }) {
  if (shown) return el.bg(v.c.sel);
  if (waiting) return el.bg(v.waitTint);
  return el.hover((h) => h.bg(v.c.raise));
}
const nameWords = (v, el, { text, state, shown, bright }) => el.min_w(0).truncate().text_size(13).font_weight(shown ? 600 : 500)
  .text_color(bright || NAME_IN_FG.has(state) ? v.c.fg : v.c.fg2).child(text);

function starButton(v, id, lit) {
  return div().id(`pb-star-${id}`).flex().flex_none().cursor_pointer().tooltip(v.tr(lit ? "star.off" : "star.on"))
    .child(icon(lit ? "star" : "star-line", lit ? v.c.star : v.c.fg2, v.tk).size(STAR))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.star(id, cx); });
}

export function starName(v, s, look) {
  const id = s.sessionId ?? s.id, lit = s.star === true;
  const offered = s.coordinates == null && v.ui.over === `s:${id}`;
  if (!lit && !offered) return nameWords(v, div().flex_1(), look);
  return h_flex().flex_1().min_w(0).gap(STAR_GAP).items_center().child(nameWords(v, div(), look)).child(starButton(v, id, lit));
}
export const meta = (v, text, color = v.c.fg3) => div().flex_none().text_size(11).text_color(color).child(text);
export function slot(v, child) {
  const el = div().size(v.tk.size.icon).flex_none().flex().items_center().justify_center();
  return child ? el.child(child) : el;
}
export const none = (v, key = "sidebar.none") => line(v, "pb-none").text_color(v.c.fg3).child(slot(v)).child(v.tr(key));
export function countsText(v, counts) {
  const s = summary(counts);
  return s ? v.tr(SUMMARY[s.state], { n: s.n }) : null;
}
export const parkedMark = (v, parked, key, color = v.c.fg3) => div().id(`pb-parked-${key}`).flex().flex_none()
  .tooltip(parkedTip(parked, v.age(parked.at), v.tr)).child(icon("lock", color, v.tk));
function asleepTip(asleep) {
  if (!asleep.stopped) return "asleep.tip";
  return asleep.cut ? "asleep.tip.cut" : "asleep.tip.stopped";
}
const updateMark = (v, { to, failed, asks }, key, color) => div().id(`pb-update-${key}`).flex().flex_none()
  .tooltip(v.tr(updateWord({ failed, asks }), { to })).child(icon(failed ? "refresh" : "arrow-up", failed || asks ? v.c.wait : color, v.tk));
const moonMark = (v, asleep, key, color) => div().id(`pb-asleep-${key}`).flex().flex_none()
  .tooltip(v.tr(asleepTip(asleep), { age: v.age(asleep.at) })).child(icon("moon", asleep.cut ? v.c.wait : color, v.tk));
export const asleepMark = (v, asleep, key, color = v.c.fg3) => (asleep.update ? updateMark(v, asleep.update, key, color) : moonMark(v, asleep, key, color));
export const chevron = (v, open) => icon(open ? "chevron-down" : "chevron-right", v.c.fg3, v.tk);

export const editingRow = (v, kind, id) => (v.ui.editing && (v.ui.editing.kind ?? "session") === kind && v.ui.editing.id === id ? v.ui.editing : null);
export const escRename = (v, el) => el.on_key_down((e, cx) => {
  if (e.key !== "escape") return;
  cx.stop_propagation();
  v.handlers.cancelRename(cx);
});
export function draggable(v, el, item, onMove = null) {
  const { c, handlers } = v;
  const d = v.ui.drag;
  const where = d?.over && d.over.kind === item.kind && d.over.id === item.id ? d.over.where : null;
  const mark = (x) => div().absolute().left(8).right(8).h(DROP_LINE).rounded(1).bg(c.acc).when(x === "before", (m) => m.top(0)).when(x === "after", (m) => m.bottom(0));
  return el.relative()
    .when(Boolean(item.id), (x) => x.on_mouse_down("left", (e) => handlers.dragPress(item, e))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); handlers.menu({ kind: item.kind, id: item.id }, cx); }))
    .on_mouse_move((e, cx) => { handlers.dragMove(item, e, cx); onMove?.(e, cx); })
    .when(Boolean(d) && d.kind === item.kind && d.id === item.id, (x) => x.opacity(0.45))
    .when(where === "into", (x) => x.bg(c.sel))
    .when(where === "before" || where === "after", (x) => x.child(mark(where)));
}
export const noDrop = (v, el) => el.on_mouse_move((e, cx) => v.handlers.dragMove(null, e, cx));
export const more = (v, key, item) => div().id(`pb-more-${key}`).size(v.tk.size.icon).flex_none().flex().items_center().justify_center()
  .rounded(3).cursor_pointer().hover((h) => h.bg(v.c.line)).child(icon("more", v.c.fg2, v.tk))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.menu(item, cx); });
export const asksPress = (v, worldId, n, key) => div().id(`pb-asks-${key}`).flex().flex_none().cursor_pointer().tooltip(v.tr("sidebar.asks", { n }))
  .child(asksCount(n, v.tk)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.asks(worldId, cx); });
export const over = (v, el, key) => el.on_hover((on, cx) => v.handlers.over(key, on, cx));
export { nameField } from "./kit.js";
