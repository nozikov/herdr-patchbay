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
const { starts } = await import("../ui/settings-starts.js");

const ROW_KEYS = ["settings.st.on", "settings.st.limit", "settings.st.agent", "settings.st.perm"];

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

test("settings: the starts section sits after Coordinator, resets to defaults and is found by search", () => {
  assert.equal(SECTION_IDS[SECTION_IDS.indexOf("coordinator") + 1], "starts");
  const section = SECTIONS.find((s) => s.id === "starts");
  assert.equal(section, starts);
  assert.equal(section.title((k) => t("ru", k)), t("ru", "settings.section.starts"));
  assert.equal(section.title((k) => t("en", k)), t("en", "settings.section.starts"));
  const raw = JSON.stringify({
    language: "ru",
    chat: { defaultModel: "haiku" },
    coordinator: { agent: "codex", limit: 9, start: false },
    sessionStarts: { on: false, limit: 7 },
  }, null, 2);
  const after = JSON.parse(resetSection(raw, "starts"));
  assert.equal("sessionStarts" in after, false);
  assert.equal(after.language, "ru");
  assert.deepEqual(after.coordinator, { agent: "codex", limit: 9, start: false });
  assert.deepEqual(after.chat, { defaultModel: "haiku" });
  const rows = settingRows("ru").filter((r) => r.section === "starts");
  assert.deepEqual(rows.map((r) => r.id), ROW_KEYS);
  for (const row of rows) assert.equal(row.meta, "Настройки › Запуск сессий", row.id);
});

test("settings: the starts section draws before the config is read and shows the owner's old coordinator limit", () => {
  const ctx = makeCtx(null);
  assert.doesNotThrow(() => starts.init(ctx));
  assert.equal(ctx.state.inputs.limit.value(), "4");
  reset();
  assert.doesNotThrow(() => starts.render(ctx));
  assert.ok(state.texts.includes(t("ru", "settings.st.on")));
  ctx.config = parseConfig(JSON.stringify({ coordinator: { limit: 10 } }), "/h");
  reset();
  starts.render(ctx);
  assert.equal(ctx.state.inputs.limit.value(), "10");
});

test("settings: start rows read the shared rules and save only sessionStarts", () => {
  const legacy = { start: false, limit: 10, sessionAgent: "codex", sessionPerm: "ask", typeInto: false };
  const rules = { on: true, limit: 7, agent: "claude", perm: "review" };
  const raw = JSON.stringify({ coordinator: legacy, sessionStarts: rules });
  const agents = [{ key: "claude", name: "Claude Code" }, { key: "codex", name: "Codex" }];
  for (const [list, id, key, expected] of [
    [null, "pb-st-on", "on", false],
    ["agent", "pb-st-agent-codex", "agent", "codex"],
    ["perm", "pb-st-perm-full", "perm", "full"],
  ]) {
    const ctx = savingCtx(raw, agents);
    starts.init(ctx);
    assert.equal(ctx.state.inputs.limit.value(), "7");
    ctx.state.list = list;
    reset();
    starts.render(ctx);
    assert.ok(state.ids.includes("pb-st-limit"));
    state.clicks[id]({}, clickCx());
    const saved = JSON.parse(ctx.saved());
    assert.deepEqual(saved.coordinator, legacy);
    assert.deepEqual(saved.sessionStarts, { ...rules, [key]: expected });
  }
  const ctx = savingCtx(raw, agents);
  starts.init(ctx);
  starts.render(ctx);
  ctx.state.inputs.limit.set_value("99");
  ctx.state.inputs.limit.fire("submit");
  assert.deepEqual(JSON.parse(ctx.saved()), { coordinator: legacy, sessionStarts: { ...rules, limit: 20 } });
});

test("settings: disabling starts hides its rows independently of coordinator settings", () => {
  const ctx = makeCtx(parseConfig('{"coordinator":{"start":true},"sessionStarts":{"on":false}}', "/h"));
  starts.init(ctx);
  reset();
  starts.render(ctx);
  for (const id of ["pb-st-limit", "pb-st-agent", "pb-st-perm"]) assert.equal(state.ids.includes(id), false);
  assert.ok(state.ids.includes("pb-st-on"));
});

test("settings: resetting the starts section removes sessionStarts only", () => {
  const raw = JSON.stringify({ language: "ru", coordinator: { limit: 10, start: false }, sessionStarts: { limit: 7, on: true } });
  const saved = starts.reset(raw);
  assert.deepEqual(JSON.parse(saved), { language: "ru", coordinator: { limit: 10, start: false } });
});
