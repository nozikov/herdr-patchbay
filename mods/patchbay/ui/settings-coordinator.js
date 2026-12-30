import { div } from "gpui-kit";
import { OWN, COORDINATOR_DEFAULTS } from "../lib/coordinator-settings.js";
import { resetSection } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { launchView, fitPick } from "../lib/launch.js";
import { CHAT_AGENTS } from "../lib/view.js";
import { updatesAlone } from "../lib/update-rules.js";
import { contextKnown } from "../lib/clean-slate-auto.js";
import { segmented, toggle, settingRow, sectionHeading, sectionNote } from "./controls.js";
import { agentOptions, pickList } from "./settings-pick.js";
import { withCoordinatorAgent } from "../lib/agent-pick.js";

const FULL = "full";

const coordinatorOf = (config) => ({ ...COORDINATOR_DEFAULTS, ...config?.coordinator });
const configPath = (key) => ["coordinator", key];
const chosen = (value) => (value === OWN ? null : value);

function levelText(t, id) {
  const key = `new.effort.${id}`;
  const s = t(key);
  return s === key ? id : s;
}

function pick(v, key, options, value) {
  return pickList(v, key, options, value, (picked, e, cx) => {
    if (key === "agent" && picked !== v.co.agent) {
      v.saveEdits([["agent", picked], ["model", OWN], ["effort", OWN]], e, cx);
    } else if (key === "model") {
      const effort = chosen(v.co.effort);
      const fit = fitPick(v.co.agent, { model: chosen(picked), effort }, v.launchCtx);
      const edits = [["model", picked]];
      if (fit.effort === null && effort !== null) edits.push(["effort", OWN]);
      v.saveEdits(edits, e, cx);
    } else {
      v.save(key)(picked, e, cx);
    }
  });
}

function modelRows(v, l) {
  const { t, tk, co } = v;
  const own = { value: OWN, label: t("settings.effort.default") };
  const models = [own, ...l.models.map((m) => ({ value: m.id, label: m.name }))];
  const rows = [settingRow(t("settings.co.model"), t("settings.co.model.sub"), pick(v, "model", models, co.model), tk, "settings.co.model")];
  if (!l.efforts.length) return rows;
  const efforts = [own, ...l.efforts.map((id) => ({ value: id, label: levelText(t, id) }))];
  return [...rows, settingRow(t("settings.co.effort"), null, pick(v, "effort", efforts, co.effort), tk, "settings.co.effort")];
}

function launchRows(v) {
  const { t, tk, co } = v;
  const l = launchView(co.agent, { perm: FULL, model: chosen(co.model), effort: chosen(co.effort) }, v.launchCtx);
  return [
    sectionHeading(t("settings.co.launch"), tk, { first: true }),
    settingRow(t("settings.co.agent"), t("settings.co.agent.sub"), pick(v, "agent", agentOptions(v.agents, co.agent), co.agent), tk, "settings.co.agent"),
    ...(l ? modelRows(v, l) : []),
    ...(CHAT_AGENTS.includes(co.agent) ? [settingRow(t("settings.co.view"), t("settings.co.view.sub"),
      segmented("pb-co-view", [["chat", t("view.chat")], ["terminal", t("view.terminal")]], co.view, v.save("view"), tk), tk, "settings.co.view")] : []),
  ];
}

function mayRows(v) {
  const { t, tk, co } = v;
  return [
    sectionHeading(t("settings.co.may"), tk),
    settingRow(t("settings.co.typeInto"), t("settings.co.typeInto.sub"), toggle("pb-co-type", co.typeInto, v.save("typeInto"), tk), tk, "settings.co.typeInto"),
    div().mt(12).child(sectionNote(t("settings.co.never"), tk)),
  ];
}

function talkRows(v) {
  const { t, tk, co } = v;
  const cleanSlate = settingRow(t("settings.co.autoCleanSlate"), t("settings.co.autoCleanSlate.sub"),
    toggle("pb-co-clean", co.autoCleanSlate, v.save("autoCleanSlate"), tk), tk, "settings.co.autoCleanSlate");
  const update = settingRow(t("settings.co.autoUpdate"), t("settings.co.autoUpdate.sub"),
    toggle("pb-co-update", co.autoUpdate, v.save("autoUpdate"), tk), tk, "settings.co.autoUpdate");
  const rows = [contextKnown(co.agent) && cleanSlate, updatesAlone(co.agent) && update].filter(Boolean);
  return rows.length ? [sectionHeading(t("settings.co.talk"), tk), ...rows] : [];
}

export const coordinator = {
  id: "coordinator",
  title: (t) => t("settings.section.coordinator"),

  render(ctx) {
    const { t, tk, config, state } = ctx;
    const co = coordinatorOf(config?.coordinator ? withCoordinatorAgent(config, ctx.programs) : config);
    const save = (key) => (value, _e, cx) => ctx.save((raw) => editConfig(raw, configPath(key), value), cx);
    const saveEdits = (edits, _e, cx) => ctx.save((raw) => edits.reduce((out, [key, value]) => editConfig(out, configPath(key), value), raw), cx);
    const v = { t, tk, state, co, save, saveEdits, agents: ctx.agents ?? [], launchCtx: { chat: {}, codex: ctx.codex ?? null, claude: ctx.claude ?? null }, idPrefix: "pb-co" };
    return [...launchRows(v), ...talkRows(v), ...mayRows(v)];
  },

  reset: (raw) => resetSection(raw, "coordinator"),
};
