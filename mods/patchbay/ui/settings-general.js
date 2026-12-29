import { InputState, h_flex } from "gpui-base";
import { div } from "gpui-kit";
import {
  editHerdrSettings, resetSection, undoReset, clampWidth, SIDEBAR_DEFAULT, SIDEBAR_MIN, SIDEBAR_MAX,
} from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { segmented, select, textInput, settingRow, sectionHeading } from "./controls.js";
import { SLEEP_AFTER } from "../lib/sleep-after.js";
import { ACCESS } from "../lib/access.js";

const SELECT_WIDTH = 176;
const LAUNCH = ["nothing", "last", "waiting"];

function listSelect(ctx, id, path, options) {
  const { state, config, tk } = ctx;
  return select(`pb-gen-${id}`, { value: config[path], open: state.list === id, width: SELECT_WIDTH, options,
    onToggle: (_e, cx) => { state.list = state.list === id ? null : id; cx.notify(); },
    onPick: (v, _e, cx) => { state.list = null; ctx.save((raw) => editConfig(raw, [path], v), cx); cx.notify(); } }, tk);
}

function sleepRows(ctx) {
  const { t, tk } = ctx;
  return [sectionHeading(t("settings.sleep.title"), tk),
    settingRow(t("settings.sleep.after"), t("settings.sleep.after.sub"),
      listSelect(ctx, "sleep", "sleepAfter", SLEEP_AFTER.map((v) => ({ value: v, label: t(`settings.sleep.${v}`) }))), tk, "settings.sleep.after")];
}

export const general = {
  id: "general",
  title: (t) => t("settings.section.general"),

  init(ctx) {
    const s = InputState.new({ value: String(ctx.sidebar?.px ?? SIDEBAR_DEFAULT) });
    s.set_min(SIDEBAR_MIN);
    s.set_max(SIDEBAR_MAX);
    s.on("submit", (_e, cx) => ctx.state.applyWidth?.(cx));
    s.on("blur", (_e, cx) => { ctx.state.widthFocus = false; ctx.state.applyWidth?.(cx); cx.notify(); });
    s.on("focus", (_e, cx) => { ctx.state.widthFocus = true; cx.notify(); });
    ctx.state.inputs = { width: s };
  },

  render(ctx) {
    const { t, tk, config, state } = ctx;
    const save = (path) => (v, _e, cx) => ctx.save((raw) => editConfig(raw, path, v), cx);
    const width = state.inputs.width;
    if (!state.widthFocus && width.value() !== String(ctx.sidebar.px)) width.set_value(String(ctx.sidebar.px));
    state.applyWidth = (cx) => {
      const px = clampWidth(width.value());
      if (px === null) { width.set_value(String(ctx.sidebar.px)); return; }
      width.set_value(String(px));
      if (px !== ctx.sidebar.px) ctx.setSidebarWidth(px, cx);
    };

    return [
      sectionHeading(t("settings.general.appearance"), tk, { first: true }),
      settingRow(t("settings.general.language"), t("settings.general.language.sub"),
        segmented("pb-gen-lang", [["en", t("settings.lang.en")], ["ru", t("settings.lang.ru")]], config.language, save(["language"]), tk), tk, "settings.general.language"),
      settingRow(t("settings.general.theme"), t("settings.general.theme.sub"),
        segmented("pb-gen-theme", ["system", "light", "dark"].map((v) => [v, t(`settings.theme.${v}`)]), ctx.herdr.appearance,
          (v, _e, cx) => ctx.saveHerdr((raw) => editHerdrSettings(raw, { appearance: v }), cx), tk), tk, "settings.general.theme"),
      settingRow(t("settings.general.light"), t("settings.general.light.sub"),
        segmented("pb-gen-light", ["warm", "neutral"].map((v) => [v, t(`settings.light.${v}`)]), ctx.herdr.light ?? "warm",
          (v, _e, cx) => ctx.setLight(v, cx), tk), tk, "settings.general.light"),
      settingRow(t("settings.general.density"), t("settings.general.density.sub"),
        segmented("pb-gen-density", [["compact", t("settings.density.compact")], ["normal", t("settings.density.normal")]],
          config.density, save(["density"]), tk), tk, "settings.general.density"),
      settingRow(t("settings.general.width"), t("settings.general.width.sub"),
        h_flex().gap(4).items_center()
          .child(textInput("pb-gen-width", width, { focused: Boolean(state.widthFocus), mono: true, width: 56 }, tk))
          .child(div().text_size(12).text_color(tk.color.fg3).child(t("settings.px"))), tk, "settings.general.width"),
      sectionHeading(t("settings.general.agents"), tk),
      settingRow(t("settings.general.access"), t("settings.general.access.sub"),
        segmented("pb-gen-access", ACCESS.map((v) => [v, t(`new.perm.${v}`)]), config.access, save(["access"]), tk), tk, "settings.general.access"),
      sectionHeading(t("settings.general.startup"), tk),
      settingRow(t("settings.general.launch"), t("settings.general.launch.sub"),
        listSelect(ctx, "launch", "startup", LAUNCH.map((v) => ({ value: v, label: t(`settings.launch.${v}`) }))), tk, "settings.general.launch"),
      ...sleepRows(ctx),
    ];
  },

  reset: (raw) => resetSection(raw, "general"),

  async afterReset(ctx, cx) {
    const undo = { width: ctx.sidebar.px };
    let before = null;
    const r = await ctx.saveHerdr((raw) => { before = raw; return editHerdrSettings(raw, { appearance: "dark" }); }, cx);
    if (r.changed && typeof r.text === "string") undo.herdr = { before, after: r.text };
    ctx.state.inputs?.width.set_value(String(SIDEBAR_DEFAULT));
    if (ctx.sidebar.px !== SIDEBAR_DEFAULT) ctx.setSidebarWidth(SIDEBAR_DEFAULT, cx);
    return undo;
  },

  async undoReset(ctx, cx, undo) {
    if (undo.herdr) await ctx.saveHerdr(undoReset(undo.herdr.before, undo.herdr.after), cx);
    if (Number.isFinite(undo.width) && undo.width !== SIDEBAR_DEFAULT) {
      ctx.state.inputs?.width.set_value(String(undo.width));
      ctx.setSidebarWidth(undo.width, cx);
    }
  },
};
