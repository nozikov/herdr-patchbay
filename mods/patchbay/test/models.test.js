import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLAUDE_MODELS, CLAUDE_EFFORTS, agentFlags, nameFlags, hasEffort, validModel, claudeModels, parseKnownModels, KNOWN_MODELS_SCRIPT } from "../lib/models.js";
import { menuFor } from "../../patchbay-chat/agent.js";

test("the model table is a copy of patchbay-chat's agents/claude/config.js (ids, names, which take an effort, the efforts): mods cannot import each other", () => {
  const chat = menuFor("claude", null).models;
  assert.deepEqual(CLAUDE_MODELS.map((m) => ({ id: m.id, name: m.name, efforts: m.effort === false ? [] : CLAUDE_EFFORTS })),
    chat.map((m) => ({ id: m.id, name: m.name, efforts: m.efforts })));
});

test("flags: --model and --effort for Claude; empty: none; Codex and others: none, Codex starts on its own default (its model list is its own cache, read only while a session runs)", () => {
  assert.deepEqual(agentFlags("claude", { defaultModel: "opus", defaultEffort: "high" }), ["--model", "opus", "--effort", "high"]);
  assert.deepEqual(agentFlags("claude", { defaultModel: "", defaultEffort: "max" }), ["--effort", "max"]);
  assert.deepEqual(agentFlags("claude", { defaultModel: "sonnet", defaultEffort: "" }), ["--model", "sonnet"]);
  assert.deepEqual(agentFlags("claude", { defaultModel: "", defaultEffort: "" }), []);
  assert.deepEqual(agentFlags("claude", undefined), []);
  assert.deepEqual(agentFlags("codex", { defaultModel: "opus", defaultEffort: "high" }), []);
  assert.deepEqual(agentFlags("opencode", { defaultModel: "opus" }), []);
});

test("flags: Haiku takes no effort (effort: false); the agent's default model (\"\") may; an effort Claude does not know is left out; a hand-written model id goes as it is", () => {
  assert.deepEqual(agentFlags("claude", { defaultModel: "haiku", defaultEffort: "high" }), ["--model", "haiku"]);
  assert.deepEqual(agentFlags("claude", { defaultModel: "opus", defaultEffort: "turbo" }), ["--model", "opus"]);
  assert.deepEqual(agentFlags("claude", { defaultModel: " claude-opus-5-5 ", defaultEffort: "low" }),
    ["--model", "claude-opus-5-5", "--effort", "low"]);
  assert.equal(hasEffort("haiku"), false);
  assert.equal(hasEffort("opus"), true);
  assert.equal(hasEffort(""), true);
});

test("a model id goes on the command line only when it is one word of letters, digits and . _ : [ ] -, never starting with a dash: a hand-written flag or \"a b\" is never an argument", () => {
  for (const m of ["opus", "opus[1m]", "claude-fable-5-2", "claude-opus-5-5", "gpt-5.1:latest"]) assert.equal(validModel(m), true, m);
  for (const m of ["--dangerously-skip-permissions", "a b", "-m", "opus;rm", "", " ", "$(x)", "opus\n", "~/x"]) assert.equal(validModel(m), false, JSON.stringify(m));
  assert.deepEqual(agentFlags("claude", { defaultModel: "--dangerously-skip-permissions", defaultEffort: "high" }), ["--effort", "high"]);
  assert.deepEqual(agentFlags("claude", { defaultModel: "a b", defaultEffort: "" }), []);
  for (const m of CLAUDE_MODELS) assert.equal(validModel(m.id), true, m.id);
});

test("nameFlags: the session's name is given to an agent that takes one at start (Claude, Pi), trimmed; no name, no flag; an agent without such a flag gets nothing; a name that looks like a flag is never passed", () => {
  assert.deepEqual(nameFlags("claude", " Fix login "), ["--name", "Fix login"]);
  assert.deepEqual(nameFlags("pi", "Fix login"), ["--name", "Fix login"]);
  assert.deepEqual(nameFlags("claude", "  "), []);
  assert.deepEqual(nameFlags("claude", null), []);
  assert.deepEqual(nameFlags("codex", "Fix login"), []);
  assert.deepEqual(nameFlags("opencode", "Fix login"), []);
  assert.deepEqual(nameFlags("claude", "--resume"), []);
});

test("a new Claude version shows by itself: the newest version of each family Claude Code knows, compared as numbers", () => {
  const names = (known) => claudeModels(known).map((m) => m.name);
  assert.deepEqual(names("claude-opus-5-9 claude-opus-5-10 claude-opus-4-5-20251101 claude-fable-6 claude-sonnet-5-6 claude-haiku-5-5"),
    ["Opus 5.10", "Opus 5.10 · 1M", "Fable 6", "Sonnet 5.6", "Haiku 5.5"]);
  assert.equal(claudeModels("claude-fable-6")[2].id, "claude-fable-6");
  assert.deepEqual(claudeModels("claude-opus-6").map((m) => m.id), ["opus", "opus[1m]", "claude-fable-5-2", "sonnet", "haiku"]);
});

test("when Claude Code's file is missing, empty or changed, the built-in versions stand in", () => {
  for (const out of ["", "known\t\n", "known\tgarbage gpt-7 claude-opus\n", undefined]) assert.deepEqual(parseKnownModels(out), claudeModels());
  assert.equal(parseKnownModels("known\tclaude-opus-6\n")[0].name, "Opus 6");
});

test("the script reads only model ids from Claude Code's file, and prints nothing when the file is broken or absent", (t) => {
  const home = mkdtempSync(join(tmpdir(), "patchbay-models-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = () => execFileSync("sh", ["-c", KNOWN_MODELS_SCRIPT], { encoding: "utf8", env: { ...process.env, HOME: home } });
  assert.equal(run(), "");
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ secret: "s", additionalModelCostsCache: { "claude-opus-6": { inputTokens: 1 } } }));
  assert.equal(run(), "known\tclaude-opus-6\n");
  writeFileSync(join(home, ".claude.json"), "{broken");
  assert.equal(run(), "");
});
