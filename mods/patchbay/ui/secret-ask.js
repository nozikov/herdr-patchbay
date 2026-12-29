import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { splitTokens } from "../lib/secret-asks.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { field, windowButton } from "./new-session.js";

const HEAD_H = 48;
const TEXT = Object.freeze({ title: 14, control: 12, meta: 11 });
const LINE_GAP = 4;

const monoText = (tk, color, value) => div().w_full().min_w(0).whitespace_normal().font_family(tk.font.mono).text_size(TEXT.meta).text_color(color).child(value);

const who = (v) => h_flex().gap(8).items_center()
  .child(signal(v.m.state, v.tk, glyphOf(v.m.program), v.m.id))
  .child(div().flex_1().min_w(0).truncate().font_weight(500).text_color(v.c.fg2).child(v.m.name))
  .child(div().flex_none().text_size(TEXT.meta).text_color(v.c.fg3).child(v.m.where));

const warning = (v) => h_flex().px(8).py(8).gap(8).items_center().rounded(v.tk.size.r).bg(v.tk.tint.run)
  .child(div().size(v.tk.size.led).flex_none().rounded(v.tk.size.led / 2).bg(v.c.run))
  .child(div().flex_1().min_w(0).text_size(TEXT.control).child(t(v.lang, "secret.ask.changed")));

const linesBox = (v, id, values) => v_flex().id(id).min_h(v.tk.size.row).px(8).py(LINE_GAP).gap(LINE_GAP).justify_center().rounded(v.tk.size.r).bg(v.c.raise)
  .children(values.flatMap(splitTokens).map((x) => monoText(v.tk, v.c.fg, x)));

const quietLines = (v, id, label, value) => v_flex().id(id).px(8)
  .children(splitTokens(`${t(v.lang, label)} ${value}`).map((x) => monoText(v.tk, v.c.fg3, x)));

const commandBlock = (v) => v_flex().gap(LINE_GAP)
  .child(linesBox(v, "pb-ask-command", [v.m.command]))
  .when(Boolean(v.m.file), (x) => x.child(quietLines(v, "pb-ask-file", "secret.ask.file", v.m.file)))
  .when(Boolean(v.m.interpreter), (x) => x.child(quietLines(v, "pb-ask-interpreter", "secret.ask.interpreter", v.m.interpreter)));

function hintKey(m) {
  if (m.failed) return "secret.ask.failed";
  if (m.answeredElsewhere) return "secret.ask.answeredElsewhere";
  return m.allowAlways ? "secret.ask.hint" : "secret.ask.hintEveryTime";
}

const hint = (v) => div().flex_1().min_w(0).whitespace_normal().text_size(TEXT.control).text_color(v.m.failed || v.m.answeredElsewhere ? v.c.wait : v.c.fg3)
  .child(t(v.lang, hintKey(v.m)));

function footer(v) {
  const { m, lang, h } = v;
  const idle = !m.busy;
  return h_flex().flex_none().px(16).py(12).gap(8).items_center().border_t_1().border_color(v.c.line)
    .child(hint(v))
    .child(windowButton(v, "pb-ask-no", t(lang, "secret.ask.no"), { enabled: idle, onClick: (_e, cx) => h.no(cx) }))
    .when(m.allowAlways, (x) => x.child(windowButton(v, "pb-ask-always", t(lang, "secret.ask.always"), { enabled: idle, onClick: (_e, cx) => h.always(cx) })))
    .child(windowButton(v, "pb-ask-once", t(lang, "secret.ask.once"), { primary: true, enabled: idle, onClick: (_e, cx) => h.once(cx) }));
}

export function secretAskView(m, tk, lang, h) {
  const c = tk.color;
  const v = { m, tk, lang, h, c };
  return v_flex().id("pb-ask").w_full().bg(c.panel).text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .when(Boolean(m.handle), (x) => x.track_focus(m.handle))
    .on_key_down((e, cx) => h.keys(e, cx))
    .child(h_flex().h(HEAD_H).flex_none().px(16).items_center().text_size(TEXT.title).font_weight(600)
      .child(div().flex_1().child(t(lang, "secret.ask.title")))
      .child(div().id("pb-ask-x").flex().cursor_pointer().child(icon("x", c.fg3, tk)).on_click((_e, cx) => h.close(cx))))
    .child(v_flex().px(16).pb(16).gap(12)
      .child(who(v))
      .when(m.changed, (x) => x.child(warning(v)))
      .child(field(v, t(lang, "secret.ask.command"), commandBlock(v)))
      .child(field(v, t(lang, "secret.ask.secret"), linesBox(v, "pb-ask-secret", m.variables))))
    .child(footer(v));
}
