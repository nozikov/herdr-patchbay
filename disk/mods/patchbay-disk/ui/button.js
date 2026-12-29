import { h_flex } from "gpui-base";
import { isLow } from "../lib/free.js";
import { t } from "../lib/i18n.js";
import { sizeText } from "../lib/words.js";
import { ICONS } from "./icons.js";
import { statusButton } from "./status-button.js";

const CALM_PX = 28, LETTER_PX = 7;

const lowText = (space, lang) => (isLow(space) ? t(lang, "free", { size: sizeText(space.freeKb, lang) }) : null);
export const blockPx = (space, lang) => CALM_PX + LETTER_PX * (lowText(space, lang)?.length ?? 0);

export function buttonView(space, tk, lang, h) {
  const c = tk.color, low = isLow(space);
  const tone = low ? c.wait : c.fg2;
  const anchor = (e) => h.anchor(e.bounds);
  return h_flex().id("pb-disk-block").size_full().items_center().bg(c.side).on_mouse_move(anchor).on_mouse_down("left", anchor)
    .child(statusButton("pb-disk-button", { icon: `${ICONS}/disk.svg`, mark: low ? c.wait : c.fg3, tone, text: lowText(space, lang) }, tk, { open: h.open }));
}
