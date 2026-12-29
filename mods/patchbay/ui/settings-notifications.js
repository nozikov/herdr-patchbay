import { h_flex, v_flex } from "gpui-base";
import { div } from "gpui-kit";
import { editHerdrSettings, resetSection, undoReset, soundPick } from "../lib/settings.js";
import { tilde } from "../lib/new-session.js";
import { toggle, settingRow, sectionHeading, sectionNote, button, keyed, segmented } from "./controls.js";
import { editConfig } from "../lib/json-edit.js";
import { NOTICE_KEEPS } from "../lib/config.js";

const MONO = "JetBrains Mono";
const HERDR_SOUND_ROWS = [["blocked", "settings.notif.blocked"], ["done", "settings.notif.done"]];
const SOUNDS_AFTER_RESET = { enabled: true, done: null, blocked: null };

const keepLabel = (t, keep) => (keep ? t("settings.notif.keep.s", { n: keep }) : t("settings.notif.keep.close"));

function popupRows(ctx) {
  const { t, tk, config } = ctx;
  const save = (key) => (v, _e, cx) => ctx.save((raw) => editConfig(raw, ["notices", key], v), cx);
  return [
    sectionHeading(t("settings.notif.popup"), tk),
    settingRow(t("settings.notif.keep"), t("settings.notif.keep.sub"),
      segmented("pb-notif-keep", NOTICE_KEEPS.map((k) => [k, keepLabel(t, k)]), config.notices.keep, save("keep"), tk), tk, "settings.notif.keep"),
    settingRow(t("settings.notif.merge"), t("settings.notif.merge.sub"),
      toggle("pb-notif-merge", config.notices.merge, save("merge"), tk), tk, "settings.notif.merge"),
  ];
}

export const notifications = {
  id: "notifications",
  title: (t) => t("settings.section.notifications"),

  render(ctx) {
    const { t, tk, state } = ctx;
    const c = tk.color;
    const sounds = ctx.herdr.sounds;
    state.err ??= {};
    const saveSounds = (change, cx) => ctx.saveHerdr((raw) => editHerdrSettings(raw, { sounds: change }), cx);
    const choose = (key) => (_e, cx) => {
      if (state.picking) return;
      state.picking = true;
      state.err[key] = null;
      cx.spawn(async (cx) => {
        try {
          const r = soundPick(await ctx.pickSound(t("settings.notif.pick")));
          if (r?.error) state.err[key] = r.error;
          else if (r?.path) await saveSounds({ [key]: r.path }, cx);
        } finally {
          state.picking = false;
          cx.notify();
        }
      });
    };

    const soundRow = ([key, label]) => {
      const file = sounds[key];
      const sub = state.err[key]
        ? div().text_size(12).line_height("16px").text_color(c.wait).child(t(state.err[key]))
        : div().text_size(12).line_height("16px").text_color(c.fg2).truncate()
          .when(Boolean(file), (x) => x.font_family(MONO).text_size(11))
          .child(file ? tilde(file, ctx.home) : t("settings.notif.bundled"));
      return keyed(h_flex().min_h(48).py(6).gap(12).items_center().border_b_1().border_color(c.lineSoft)
        .child(v_flex().flex_1().min_w(0).child(div().text_size(13).text_color(c.fg).child(t(label))).child(sub))
        .child(h_flex().gap(8).items_center()
          .child(button(`pb-notif-play-${key}`, t("settings.notif.test"), { ghost: true, onClick: () => ctx.playSound(key) }, tk))
          .when(Boolean(file), (x) => x.child(button(`pb-notif-default-${key}`, t("settings.notif.default"), { ghost: true,
            onClick: (_e, cx) => { state.err[key] = null; saveSounds({ [key]: null }, cx); } }, tk)))
          .child(button(`pb-notif-choose-${key}`, t("settings.notif.choose"), { enabled: !state.picking, onClick: choose(key) }, tk))), label);
    };

    return [
      sectionHeading(t("settings.notif.sounds"), tk, { first: true }),
      sectionNote(t("settings.notif.sounds.sub"), tk),
      settingRow(t("settings.notif.enabled"), t("settings.notif.enabled.sub"),
        toggle("pb-notif-enabled", sounds.enabled, (on, _e, cx) => saveSounds({ enabled: on }, cx), tk), tk, "settings.notif.enabled"),
      ...HERDR_SOUND_ROWS.map(soundRow),
      ...popupRows(ctx),
      sectionHeading(t("settings.notif.queue"), tk),
      settingRow(t("settings.sidebar.highlight"), t("settings.notif.highlight.sub"),
        button("pb-notif-highlight", t("settings.section.sidebar"), { onClick: (_e, cx) => ctx.goto("sidebar", cx) }, tk), tk, "settings.sidebar.highlight"),
      sectionHeading(t("settings.notif.herdr.head"), tk),
      settingRow(t("settings.notif.herdr"), t("settings.notif.herdr.sub"),
        button("pb-notif-herdr", t("settings.notif.herdr.open"), { onClick: () => { ctx.close(); ctx.run("app.settings", { section: "alerts" }); } }, tk), tk, "settings.notif.herdr"),
    ];
  },

  reset: (raw) => resetSection(raw, "notifications"),

  async afterReset(ctx, cx) {
    let before = null;
    const r = await ctx.saveHerdr((raw) => { before = raw; return editHerdrSettings(raw, { sounds: SOUNDS_AFTER_RESET }); }, cx);
    if (ctx.state.err) ctx.state.err = {};
    return r.changed && typeof r.text === "string" ? { herdr: { before, after: r.text } } : null;
  },

  async undoReset(ctx, cx, undo) {
    if (undo.herdr) await ctx.saveHerdr(undoReset(undo.herdr.before, undo.herdr.after), cx);
  },
};
