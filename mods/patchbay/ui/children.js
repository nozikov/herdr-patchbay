import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { signal } from "./signal.js";
import { button } from "./controls.js";

const MONO = "JetBrains Mono";
const STATES_WITH_A_LIGHT = ["waiting", "working", "done"];

export function childPeekView(m, tk, lang, h) {
  const c = tk.color;
  const mono = tk.font?.mono ?? MONO;
  const steps = m.steps ?? [];
  const step = (s, last) => h_flex().gap(8).items_start()
    .child(div().flex_1().min_w(0).truncate().font_family(mono).text_size(12).text_color(last ? c.fg : c.fg2).child(s.text))
    .when(Boolean(s.at), (x) => x.child(div().flex_none().text_size(11).text_color(c.fg3).child(s.at)));
  return v_flex().id("pb-peek").w_full().bg(c.panel).text_color(c.fg).font_family("Inter").text_size(13)
    .child(h_flex().h(48).flex_none().px(16).gap(8).items_center()
      .when(STATES_WITH_A_LIGHT.includes(m.state), (x) => x.child(signal(m.state, tk, null, m.id)))
      .child(div().flex_1().min_w(0).truncate().text_size(14).font_weight(600).child(m.name))
      .child(div().flex_none().text_size(11).text_color(c.fg3).child(m.what ?? t(lang, "sidebar.child.task")))
      .child(div().id("pb-peek-x").flex().cursor_pointer().child(icon("x", c.fg3, tk)).on_click((_e, cx) => h.close(cx))))
    .child(v_flex().px(16).pb(16).gap(12)
      .when(Boolean(m.task), (x) => x.child(v_flex().gap(4)
        .child(div().text_size(12).font_weight(500).text_color(c.fg2).child(t(lang, "peek.task")))
        .child(div().line_height("18px").whitespace_normal().child(m.task ?? ""))))
      .child(v_flex().gap(4)
        .child(div().text_size(12).font_weight(500).text_color(c.fg2).child(t(lang, "peek.steps")))
        .child(v_flex().p(8).gap(4).rounded(tk.size.r).bg(c.raise)
          .when(steps.length === 0, (x) => x.child(div().text_size(12).text_color(c.fg3).child(t(lang, "peek.none"))))
          .children(steps.map((s, i) => step(s, i === steps.length - 1))))))
    .child(h_flex().flex_none().px(16).py(12).gap(8).items_center().border_t_1().border_color(c.line)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(t(lang, "peek.from", { name: m.parent ?? "" })))
      .when(Boolean(m.canClose), (x) => x.child(button("pb-peek-stop", t(lang, "menu.closeChild"), { onClick: (_e, cx) => h.stop(cx) }, tk)))
      .child(button("pb-peek-open", t(lang, m.kind === "terminal" ? "peek.open.terminal" : "peek.open.session"), { primary: true, onClick: (_e, cx) => h.open(cx) }, tk)));
}
