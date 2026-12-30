import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { smallPic } from "./kit.js";
import { MONO } from "./sidebar-rows.js";

const PLACE_MAX = 110;
const PIC_LEFT = 3;
const PIC_GAP = 4;
const PIC_ROOM = 14;
const CHIP_H = 16;
const CHIP_PX = 6;
const CHIP_RADIUS = 4;
const CHIP_TEXT = 11;
const CHIP_WEIGHT = 500;
export const ROW_PAD = 8;
export const ROW_GAP = 8;

export const slot = (v, child) => {
  const el = div().w(v.tk.size.tile).h(v.tk.size.icon).flex_none().flex().items_center().justify_center();
  return child ? el.child(child) : el;
};

export const lineFrom = (v) => ROW_PAD + v.tk.size.tile + ROW_GAP;

function chipLook(v, r) {
  if (r.hue == null) return { bg: v.c.raise, text: v.c.fg2 };
  const channel = v.tk.channel(r.hue);
  return { bg: v.tk.tint?.halo?.(channel) ?? `${channel}33`, text: channel };
}

export function placePart(v, r) {
  const look = chipLook(v, r);
  const chip = h_flex().flex_none().h(CHIP_H).max_w(PLACE_MAX).px(CHIP_PX).items_center().rounded(CHIP_RADIUS).bg(look.bg);
  return (r.pic ? chip.max_w(PLACE_MAX + PIC_ROOM).pl(PIC_LEFT).gap(PIC_GAP).child(smallPic(r.pic)) : chip)
    .child(div().truncate().text_size(CHIP_TEXT).font_weight(CHIP_WEIGHT).text_color(look.text).child(r.project ?? v.tr("sidebar.other")));
}

export const quiet = (v) => v.tk.color.blockQuiet ?? v.tk.color.fg3;

export function foldRow(v, f) {
  const { c, tk } = v;
  return h_flex().id(`pb-fold-${f.key}`).h(tk.size.row).flex_none().px(ROW_PAD).gap(ROW_GAP).items_center().cursor_pointer()
    .hover((h) => h.bg(c.raise))
    .on_click((_e, cx) => { cx.stop_propagation(); v.handlers.toggleFold(f.key, cx); })
    .child(slot(v, icon(f.open ? "chevron-down" : "chevron-right", c.fg3, tk)))
    .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_size(13).font_weight(500).text_color(c.fg3)
      .child(div().truncate().child(f.label))
      .child(div().font_family(MONO).text_size(11).font_weight(600).child(String(f.n))));
}
