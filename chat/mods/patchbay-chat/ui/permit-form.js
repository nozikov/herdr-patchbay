import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { held } from "../run-mark.js";
import { permitRuns } from "../chat/shared.js";
import { MONO, tint } from "./look.js";
import { glyph, onPress } from "./blocks.js";
import { BAR_ROOM, scrollBox } from "./scroll-box.js";

const LINES_SHOWN = 6, LINES_SLACK = 2;
const OPEN_SHARE = 0.35, OPEN_MIN_PX = 160;
const LINE_PX = 20;

export const permitBusy = (chat) => held(permitRuns.get(chat.addr));

const openRoom = (chat) => Math.max(OPEN_MIN_PX, Math.round((chat.height ?? 0) * OPEN_SHARE));
const codeLines = (lines) => lines.map((l) => div().w_full().flex_none().min_h(LINE_PX).child(l || " "));

const codeBox = (tk) => v_flex().id("pb-chat-answer-code").mx(12).mt(4).mb(6).px(10).py(6).rounded(tk.size.r).bg(tk.color.canvas).overflow_hidden()
  .font_family(MONO).text_size(12.5).text_color(tk.color.fg);

export function permitCode(chat, tk, ask, lines) {
  const foldable = lines.length > LINES_SHOWN + LINES_SLACK, open = foldable && chat.permitOpen === ask.id;
  const said = v_flex().id("pb-permit-lines").w_full().children(codeLines(foldable && !open ? lines.slice(0, LINES_SHOWN) : lines));
  if (!foldable) return codeBox(tk).child(said);
  const flip = div().id("pb-permit-more").w_full().cursor_pointer().text_color(tk.color.fg3).hover((over) => over.text_color(tk.color.fg))
    .on_click(onPress(() => { chat.permitOpen = open ? null : ask.id; }))
    .child(open ? tk.text.showLess : say(tk.text, "more", { n: lines.length - LINES_SHOWN }));
  return codeBox(tk).children([open ? scrollBox("pb-permit-lines", openRoom(chat), said.pr(BAR_ROOM)) : said, flip]);
}

export function permitOption(tk, id, { label, on }, act) {
  const { color: c } = tk;
  const row = h_flex().id(id).w_full().min_h(tk.size.row).px(8).py(5).gap(8).items_start().rounded(tk.size.r).cursor_pointer().on_click(onPress(act))
    .children([div().w(tk.size.icon).flex_none(), div().flex_1().min_w(0).text_size(13).font_weight(on ? 600 : 400).text_color(c.fg).child(label)]);
  return on ? row.bg(c.panel).child(glyph(tk, "check", c.acc)) : row.hover((over) => over.bg(tint(tk).wait));
}

export function permitCut(chat, tk, button) {
  const toTerminal = button("pb-permit-terminal", tk.text.openTerminal, { kind: "plain", onClick: () => chat.openTerminal() }, tk);
  return h_flex().id("pb-permit-cut").w_full().px(12).pt(4).pb(8).gap(8).items_center()
    .children([div().flex_1().min_w(0).text_size(12).text_color(tk.color.fg2).child(tk.text["permit.cut"]), toTerminal]);
}
