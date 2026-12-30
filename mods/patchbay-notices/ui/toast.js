import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { t, formatClock } from "../lib/i18n.js";
import { signal } from "./signal.js";
import { worldMark } from "./kit.js";
import { icon } from "./icons.js";

const MONO = "JetBrains Mono";
export const TOAST = Object.freeze({ width: 380, gap: 8, px: 12, py: 10, x: 22, chipH: 18, line: 16, askLines: 2, askChars: 70, lift: 2 });
const AGENT_SAYS = new Set(["waiting", "done"]);
const LED_OF_LEVEL = { error: "waiting", warning: "working", success: "done" };

export const ledOf = (n) => (AGENT_SAYS.has(n.kind) ? n.kind : LED_OF_LEVEL[n.kind] ?? "idle");

export function noticeSign(n, tk) {
  if (n.icon) return svg(n.icon).size(tk.size.icon).flex_none().text_color(n.kind === "info" ? tk.color.fg2 : tk.color.wait);
  return signal(ledOf(n), tk, AGENT_SAYS.has(n.kind) ? n.glyph : null, n.id);
}

export function noticeTitle(n, tk, { lang, bold = true }) {
  const c = tk.color;
  return h_flex().gap(6).items_center().min_w(0)
    .child(div().text_size(13).font_weight(bold ? 600 : 400).text_color(c.fg).truncate().child(n.session ?? n.title))
    .when((n.count ?? 1) > 1, (s) => s.child(countChip(t(lang, "times", { n: n.count }), tk)));
}

export function noticeSub(n, tk, lang) {
  const c = tk.color;
  if (!AGENT_SAYS.has(n.kind)) return div().text_size(12).text_color(c.fg2).truncate().child(n.body ?? "");
  return h_flex().gap(6).items_center().min_w(0).text_size(12).text_color(c.fg2)
    .when(n.project != null, (s) => s.child(worldMark(n.hue, tk, n.pic)).child(div().truncate().child(n.project)).child(div().text_color(c.fg3).child("·")))
    .child(div().flex_none().text_color(n.kind === "waiting" ? c.wait : c.fg2).child(t(lang, `say.${n.kind}`)));
}

export function countChip(text, tk) {
  const c = tk.color;
  return div().h(TOAST.chipH).flex_none().px(6).flex().items_center().rounded(tk.size.r).bg(c.raise)
    .font_family(MONO).text_size(11).text_color(c.fg2).child(text);
}

export const clock = (n, tk) => div().flex_none().font_family(MONO).text_size(11).text_color(tk.color.fg3).child(formatClock(n.at));

export function closeX(id, tk, lang, onClick) {
  return div().id(id).size(TOAST.x).flex_none().flex().items_center().justify_center().rounded(tk.size.r).cursor_pointer()
    .tooltip(t(lang, "close")).hover((s) => s.bg(tk.color.raise)).on_click(onClick)
    .child(icon("x", tk.color.fg3, tk));
}

function loginLine(n, tk, lang, h) {
  const c = tk.color;
  const command = `hc machine login ${n.login}`;
  return h_flex().gap(8).items_center().min_w(0)
    .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12).text_color(c.fg2).child(command))
    .child(div().id(`pb-notice-copy-${n.id}`).flex_none().px(6).h(TOAST.chipH).flex().items_center().rounded(tk.size.r).bg(c.raise)
      .cursor_pointer().hover((s) => s.text_color(c.fg)).text_size(12).text_color(c.fg2).on_click((_e, cx) => h.copy(n, cx))
      .child(t(lang, h.copied(n) ? "copied" : "copy")));
}

export const clipped = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

export function noticeSaid(n, tk) {
  const c = tk.color;
  if (!n.said) return null;
  const line = `${TOAST.line}px`;
  if (n.kind === "waiting") {
    return div().max_h(TOAST.line * TOAST.askLines).overflow_hidden().whitespace_normal().text_size(12).line_height(line).text_color(c.fg).child(clipped(n.said, TOAST.askChars));
  }
  return div().truncate().text_size(12).line_height(line).text_color(c.fg2).child(n.said);
}

const ACT_WORDS = new Map([["patchbay.update-retry", "retry"]]);
const actWord = (n) => ACT_WORDS.get(n.action?.name) ?? null;

const chip = (tk, words) => div().h(TOAST.chipH).flex_none().px(6).flex().items_center().rounded(tk.size.r).bg(tk.color.raise)
  .text_size(12).text_color(tk.color.fg).child(words);

const accentTone = (tk) => tk.tint?.halo?.(tk.color.acc) ?? `${tk.color.acc}33`;

export function accentFace(card, tk) {
  return card.relative().bg(tk.color.block).border_color(accentTone(tk))
    .child(div().absolute().inset(0).rounded(tk.size.rBox).bg(accentTone(tk)));
}

export function toastCard(n, tk, lang, h) {
  const said = noticeSaid(n, tk);
  const card = h_flex().id(`pb-notice-${n.id}`).w(TOAST.width).flex_none().px(TOAST.px).py(TOAST.py).gap(10).items_start()
    .rounded(tk.size.rBox).border_1().cursor_pointer().on_click((_e, cx) => h.go(n, cx));
  return accentFace(card, tk)
    .child(div().mt(TOAST.lift).child(noticeSign(n, tk)))
    .child(v_flex().flex_1().min_w(0).gap(2).child(noticeTitle(n, tk, { lang }))
      .child(n.login ? loginLine(n, tk, lang, h) : noticeSub(n, tk, lang))
      .when(said != null, (x) => x.child(div().mt(TOAST.lift).child(said)))
      .when(actWord(n) !== null, (x) => x.child(h_flex().mt(TOAST.lift * 2).child(chip(tk, t(lang, actWord(n)))))))
    .child(n.icon && n.action ? div().mt(TOAST.lift).child(chip(tk, t(lang, "show"))) : div().mt(TOAST.lift).child(clock(n, tk)))
    .child(closeX(`pb-notice-x-${n.id}`, tk, lang, (_e, cx) => h.close(n, cx)));
}

export function closeAll(tk, lang, h) {
  const c = tk.color;
  return h_flex().id("pb-notice-close-all").h(tk.size.dense).flex_none().px(10).items_center().rounded(tk.size.r)
    .border_1().border_color(c.line).bg(c.panel).cursor_pointer().hover((s) => s.bg(c.raise))
    .text_size(12).text_color(c.fg2).on_click((_e, cx) => { cx.stop_propagation(); h.closeAll(cx); }).child(t(lang, "close.all"));
}

export function toastStack(list, tk, lang, h) {
  return v_flex().id("pb-notices").gap(TOAST.gap).items_end().font_family(tk.font?.ui ?? "Inter")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_hover((on, cx) => h.hover(on, cx))
    .children(list.map((n) => toastCard(n, tk, lang, h)))
    .when(list.length > 1, (s) => s.child(closeAll(tk, lang, h)));
}
