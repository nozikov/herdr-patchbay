import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { resetSection, undoReset, SECTION_IDS } from "../lib/settings.js";
import { icon } from "./icons.js";
import { sectionHeading, button, rowKeyOf } from "./controls.js";
import { general } from "./settings-general.js";
import { sidebar } from "./settings-sidebar.js";
import { worlds } from "./settings-worlds.js";
import { trackers } from "./settings-trackers.js";
import { secrets } from "./settings-secrets.js";
import { notifications } from "./settings-notifications.js";
import { chat } from "./settings-chat.js";
import { coordinator } from "./settings-coordinator.js";
import { starts } from "./settings-starts.js";
import { shortcuts } from "./settings-shortcuts.js";

const NAV_WIDTH = 208, FOOT = 48, R_PANE = 8, BODY_PAD_Y = 16, FOUND_INSET = 8;

const placeholder = (id, { reset = true } = {}) => ({
  id,
  title: (t) => t(`settings.section.${id}`),
  render: (ctx) => [sectionHeading(ctx.t(`settings.section.${id}`), ctx.tk, { first: true })],
  ...(reset ? { reset: (raw) => resetSection(raw, id) } : {}),
});

const BUILT = { general, sidebar, worlds, trackers, secrets, notifications, chat, coordinator, starts, shortcuts };
export const SECTIONS = Object.freeze(SECTION_IDS.map((id) => BUILT[id] ?? placeholder(id, { reset: id !== "shortcuts" })));

export const loadingSections = (sections, tk, text) =>
  sections.map((s) => ({ ...s, render: () => [div().text_size(12).text_color(tk.color.fg3).child(text)] }));

export async function runReset(section, ctx, cx) {
  if (!section.reset) return null;
  let before = null;
  const r = await ctx.save((raw) => { before = raw; return section.reset(raw); }, cx);
  if (!r.ok) return null;
  const extra = section.afterReset ? (await section.afterReset(ctx, cx)) ?? null : null;
  const config = r.changed ? { before, after: r.text } : null;
  return config || extra ? { config, extra } : null;
}

export async function runUndo(section, ctx, cx, undo) {
  const r = undo.config ? await ctx.save(undoReset(undo.config.before, undo.config.after), cx) : { ok: true };
  if (undo.extra && section.undoReset) await section.undoReset(ctx, cx, undo.extra);
  return r;
}

const foundRow = (row, c, r) => row.bg(c.sel).rounded(r).px(FOUND_INSET).mx(-FOUND_INSET).border_color(c.sel);

function bodyItems(section, m, tk, h) {
  const items = section.render(m.ctx);
  const at = m.find ? items.findIndex((x) => rowKeyOf(x) === m.find) : -1;
  if (at >= 0) h.landed?.(at + 1);
  return items.map((x, i) => (i === at ? foundRow(x, tk.color, tk.size.r) : x).flex_shrink_0());
}

export function settingsView(m, tk, t, h) {
  const c = tk.color;
  const section = m.sections.find((s) => s.id === m.current) ?? m.sections[0];

  const head = h_flex().h(tk.size.head).flex_none().px(12).items_center().bg(c.side).border_b_1().border_color(c.line)
    .child(div().w(16).flex_none())
    .child(div().flex_1().min_w(0).flex().justify_center().font_weight(600).child(t("settings.title")))
    .child(div().id("pb-set-x").flex().flex_none().cursor_pointer().child(icon("x", c.fg3, tk))
      .on_click((_e, cx) => { cx.stop_propagation(); h.close(cx); }));

  const nav = v_flex().w(NAV_WIDTH).flex_none().h_full().p(8).bg(c.side).border_r_1().border_color(c.line)
    .children(m.sections.map((s) => {
      const on = s.id === section.id;
      return h_flex().id(`pb-set-nav-${s.id}`).h(tk.size.row).flex_none().px(8).items_center().rounded(tk.size.r)
        .when(on, (x) => x.bg(c.sel).text_color(c.fg).font_weight(500))
        .when(!on, (x) => x.text_color(c.fg2).cursor_pointer().hover((s2) => s2.bg(c.raise))
          .on_click((_e, cx) => { cx.stop_propagation(); h.pick(s.id, cx); }))
        .child(div().truncate().child(s.title(t)));
    }))
    .child(div().flex_1())
    .child(h_flex().id("pb-set-nav-herdr").h(tk.size.row).flex_none().mt(8).px(8).gap(8).items_center().rounded(tk.size.r)
      .text_color(c.fg2).cursor_pointer().hover((s) => s.bg(c.raise))
      .on_click((_e, cx) => { cx.stop_propagation(); m.ctx.close(); m.ctx.run("app.settings", undefined); })
      .child(div().flex_1().min_w(0).truncate().child(t("settings.herdr.open")))
      .child(icon("chevron-right", c.fg3, tk)));

  const body = v_flex().id("pb-set-body").flex_1().min_w(0).h_full().px(24).overflow_y_scrollbar()
    .when(Boolean(h.scroll), (x) => x.track_scroll(h.scroll))
    .child(div().h(BODY_PAD_Y).flex_none())
    .children(bodyItems(section, m, tk, h))
    .child(div().h(BODY_PAD_Y).flex_none());

  const note = h_flex().flex_1().min_w(0).gap(4).items_center()
    .child(div().min_w(0).truncate().text_color(m.status?.error ? c.wait : c.fg3)
      .child(m.status?.text ?? t(m.undo ? "settings.resetDone" : "settings.applied")))
    .when(Boolean(m.undo), (x) => x.child(div().text_color(c.fg3).child(t("sep")))
      .child(div().id("pb-set-undo").flex_none().text_color(c.acc).cursor_pointer()
        .on_click((_e, cx) => { cx.stop_propagation(); h.undo(cx); }).child(t("settings.undo"))));
  const foot = h_flex().h(FOOT).flex_none().px(16).gap(8).items_center().border_t_1().border_color(c.line).text_size(12)
    .child(note)
    .child(button("pb-set-reset", t("settings.reset"), { ghost: true, enabled: Boolean(section.reset), onClick: (_e, cx) => h.reset(cx) }, tk))
    .child(button("pb-set-open", t("settings.open"), { onClick: (_e, cx) => h.openConfig(cx) }, tk));

  return v_flex().id("pb-set").size_full().overflow_hidden().rounded(R_PANE).border_1().border_color(c.line)
    .bg(c.panel).text_color(c.fg).font_family("Inter").text_size(13)
    .child(head)
    .child(h_flex().flex_1().min_h(0).child(nav).child(body))
    .child(foot);
}
