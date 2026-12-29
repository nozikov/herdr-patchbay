import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resetSection } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { CLAUDE_MODELS, CLAUDE_EFFORTS, hasEffort, modelLabel, validModel } from "../lib/models.js";
import { segmented, select, toggle, settingRow, sectionHeading } from "./controls.js";
import { defaultAgentFor } from "../lib/agent-pick.js";

const AGENTS = ["claude", "codex", "opencode"];
const AGENTS_OWN_DEFAULT = "default";

function browserToggles({ tk, config, browsers }, save) {
  const on = config.chat.linkBrowsers;
  return v_flex().flex_none().gap(8).children((browsers ?? []).map((b) => h_flex().justify_end().gap(8).items_center()
    .when(Boolean(b.icon), (x) => x.child(image(b.icon).size(tk.size.icon).flex_none()))
    .child(div().flex_1().text_size(12).text_color(tk.color.fg).child(b.name))
    .child(toggle(`pb-chat-browser-${b.key}`, on.includes(b.key), (now, e, cx) => save(now ? [...on, b.key] : on.filter((k) => k !== b.key), e, cx), tk))));
}

export const chat = {
  id: "chat",
  title: (t) => t("settings.section.chat"),

  render(ctx) {
    const { t, tk, config, state } = ctx;
    const ch = config.chat;
    const save = (path) => (v, _e, cx) => ctx.save((raw) => editConfig(raw, path, v === AGENTS_OWN_DEFAULT || v === "" ? undefined : v), cx);
    const known = ctx.claude ?? CLAUDE_MODELS;
    const models = [{ value: AGENTS_OWN_DEFAULT, label: t("settings.chat.model.default") },
      ...known.map((m) => ({ value: m.id, label: m.name }))];
    state.saveModel = (v, e, cx) => {
      if (v !== AGENTS_OWN_DEFAULT && v !== "" && !validModel(v)) { state.err = "settings.chat.err.model"; cx.notify(); return; }
      state.err = null;
      save(["chat", "defaultModel"])(v, e, cx);
    };
    const badModel = Boolean(ch.defaultModel) && !validModel(ch.defaultModel);
    if (ch.defaultModel && !models.some((m) => m.value === ch.defaultModel)) models.push({ value: ch.defaultModel, label: modelLabel(known, ch.defaultModel) });
    const effort = () => hasEffort(ch.defaultModel)
      ? segmented("pb-chat-effort", [AGENTS_OWN_DEFAULT, ...CLAUDE_EFFORTS].map((v) => [v, t(`settings.effort.${v}`)]),
        ch.defaultEffort || AGENTS_OWN_DEFAULT, save(["chat", "defaultEffort"]), tk)
      : div().text_size(12).text_color(tk.color.fg3).child(t("settings.chat.effort.none"));

    return [
      sectionHeading(t("settings.chat.view"), tk, { first: true }),
      settingRow(t("settings.chat.defaultView"), t("settings.chat.defaultView.sub"),
        segmented("pb-chat-view", [["terminal", t("view.terminal")], ["chat", t("view.chat")]], ch.defaultView,
          save(["chat", "defaultView"]), tk), tk, "settings.chat.defaultView"),
      sectionHeading(t("settings.chat.agent"), tk),
      settingRow(t("settings.chat.defaultAgent"), t("settings.chat.defaultAgent.sub"),
        segmented("pb-chat-agent", AGENTS.map((a) => [a, t(`settings.agent.${a}`)]), defaultAgentFor(config, ctx.programs), save(["defaultAgent"]), tk), tk, "settings.chat.defaultAgent"),
      settingRow(t("settings.chat.model"), badModel || state.err ? t(state.err ?? "settings.chat.err.model") : t("settings.chat.model.sub"),
        select("pb-chat-model", {
          value: ch.defaultModel || AGENTS_OWN_DEFAULT, open: state.list === "model", width: 176, options: models,
          onToggle: (_e, cx) => { state.list = state.list === "model" ? null : "model"; cx.notify(); },
          onPick: (v, e, cx) => { state.list = null; state.saveModel(v, e, cx); cx.notify(); },
        }, tk), tk, "settings.chat.model"),
      settingRow(t("settings.chat.effort"), t("settings.chat.effort.sub"), effort(), tk, "settings.chat.effort"),
      sectionHeading(t("settings.chat.links"), tk),
      settingRow(t("settings.chat.browsers"), t("settings.chat.browsers.sub"), browserToggles(ctx, save(["chat", "linkBrowsers"])), tk, "settings.chat.browsers"),
      sectionHeading(t("settings.chat.phrases"), tk),
      settingRow(t("settings.chat.quick"), t("settings.chat.quick.sub"), toggle("pb-chat-quick", false, () => {}, tk, { disabled: true }), tk, "settings.chat.quick"),
    ];
  },

  reset: (raw) => resetSection(raw, "chat"),
};
