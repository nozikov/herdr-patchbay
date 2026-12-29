import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { matchesIn } from "../find.js";
import { MONO, ACT, HEAD_PR, HEAD_BUTTON_GAP, HEAD_BUTTON_PX, CANVAS_PAD, copyWidth, fitPicture, diagramRoom, tint } from "./look.js";
import { cutLine, glyph } from "./blocks.js";

const HEAD_H = 28, HEAD_BUTTON_H = 22;

function headButton(tk, on = false) {
  const { color: c } = tk;
  const button = h_flex().flex_none().h(HEAD_BUTTON_H).px(HEAD_BUTTON_PX).gap(HEAD_BUTTON_GAP).items_center().justify_center().rounded(tk.size.r)
    .cursor_pointer().text_size(12).text_color(on ? c.fg : c.fg3).hover((over) => over.bg(c.raise).text_color(c.fg));
  return on ? button.bg(c.raise) : button;
}

export function copyButton({ chat, x, tk }, fixed = false) {
  const { color: c, text: T } = tk, done = chat.copied === x.id;
  const button = headButton(tk).text_color(done ? c.fg : c.fg3).children([glyph(tk, done ? "check" : "copy"), div().flex_none().child(done ? T.copied : T.copy)]);
  return fixed ? button.w(copyWidth(T, tk.size.icon)) : button;
}

export const codeToggle = ({ chat, tk }) => headButton(tk).w(ACT).px(0).text_color(chat.codeWrap === false ? tk.color.fg3 : tk.color.fg).child(glyph(tk, "wrap"));

export function headLine({ x, tk, col, g }, label, buttons) {
  const { color: c } = tk;
  const line = h_flex().w_full().h(HEAD_H).pl(CANVAS_PAD).pr(HEAD_PR).gap(2).items_center().rounded_t(tk.size.r).bg(c.canvas)
    .children([cutLine(label, 12, c.fg3).font_family(MONO), ...buttons]);
  return col(line, g, 0).pt(x.top0 ? 0 : 6);
}

export function diagramHeadRow(d) {
  const { chat, x, tk } = d;
  if (!chat.diagrams?.get(x.of)) return headLine(d, "mermaid", [copyButton(d, true)]);
  return headLine(d, tk.text.diagram, [headButton(tk, chat.opened.has(x.of)).child(tk.text.source), copyButton(d, true)]);
}

const FADE_BANDS = [0.3, 0.55, 0.8, 0.95], FADE_BAND_H = 8;

export function clipped(background, height, whole) {
  const fade = v_flex().absolute().left(0).right(0).bottom(0)
    .children(FADE_BANDS.map((opacity) => div().w_full().h(FADE_BAND_H).bg(background).opacity(opacity)));
  return div().relative().w_full().max_h(height).overflow_hidden().children([whole, fade]);
}

function litLines({ chat, x, tk }, lines) {
  const lit = chat.lit?.(), t = tint(tk);
  let before = 0;
  return lines.map((line) => {
    const n = matchesIn(line, lit?.query).length, from = before;
    before += n;
    if (!n) return null;
    return lit.now?.row === x.id && lit.now.nth >= from && lit.now.nth < before ? t.foundNow : t.found;
  });
}

export function codeBody({ chat, x, tk, pre }, lines, clip) {
  const lights = litLines({ chat, x, tk }, lines);
  const scroll = chat.codeWrap === false && x.kind === "code";
  const body = v_flex().flex_none().when(!scroll, (el) => el.w_full()).when(scroll, (el) => el.min_w_full())
    .children(lines.map((l, i) => div().min_h(19).when(Boolean(lights[i]), (el) => el.bg(lights[i])).when(scroll, (el) => el.whitespace_nowrap()).child(l || " ")));
  return div().w_full().px(12).py(8).rounded_b(tk.size.r).bg(tk.color.canvas)
    .when(scroll, (el) => el.id(`${pre}code-x-${x.id}`).overflow_x_scroll())
    .when(!scroll, (el) => el.overflow_hidden())
    .font_family(MONO).text_size(12.5).text_color(tk.color.fg)
    .child(clip ? clip(body) : body);
}

export function diagramRow(d) {
  const { chat, x, tk, col, g } = d;
  const e = chat.diagrams?.get(x.id);
  if (!e || chat.opened.has(x.id)) {
    const clip = x.clip ? (el) => clipped(tk.color.canvas, x.clip, el) : null;
    return col(codeBody(d, String(x.code).split("\n"), clip), g, 0).pb(x.bot0 ? 0 : 6);
  }
  const fit = fitPicture(e, diagramRoom(chat));
  return col(h_flex().w_full().justify_center().p(CANVAS_PAD).rounded_b(tk.size.r).bg(tk.color.canvas).child(image(e.path).w(fit.w).h(fit.h)), g, 0)
    .pb(x.bot0 ? 0 : 6);
}
