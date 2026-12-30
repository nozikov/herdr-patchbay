import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, clickCx } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { SECTION_IDS, resetSection } from "../lib/settings.js";
import { settingRows } from "../lib/find-settings.js";
import { parseConfig } from "../lib/config.js";

const { SECTIONS } = await import("../ui/settings.js");
const { coordinator } = await import("../ui/settings-coordinator.js");

const ROW_KEYS = [
  "settings.co.agent", "settings.co.model", "settings.co.effort", "settings.co.view",
  "settings.co.autoCleanSlate", "settings.co.autoUpdate", "settings.co.typeInto",
];

function makeCtx(config, over = {}) {
  return {
    tk: tokens(true), t: (k, p) => t("ru", k, p), config, raw: "{}", state: {},
    agents: [{ key: "claude", name: "Claude Code" }], codex: null,
    save: async () => ({ ok: true }), ...over,
  };
}

function savingCtx(raw, agents, codex = null) {
  const config = parseConfig(raw, "/h");
  let saved = null, calls = 0;
  const ctx = makeCtx(config, {
    raw, agents, codex,
    save: async (edit) => { calls++; saved = edit(raw); return { ok: true, changed: true, text: saved }; },
  });
  ctx.saved = () => saved;
  ctx.saveCalls = () => calls;
  return ctx;
}

test("settings: the coordinator section sits after Chat, resets to defaults and is found by search", () => {
  assert.equal(SECTION_IDS[SECTION_IDS.indexOf("chat") + 1], "coordinator");
  const section = SECTIONS.find((s) => s.id === "coordinator");
  assert.equal(section, coordinator);
  assert.equal(section.title((k) => t("ru", k)), t("ru", "settings.section.coordinator"));
  assert.equal(section.title((k) => t("en", k)), t("en", "settings.section.coordinator"));
  const raw = JSON.stringify({
    language: "ru",
    chat: { defaultModel: "haiku" },
    coordinator: { agent: "codex", limit: 9, start: false },
  }, null, 2);
  const after = JSON.parse(resetSection(raw, "coordinator"));
  assert.deepEqual(after.coordinator, { limit: 9, start: false });
  assert.equal(after.language, "ru");
  assert.deepEqual(after.chat, { defaultModel: "haiku" });
  const rows = settingRows("ru").filter((r) => r.section === "coordinator");
  assert.deepEqual(rows.map((r) => r.id), ROW_KEYS);
  for (const row of rows) assert.equal(row.meta, "Настройки › Координатор", row.id);
});

test("settings: resetting the coordinator keeps the old start keys, so a limit saved before sessionStarts survives", () => {
  const raw = JSON.stringify({ language: "ru", coordinator: { agent: "pi", limit: 10, start: false }, sessionStarts: { on: true } });
  const saved = JSON.parse(coordinator.reset(raw));
  assert.deepEqual(saved, { language: "ru", coordinator: { limit: 10, start: false }, sessionStarts: { on: true } });
  assert.equal(parseConfig(JSON.stringify(saved), "/h").sessionStarts.limit, 10);
});

test("settings: picking another agent for the coordinator resets its model and effort to «as the agent»", () => {
  const raw = JSON.stringify({ coordinator: { agent: "claude", model: "opus", effort: "max" } }, null, 2);
  const ctx = savingCtx(raw, [{ key: "claude", name: "Claude Code" }, { key: "codex", name: "Codex" }]);
  ctx.state.list = "agent";
  reset();
  coordinator.render(ctx);
  state.clicks["pb-co-agent-codex"]({}, clickCx());
  const co = parseConfig(ctx.saved(), "/h").coordinator;
  assert.equal(co.agent, "codex");
  assert.equal(co.model, "default");
  assert.equal(co.effort, "default");
  assert.equal(ctx.saveCalls(), 1);
});

test("settings: picking a model the saved effort does not fit resets the effort", () => {
  const claudeRaw = JSON.stringify({ coordinator: { agent: "claude", model: "opus", effort: "high" } }, null, 2);
  const claude = [{ key: "claude", name: "Claude Code" }];
  let ctx = savingCtx(claudeRaw, claude);
  ctx.state.list = "model";
  reset();
  coordinator.render(ctx);
  state.clicks["pb-co-model-haiku"]({}, clickCx());
  let co = parseConfig(ctx.saved(), "/h").coordinator;
  assert.equal(co.model, "haiku");
  assert.equal(co.effort, "default");

  ctx = savingCtx(claudeRaw, claude);
  ctx.state.list = "model";
  reset();
  coordinator.render(ctx);
  state.clicks["pb-co-model-sonnet"]({}, clickCx());
  co = parseConfig(ctx.saved(), "/h").coordinator;
  assert.equal(co.model, "sonnet");
  assert.equal(co.effort, "high");

  const codex = { model: "pro", effort: null, models: [
    { id: "pro", name: "Pro", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: null },
    { id: "fast", name: "Fast", efforts: ["low", "medium"], defaultEffort: null },
  ] };
  const codexRaw = JSON.stringify({ coordinator: { agent: "codex", model: "pro", effort: "xhigh" } }, null, 2);
  ctx = savingCtx(codexRaw, [{ key: "codex", name: "Codex" }], codex);
  ctx.state.list = "model";
  reset();
  coordinator.render(ctx);
  state.clicks["pb-co-model-fast"]({}, clickCx());
  co = parseConfig(ctx.saved(), "/h").coordinator;
  assert.equal(co.model, "fast");
  assert.equal(co.effort, "default");
});

test("settings: coordinator model ignores Chat defaults and keeps an uninstalled agent as an option", () => {
  const config = parseConfig(JSON.stringify({
    chat: { defaultModel: "haiku", defaultEffort: "max" },
    coordinator: { agent: "claude", model: "default" },
  }), "/h");
  const ctx = makeCtx(config);
  reset();
  coordinator.render(ctx);
  assert.ok(state.ids.includes("pb-co-effort"), "Chat Haiku does not hide the coordinator's effort row");
  ctx.config = parseConfig(JSON.stringify({ coordinator: { agent: "antigravity" } }), "/h");
  ctx.state.list = "agent";
  reset();
  coordinator.render(ctx);
  assert.ok(state.ids.includes("pb-co-agent-antigravity"), "saved uninstalled agent stays in the list");
});
