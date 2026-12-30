import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { tile, glyphOf } from "./signal.js";
import { worldMark, smallPic, asksCount } from "./kit.js";

const SHOWN_INSET = 4;
const GROUP_GAP = 8;
const SMALL_TEXT = 11;
const MARK_EDGE = -2;
const MARK_R = 3;

const worldCorner = (s, tk) => div().absolute().bottom(MARK_EDGE).right(MARK_EDGE).rounded(MARK_R).border_2().border_color(tk.color.side)
  .child(s.pic ? smallPic(s.pic) : worldMark(s.hue, tk));

const COUNT_EDGE = -8;
const openTile = (s, handlers) => (_e, cx) => (s.asks ? handlers.asks(s.coordinates, cx) : handlers.open(s, cx));
const tileCount = (s, tk) => div().id(`pb-asks-rail-${s.id}`).absolute().top(COUNT_EDGE).right(COUNT_EDGE).child(asksCount(s.asks, tk));

export function railTile(s, tk, handlers) {
  const c = tk.color;
  return h_flex().id(`pb-rail-s-${s.id}`).h(tk.size.row + SHOWN_INSET).mx(SHOWN_INSET).flex_none().justify_center().items_center()
    .rounded(tk.size.r)
    .on_hover((on, cx) => handlers.over(`s:${s.id}`, on, cx)).on_mouse_move((e, cx) => handlers.peek?.(s.row, e, cx))
    .when(s.shown, (x) => x.bg(c.sel))
    .when(s.canOpen, (x) => x.cursor_pointer().hover((h) => h.bg(c.raise)).on_click(openTile(s, handlers)))
    .child(div().relative().child(tile(s.state, tk, glyphOf(s.program), s.id)).when(!s.program?.pic, (x) => x.child(worldCorner(s, tk))).when(Boolean(s.asks), (x) => x.child(tileCount(s, tk))));
}

function restRow(n, open, tk, lang, handlers) {
  return h_flex().id("pb-rail-rest").h(tk.size.dense).mx(SHOWN_INSET).flex_none().justify_center().items_center().rounded(tk.size.r)
    .text_size(SMALL_TEXT).text_color(open ? tk.color.fg2 : tk.color.fg3).tooltip(t(lang, open ? "rail.hideFree" : "rail.rest", { n }))
    .cursor_pointer().hover((h) => h.bg(tk.color.raise)).on_click((_e, cx) => handlers.railFree(cx))
    .child(t(lang, "rail.more", { n }));
}

export function railView(rail, tk, lang, handlers, freeOpen = false) {
  const out = rail.groups.map((g) => v_flex().id(`pb-rail-g-${g.id}`).flex_none().pt(GROUP_GAP)
    .children(g.sessions.map((s) => railTile(s, tk, handlers))));
  if (rail.rest > 0) {
    out.push(v_flex().id("pb-rail-g-free").flex_none().pt(GROUP_GAP).child(restRow(rail.rest, freeOpen, tk, lang, handlers))
      .when(freeOpen, (x) => x.children(rail.free.map((s) => railTile(s, tk, handlers)))));
  }
  return out;
}
