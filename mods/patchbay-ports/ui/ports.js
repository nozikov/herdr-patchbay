import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { BLOCK, FOOT_TOP, popupHeight } from "../lib/model.js";
import { icon } from "./icons.js";
import { signal } from "./signal.js";
import { listBlock, smallPic } from "./kit.js";
import { popupHead, popupFrame, popupEnd, popupCell } from "./popup-frame.js";

const MONO = "JetBrains Mono";
const PORT_W = 64;
const CHIP_H = 16, CHIP_MAX = 130;
const PIC_LEFT = 3, PIC_GAP = 4, PIC_ROOM = 14;
const ROW_PX = 8, GAP = 8, WT_GAP = 4, FOOT_GAP = 4;
const LINE_NAME = 20, LINE_META = 16;
const ACTIONS = [
  ["open", "external", (lang) => t(lang, "open")],
  ["copy", "copy", (lang) => t(lang, "copy")],
  ["stop", "stop", (lang, r) => t(lang, "stop", { name: r.name, pid: r.pid })],
];

const mono = (v) => v.tk.font?.mono ?? MONO;
const quietOnBlock = (v) => v.c.blockQuiet ?? v.c.fg3;
const cell = (v, child = null) => popupCell(v.tk, child);

function place(v, o) {
  if (!o.project) return div().flex_none().max_w(CHIP_MAX).truncate().text_size(11).text_color(v.c.fg3).child(o.folder ?? "");
  const channel = o.hue == null ? null : v.tk.channel(o.hue);
  const fill = channel ? v.tk.tint?.halo?.(channel) ?? `${channel}33` : v.c.raise;
  return h_flex().h(CHIP_H).max_w(CHIP_MAX).flex_none().px(6).items_center().rounded(4).bg(fill).text_size(11).font_weight(500)
    .when(Boolean(o.pic), (x) => x.max_w(CHIP_MAX + PIC_ROOM).pl(PIC_LEFT).gap(PIC_GAP).child(smallPic(o.pic)))
    .child(div().truncate().text_color(channel ?? v.c.fg2).child(o.project));
}

const worktree = (v, o) => h_flex().flex_none().max_w(CHIP_MAX).gap(WT_GAP).items_center()
  .child(icon("branch", v.c.fg3, v.tk))
  .child(div().min_w(0).truncate().text_size(11).text_color(v.c.fg3).child(o.worktree));

const ownerHead = (v, o) => h_flex().id(`pb-port-head-${o.id}`).h(v.tk.size.row).flex_none().mx(BLOCK.mx).px(ROW_PX).gap(GAP).items_center()
  .when(Boolean(o.tab), (x) => x.cursor_pointer().on_click((_e, cx) => v.h.go(o, cx)))
  .child(o.session ? signal(o.session.state, v.tk, o.session.glyph, o.id) : cell(v))
  .child(div().flex_1().min_w(0).truncate().font_weight(600).text_color(o.session ? v.c.fg : v.c.fg2)
    .child(o.session?.name ?? t(v.lang, "owner.none")))
  .when(Boolean(o.worktree), (x) => x.child(worktree(v, o)))
  .child(place(v, o));

const action = (v, r, [name, glyph, tip]) => div().id(`pb-port-${name}-${r.id}`).flex().flex_none().cursor_pointer().tooltip(tip(v.lang, r))
  .child(icon(glyph, v.c.fg2, v.tk)).on_click((_e, cx) => { cx.stop_propagation(); v.h[name](r, cx); });
const tail = (v, r) => h_flex().flex_none().gap(GAP).when(v.over === r.id, (x) => x.children(ACTIONS.filter(([name]) => !r.actions || r.actions.includes(name)).map((a) => action(v, r, a))));

const row = (v, r) => h_flex().id(`pb-port-${r.id}`).h(v.tk.size.row2).flex_none().px(ROW_PX).gap(GAP).items_center()
  .hover((s) => s.bg(v.c.raise)).on_hover((over, cx) => v.h.over(over ? r.id : null, cx))
  .on_mouse_move((_e, cx) => v.h.over(r.id, cx))
  .when(Boolean(r.tab), (x) => x.cursor_pointer().on_click((_e, cx) => v.h.go(r, cx)))
  .child(cell(v))
  .child(div().w(PORT_W).flex_none().font_family(mono(v)).font_weight(600).child(String(r.port)))
  .child(v_flex().flex_1().min_w(0)
    .child(div().h(LINE_NAME).truncate().child(r.what))
    .child(div().h(LINE_META).truncate().font_family(mono(v)).text_size(11).text_color(quietOnBlock(v)).child(r.meta ?? r.address)))
  .child(tail(v, r));

const summary = (v, m) => (m.agents == null
  ? t(v.lang, "summary", { own: m.own, rest: m.apps.count })
  : t(v.lang, "summary.agents", { own: m.own, rest: m.apps.count, agents: m.agents }));

const head = (v, m) => popupHead(icon("ports", v.c.fg2, v.tk), t(v.lang, "title"),
  div().flex_none().text_size(11).text_color(v.c.fg3).child(summary(v, m)), v.tk);

const footCell = (v, fold) => h_flex().id(`pb-port-${fold.key}`).h(v.tk.size.row).flex_1().min_w(0).px(ROW_PX).gap(GAP).items_center().rounded(v.tk.size.r)
  .cursor_pointer().text_size(12).text_color(fold.open ? v.c.fg2 : v.c.fg3).when(fold.open, (x) => x.bg(v.c.raise)).hover((x) => x.bg(v.c.raise))
  .on_click((_e, cx) => v.h.toggle(fold.key, cx))
  .child(cell(v, icon(fold.open ? "chevron-down" : "chevron-right", v.c.fg3, v.tk)))
  .child(div().flex_1().min_w(0).truncate().child(t(v.lang, fold.label, { n: fold.count })));

const foot = (v, folds) => h_flex().flex_none().mt(FOOT_TOP).mx(BLOCK.mx).gap(FOOT_GAP).children(folds.map((fold) => footCell(v, fold)));

function list(v, m, folds) {
  const lineFrom = ROW_PX + v.tk.size.icon + GAP;
  const groups = m.owners.flatMap((o) => [ownerHead(v, o), listBlock(o.rows.map((r) => row(v, r)), { lineFrom }, v.tk)]);
  const none = h_flex().flex_none().mx(BLOCK.mx).px(ROW_PX).gap(GAP).h(v.tk.size.row).items_center().text_size(12).text_color(v.c.fg3)
    .child(cell(v)).child(div().flex_1().min_w(0).truncate().child(t(v.lang, "empty")));
  const rowsOf = (fold) => (fold.rows.length ? [listBlock(fold.rows.map((r) => row(v, r)), { lineFrom }, v.tk)] : []);
  return v_flex().id("pb-ports-list").flex_1().min_h(0).overflow_y_scrollbar()
    .children(groups.length ? groups : [none])
    .children(folds.flatMap(rowsOf));
}

export function portsView(m, tk, lang, h) {
  const v = { tk, lang, h, c: tk.color, over: m.over ?? null };
  const folds = m.folds.filter((fold) => fold.count);
  return popupFrame("pb-ports", popupHeight(m, tk.size), tk)
    .child(head(v, m))
    .child(list(v, m, folds))
    .when(folds.length > 0, (x) => x.child(foot(v, folds)))
    .child(popupEnd());
}
