import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeModels } from "../lib/models.js";
import { PERMS, hasLaunch, launchFlags, launchView, fitPick, CODEX_DEFAULTS_SCRIPT, parseCodexDefaults } from "../lib/launch.js";
import { parseDefaults } from "../../patchbay-chat/agent.js";
import { defaultsScript } from "../../patchbay-chat/agents/codex/config.js";

const FULL = { perm: "full", model: null, effort: null };
const CACHE = JSON.stringify({ models: [
  { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list",
    supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }, { effort: "ultra" }], default_reasoning_level: "low" },
  { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide", supported_reasoning_levels: [] },
  { slug: "gpt-mini", display_name: "GPT-Mini", visibility: "list", supported_reasoning_levels: [] },
] });
const CODEX_OUT = `model\t"gpt-6.2-sol"\nmodel_reasoning_effort\t"high"\ncatalog\t${CACHE}\n`;
const CODEX = parseCodexDefaults(CODEX_OUT);

test("the Codex defaults script and its parsing are the chat's (mods cannot import each other)", () => {
  assert.equal(CODEX_DEFAULTS_SCRIPT, defaultsScript);
  const chat = parseDefaults("codex", CODEX_OUT);
  assert.deepEqual(CODEX, { model: chat.model, effort: chat.effort,
    models: chat.models.map((m) => ({ id: m.id, name: m.label, efforts: m.efforts, defaultEffort: m.defaultEffort })) });
  assert.deepEqual(parseCodexDefaults(""), { model: null, effort: null, models: [] });
});

test("a Codex models cache that is not what it should be gives no models, in the sidebar and in the chat, and breaks neither", () => {
  for (const cache of ['{"models":{"a":1}}', '{"models":"x"}', '{"models":[null]}', "[]", "null", "{"]) {
    assert.deepEqual(parseCodexDefaults(`catalog\t${cache}\n`).models, [], cache);
    assert.deepEqual(parseDefaults("codex", `catalog\t${cache}\n`).models ?? [], [], cache);
  }
});

test("permissions: each mode's flags for Claude and Codex, full access first", () => {
  assert.deepEqual(Object.fromEntries(PERMS.claude.map((p) => [p.id, p.argv])), {
    full: ["--dangerously-skip-permissions"], auto: ["--permission-mode", "auto"], edits: ["--permission-mode", "acceptEdits"],
    plan: ["--permission-mode", "plan"], ask: ["--permission-mode", "manual"] });
  assert.deepEqual(Object.fromEntries(PERMS.codex.map((p) => [p.id, p.argv])), {
    full: ["--dangerously-bypass-approvals-and-sandbox"], review: ["--approve-for-me"],
    ask: ["-s", "workspace-write", "-a", "on-request"], read: ["-s", "read-only"] });
  assert.equal(hasLaunch("claude"), true);
  assert.equal(hasLaunch("codex"), true);
  assert.equal(hasLaunch("opencode"), false);
  assert.equal(hasLaunch("pi"), false);
});

test("flags: Claude with nothing picked keeps the settings' model and effort after the permission", () => {
  const chat = { defaultModel: "sonnet", defaultEffort: "low" };
  assert.deepEqual(launchFlags("claude", FULL, chat), ["--dangerously-skip-permissions", "--model", "sonnet", "--effort", "low"]);
  assert.deepEqual(launchFlags("claude", { ...FULL, perm: "plan" }, {}), ["--permission-mode", "plan"]);
});

test("flags: a picked model or effort replaces the settings' one, never doubles it", () => {
  const chat = { defaultModel: "sonnet", defaultEffort: "low" };
  assert.deepEqual(launchFlags("claude", { perm: "full", model: "opus", effort: null }, chat),
    ["--dangerously-skip-permissions", "--model", "opus", "--effort", "low"]);
  assert.deepEqual(launchFlags("claude", { perm: "full", model: null, effort: "max" }, chat),
    ["--dangerously-skip-permissions", "--model", "sonnet", "--effort", "max"]);
});

test("flags: Haiku takes no effort, even one left from the model picked before", () => {
  assert.deepEqual(launchFlags("claude", { perm: "auto", model: "haiku", effort: "high" }, { defaultEffort: "low" }),
    ["--permission-mode", "auto", "--model", "haiku"]);
});

test("flags: Codex gets -m and the effort as a config override; nothing picked adds nothing but the permission", () => {
  assert.deepEqual(launchFlags("codex", { perm: "review", model: "gpt-6.2-sol", effort: "ultra" }, { defaultModel: "opus" }),
    ["--approve-for-me", "-m", "gpt-6.2-sol", "-c", 'model_reasoning_effort="ultra"']);
  assert.deepEqual(launchFlags("codex", FULL, { defaultModel: "opus" }), ["--dangerously-bypass-approvals-and-sandbox"]);
});

test("flags: no pick (a launch outside the window) is the old argv; an agent without these fields too", () => {
  assert.deepEqual(launchFlags("claude", null, { defaultModel: "opus" }), ["--model", "opus"]);
  assert.deepEqual(launchFlags("codex", null, {}), []);
  assert.deepEqual(launchFlags("opencode", FULL, {}), []);
});

test("flags: an unknown permission id falls back to asking", () => {
  assert.deepEqual(launchFlags("codex", { perm: "nope", model: null, effort: null }, {}), ["-s", "workspace-write", "-a", "on-request"]);
});

test("view: Claude shows its permissions with flags, its models and the settings' model and effort as the own ones", () => {
  const v = launchView("claude", FULL, { chat: { defaultModel: "opus", defaultEffort: "high" }, codex: null });
  assert.deepEqual(v.perms[0], { id: "full", flag: "--dangerously-skip-permissions" });
  assert.equal(v.perm, "full");
  assert.equal(v.ownModel, "Opus 5.6");
  assert.equal(v.ownEffort, "high");
  assert.deepEqual(v.efforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(v.models.at(-1).id, "haiku");
});

test("view: Haiku picked or set has no efforts", () => {
  assert.deepEqual(launchView("claude", { ...FULL, model: "haiku" }, { chat: {}, codex: null }).efforts, []);
  assert.deepEqual(launchView("claude", FULL, { chat: { defaultModel: "haiku" }, codex: null }).efforts, []);
});

test("view: Codex lists the cache's models; efforts follow the picked model, else the config's; a model listing none gets the chat's four", () => {
  const own = launchView("codex", FULL, { chat: {}, codex: CODEX });
  assert.deepEqual(own.models, [{ id: "gpt-6.2-sol", name: "GPT-6.2-Sol" }, { id: "gpt-mini", name: "GPT-Mini" }]);
  assert.equal(own.ownModel, "GPT-6.2-Sol");
  assert.equal(own.ownEffort, "high");
  assert.deepEqual(own.efforts, ["low", "high", "ultra"]);
  assert.deepEqual(launchView("codex", { ...FULL, model: "gpt-mini" }, { chat: {}, codex: CODEX }).efforts, ["low", "medium", "high", "xhigh"]);
});

test("view: Codex without its cache still opens, with no models", () => {
  const v = launchView("codex", FULL, { chat: {}, codex: null });
  assert.deepEqual(v.models, []);
  assert.equal(v.ownModel, null);
  assert.equal(launchView("opencode", FULL, { chat: {}, codex: CODEX }), null);
});

test("fitPick: an effort the new model lacks is dropped, one it has is kept", () => {
  const ctx = { chat: {}, codex: CODEX };
  assert.deepEqual(fitPick("claude", { perm: "full", model: "haiku", effort: "high" }, ctx), { perm: "full", model: "haiku", effort: null });
  assert.deepEqual(fitPick("codex", { perm: "full", model: "gpt-6.2-sol", effort: "ultra" }, ctx), { perm: "full", model: "gpt-6.2-sol", effort: "ultra" });
  assert.deepEqual(fitPick("codex", { perm: "full", model: "gpt-6.2-sol", effort: "max" }, ctx), { perm: "full", model: "gpt-6.2-sol", effort: null });
});

test("view: Codex shows the cache's first five models, as the chat's menu, plus the config's and the picked one when further down", () => {
  const many = { model: "m8", effort: null, models: Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, efforts: [], defaultEffort: null })) };
  const ids = (pick) => launchView("codex", pick, { chat: {}, codex: many }).models.map((m) => m.id);
  assert.deepEqual(ids(FULL), ["m0", "m1", "m2", "m3", "m4", "m8"]);
  assert.deepEqual(ids({ ...FULL, model: "m9" }), ["m0", "m1", "m2", "m3", "m4", "m8", "m9"]);
});

test("Claude's models are the ones Claude Code knows; a chosen version that left the list keeps a readable name", () => {
  const claude = claudeModels("claude-opus-6 claude-opus-5-6 claude-fable-5-3");
  const v = launchView("claude", FULL, { chat: { defaultModel: "claude-fable-5-2" }, codex: null, claude });
  assert.deepEqual(v.models.slice(0, 3), [{ id: "opus", name: "Opus 6" }, { id: "opus[1m]", name: "Opus 6 · 1M" }, { id: "claude-fable-5-3", name: "Fable 5.3" }]);
  assert.equal(v.ownModel, "Fable 5.2");
});
