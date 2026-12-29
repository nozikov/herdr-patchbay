import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { field, input, windowButton, projectSelect, listWidthOf, BODY_PAD } from "./new-session.js";

export const SESSION_SETTINGS_WIDTH = 448;

function who(v) {
  const { m, c, tk } = v;
  return h_flex().gap(8).items_center()
    .child(signal(m.state, tk, glyphOf(m.program), m.id))
    .child(div().flex_none().font_weight(500).text_color(c.fg2).child(m.program?.name ?? ""))
    .when(Boolean(m.branch), (x) => x.child(div().flex_1().min_w(0).truncate().font_family(tk.font.mono).text_size(11)
      .text_color(c.fg3).child(m.branch)));
}

function taskField(v) {
  const { m, c, lang } = v;
  const note = m.taskGuessed ? t(lang, "session.settings.guessed") : true;
  const under = m.inputs.task.value().trim() ? m.taskTitle : t(lang, "session.settings.noTask");
  return v_flex().gap(4)
    .child(field(v, t(lang, "new.task"), input(v, "task", true), note))
    .when(Boolean(under), (x) => x.child(div().truncate().text_size(12).text_color(c.fg3).child(under)));
}

function fields(v) {
  const { m, lang } = v;
  const head = [who(v), field(v, t(lang, "new.name"), input(v, "name")), taskField(v)];
  if (m.fixedProject) return head;
  return [
    ...head,
    field(v, t(lang, "new.project"), projectSelect({ ...v, m: { ...m, canCreateProject: false } }, listWidthOf(SESSION_SETTINGS_WIDTH))),
  ];
}

function footer(v) {
  const { m, c, lang, h } = v;
  return h_flex().flex_none().px(16).py(12).gap(8).items_center().border_t_1().border_color(c.line)
    .child(div().flex_1())
    .child(windowButton(v, "pb-ss-cancel", t(lang, "new.cancel"), { onClick: (_e, cx) => h.close(cx) }))
    .child(windowButton(v, "pb-ss-save", t(lang, "session.settings.save"), { primary: true, enabled: m.changed, onClick: (_e, cx) => h.save(cx) }));
}

export function sessionSettingsView(m, tk, lang, h) {
  const v = { m, tk, lang, h, c: tk.color };
  const { c } = v;
  return v_flex().id("pb-ss").w_full().bg(c.panel).text_color(c.fg).font_family("Inter").text_size(13)
    .on_key_down((e, cx) => h.keys(e, cx))
    .child(h_flex().h(48).flex_none().px(16).items_center().text_size(14).font_weight(600)
      .child(div().flex_1().child(t(lang, "session.settings.title")))
      .child(div().id("pb-ss-x").flex().cursor_pointer().child(icon("x", c.fg3, tk)).on_click((_e, cx) => h.close(cx))))
    .child(v_flex().px(BODY_PAD).pb(BODY_PAD).gap(12).children(fields(v)))
    .child(footer(v));
}
