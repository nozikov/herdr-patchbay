import { div } from "gpui-kit";
import { ACT, ACT_ROW, ACT_PAD } from "./look.js";
import { glyph, inMiddle, words } from "./blocks.js";

function iconAct(chat, { id }, what, tk) {
  const { color: c } = tk, done = what === "copy" && chat.copied === id;
  return inMiddle(div().size(ACT)).rounded(tk.size.r).cursor_pointer().text_color(done ? c.fg : c.fg3)
    .hover((over) => over.bg(c.raise).text_color(c.fg)).child(glyph(tk, done ? "check" : what));
}

function timeWords({ side }, { text }, tk) {
  const time = words(text, 11.5, tk.color.fg3);
  return side === "user" ? time.pr(4) : time.pl(2);
}

function partEl(chat, b, part, tk) {
  if (part.what === "time") return timeWords(b, part, tk);
  return part.label === undefined ? iconAct(chat, b, part.what, tk) : textAct(chat, b, part, tk);
}

function placedPart(chat, b, part, tk) {
  const cell = div().absolute().top(0).bottom(0).left(part.x).w(part.w).flex().items_center().child(partEl(chat, b, part, tk));
  return b.side === "user" && part.what === "time" ? cell.justify_end() : cell;
}

export const bar = (chat, b, tk, bottom) => div().absolute().left(0).right(0).bottom(bottom).h(b.box?.h ?? ACT_ROW)
  .children(chat.barLayout(b).parts.map((part) => placedPart(chat, b, part, tk)));

export function textActBox(word, tk, { w = null, strong = false } = {}) {
  const c = tk.color;
  return (w == null ? div() : div().w(w)).h(ACT).px(ACT_PAD).flex().items_center().overflow_hidden().rounded(tk.size.r).cursor_pointer()
    .text_size(12).text_color(strong ? c.fg : c.fg3).hover((s) => s.bg(c.raise).text_color(c.fg))
    .child(div().min_w(0).truncate().child(word));
}

export function textAct(chat, b, p, tk) {
  const word = chat.actWord(b, p.what);
  return textActBox(word ?? p.label, tk, { w: p.w, strong: word === tk.text["side.sent"] });
}
