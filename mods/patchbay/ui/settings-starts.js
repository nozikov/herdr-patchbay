import { InputState } from "gpui-base";
import { OWN, COORDINATOR_DEFAULTS, LIMIT_MIN, LIMIT_MAX, clampLimit } from "../lib/coordinator-settings.js";
import { parseSessionStarts } from "../lib/session-starts.js";
import { resetSection } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { launchView } from "../lib/launch.js";
import { toggle, textInput, settingRow, sectionHeading } from "./controls.js";
import { agentOptions, pickList } from "./settings-pick.js";
import { defaultAgentFor } from "../lib/agent-pick.js";

const startsOf = (config) => parseSessionStarts(config?.sessionStarts, config?.coordinator);
const configPath = (key) => ["sessionStarts", key];

function pick(v, key, options, value) {
  return pickList(v, key, options, value, (picked, e, cx) => v.save(key)(picked, e, cx));
}

function sessionRows(v) {
  const { t, tk, starts, state } = v;
  if (!starts.on) return [];
  const agent = starts.agent === OWN ? v.defaultAgent : starts.agent;
  const l = launchView(agent, { perm: starts.perm }, v.launchCtx);
  const agents = [{ value: OWN, label: t("settings.chat.defaultAgent") }, ...agentOptions(v.agents, starts.agent)];
  return [
    settingRow(t("settings.st.limit"), t("settings.st.limit.sub"),
      textInput("pb-st-limit", state.inputs.limit, { focused: Boolean(state.limitFocus), mono: true, width: 56 }, tk), tk, "settings.st.limit"),
    settingRow(t("settings.st.agent"), t("settings.st.agent.sub"), pick(v, "agent", agents, starts.agent), tk, "settings.st.agent"),
    ...(l ? [settingRow(t("settings.st.perm"), t("settings.st.perm.sub"),
      pick(v, "perm", l.perms.map((p) => ({ value: p.id, label: t(`new.perm.${p.id}`) })), l.perm), tk, "settings.st.perm")] : []),
  ];
}

function limitInput(ctx) {
  const s = InputState.new({ value: String(startsOf(ctx.config).limit) });
  s.set_min(LIMIT_MIN);
  s.set_max(LIMIT_MAX);
  s.on("submit", (_e, cx) => ctx.state.applyLimit?.(cx));
  s.on("blur", (_e, cx) => { ctx.state.limitFocus = false; ctx.state.applyLimit?.(cx); cx.notify(); });
  s.on("focus", (_e, cx) => { ctx.state.limitFocus = true; cx.notify(); });
  return s;
}

export const starts = {
  id: "starts",
  title: (t) => t("settings.section.starts"),

  init(ctx) {
    ctx.state.inputs = { limit: limitInput(ctx) };
  },

  render(ctx) {
    const { t, tk, config, state } = ctx;
    const rules = startsOf(config);
    const save = (key) => (value, _e, cx) => ctx.save((raw) => editConfig(raw, configPath(key), value), cx);
    const limit = state.inputs.limit;
    if (!state.limitFocus && limit.value() !== String(rules.limit)) limit.set_value(String(rules.limit));
    state.applyLimit = (cx) => {
      const n = clampLimit(limit.value());
      limit.set_value(String(n ?? rules.limit));
      if (n !== null && n !== rules.limit) save("limit")(n, null, cx);
    };
    const v = { t, tk, state, starts: rules, save, agents: ctx.agents ?? [], defaultAgent: config ? defaultAgentFor(config, ctx.programs) : COORDINATOR_DEFAULTS.agent,
      launchCtx: { chat: {}, codex: ctx.codex ?? null, claude: ctx.claude ?? null }, idPrefix: "pb-st" };
    return [
      sectionHeading(t("settings.st.rules"), tk, { first: true }),
      settingRow(t("settings.st.on"), t("settings.st.on.sub"), toggle("pb-st-on", rules.on, save("on"), tk), tk, "settings.st.on"),
      ...sessionRows(v),
    ];
  },

  reset: (raw) => resetSection(raw, "starts"),
};
