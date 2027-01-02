import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { worldMark, allWorldsMark } from "./kit.js";
import { select } from "./controls.js";

const INDENT = 24;
const ABOVE_WORLD = 8;
const ICONS = { work: "play", old: "history" };
const WORDS = { all: "ideas.all", work: "ideas.work", old: "ideas.old", none: "ideas.project.none" };
const PICK_WIDTH = 200;

const nameOf = (p, t) => p.name ?? t(WORDS[p.kind]);

function leadOf(p, v) {
  if (p.kind === "all") return allWorldsMark(v.m.places.filter((x) => x.kind === "world").map((x) => x.hue), v.tk);
  if (ICONS[p.kind]) return icon(ICONS[p.kind], v.c.fg3, v.tk);
  return p.kind === "world" ? worldMark(p.hue, v.tk, p.pic) : div();
}

function placeRow(p, v) {
  const { tk, c } = v, on = p.id === v.m.place, world = p.kind === "world";
  return h_flex().id(`pb-ideas-place-${p.id}`).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
    .when(world || p.kind === "none", (x) => x.mt(ABOVE_WORLD)).when(p.kind === "project", (x) => x.pl(8 + INDENT))
    .when(on, (x) => x.bg(c.sel)).when(!on, (x) => x.hover((s) => s.bg(c.raise)))
    .on_click((_e, cx) => { cx.stop_propagation(); v.h.place(p.id, cx); })
    .when(p.kind !== "project", (x) => x.child(h_flex().size(tk.size.icon).flex_none().items_center().justify_center().child(leadOf(p, v))))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(on || world ? 600 : 500).text_color(on || world ? c.fg : c.fg2).child(nameOf(p, v.t)))
    .child(div().flex_none().font_family(tk.font.mono).text_size(11).font_weight(600).text_color(on ? c.fg2 : c.fg3).child(p.count ? String(p.count) : ""));
}

export const placesColumn = (v) => v_flex().id("pb-ideas-places").w(v.sizes.places).flex_none().h_full().min_h(0).overflow_y_scrollbar()
  .children(v.m.places.map((p) => placeRow(p, v)));

export function placesPick(v) {
  const options = v.m.places.map((p) => ({ value: p.id, label: p.count ? `${nameOf(p, v.t)}${v.t("sep")}${p.count}` : nameOf(p, v.t), ...(p.hue == null ? {} : { hue: p.hue, pic: p.pic }) }));
  return select("pb-ideas-place", { options, value: v.m.place, open: v.ui.placesOpen, width: PICK_WIDTH,
    onToggle: (_e, cx) => v.h.placesList(cx), onPick: (id, _e, cx) => v.h.place(id, cx) }, v.tk);
}
