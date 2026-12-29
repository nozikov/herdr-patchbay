import { test } from "node:test";
import assert from "node:assert/strict";
import { argvFor, keptFlags, shellQuote, commandLine, current, menuFor, rowFor, modelName, parseDefaults } from "../agent.js";

const ID = "0a1b2c3d-4444-4222-8333-444455556666";

test("argvFor claude: kept flags, then --model, --effort, --resume <id>; only what is chosen goes", () => {
  assert.deepEqual(argvFor("claude", ID, { model: "sonnet", effort: "low" }, ["--add-dir", "/x"]),
    ["claude", "--add-dir", "/x", "--model", "sonnet", "--effort", "low", "--resume", ID]);
  assert.deepEqual(argvFor("claude", ID, { model: null, effort: "high" }, []), ["claude", "--effort", "high", "--resume", ID]);
});

test("argvFor codex: resume, kept flags, -m, the effort as a config override, then the id", () => {
  assert.deepEqual(argvFor("codex", "01a1c595-0000-4000-8000-000000000001", { model: "gpt-5.5", effort: "low" }, ["-s", "workspace-write"]),
    ["codex", "resume", "-s", "workspace-write", "-m", "gpt-5.5", "-c", 'model_reasoning_effort="low"', "01a1c595-0000-4000-8000-000000000001"]);
});

test("argvFor without a session to resume: null (a restart would lose the conversation)", () => {
  assert.equal(argvFor("claude", null, { model: "sonnet" }, []), null);
  assert.equal(argvFor("codex", "", { model: "x" }, []), null);
  assert.equal(argvFor("gemini", ID, { model: "x" }, []), null);
});

test("keptFlags claude: keeps permissions, settings, folders; drops model, effort, resume (a bare --resume, the picker, too), --session-id with its value, continue and a first message (a known flag's value is never taken for one)", () => {
  const argv = ["claude", "--permission-mode", "plan", "--model", "opus", "--effort=high", "--resume", "old-id", "--settings", '{"fastMode":true}',
    "--add-dir", "/a b", "-c", "--fork-session", "--dangerously-skip-permissions", "--verbose", "fix the bug"];
  assert.deepEqual(keptFlags("claude", argv),
    ["--permission-mode", "plan", "--settings", '{"fastMode":true}', "--add-dir", "/a b", "--dangerously-skip-permissions", "--verbose"]);
  assert.deepEqual(keptFlags("claude", ["claude", "--resume"]), []);
  assert.deepEqual(keptFlags("claude", ["claude", "--session-id", ID, "--model=sonnet"]), []);
  assert.deepEqual(keptFlags("claude", ["/usr/local/bin/claude", "--append-system-prompt", "it's x"]), ["--append-system-prompt", "it's x"]);
});

test("keptFlags codex: drops resume <id>, --last, the model and effort overrides; keeps sandbox and others", () => {
  const argv = ["codex", "resume", "01a1c595-0000-4000-8000-000000000001", "-m", "gpt-5", "-c", 'model_reasoning_effort="high"',
    "-c", 'service_tier="fast"', "-s", "workspace-write", "--search", "hello"];
  assert.deepEqual(keptFlags("codex", argv), ["-c", 'service_tier="fast"', "-s", "workspace-write", "--search"]);
  assert.deepEqual(keptFlags("codex", ["codex", "resume", "--last", "--model=o3"]), []);
  assert.deepEqual(keptFlags("codex", ["node", "/x/bin/codex", "-a", "on-request"]), ["-a", "on-request"]);
  assert.deepEqual(keptFlags("codex", ["codex", "--approve-for-me", "-m", "gpt-5"]), ["--approve-for-me"]);
  assert.deepEqual(keptFlags("codex", ["codex", "resume", "--dangerously-bypass-approvals-and-sandbox", "-m", "gpt-5", "01a1c595-0000-4000-8000-000000000001"]),
    ["--dangerously-bypass-approvals-and-sandbox"]);
});

test("shellQuote: plain words as they are, anything else in single quotes (zsh globs, spaces, quotes)", () => {
  assert.equal(shellQuote("--model"), "--model");
  assert.equal(shellQuote("snake_case/path.x=1:2@3%4+5,6"), "snake_case/path.x=1:2@3%4+5,6");
  assert.equal(shellQuote("opus[1m]"), "'opus[1m]'");
  assert.equal(shellQuote("/a b"), "'/a b'");
  assert.equal(shellQuote("it's x"), "'it'\\''s x'");
  assert.equal(shellQuote('{"fastMode":true}'), `'{"fastMode":true}'`);
  assert.equal(shellQuote(""), "''");
  assert.equal(shellQuote("a*b"), "'a*b'");
  assert.equal(shellQuote("~/x"), "'~/x'");
});

test("commandLine: one shell line; null when a word can't go on one line (new line, control characters)", () => {
  assert.equal(commandLine(["claude", "--model", "opus[1m]", "--resume", ID]), `claude --model 'opus[1m]' --resume ${ID}`);
  assert.equal(commandLine(["claude", "--append-system-prompt", "a\nb"]), null);
  assert.equal(commandLine(["claude", "x\u0007"]), null);
  assert.equal(commandLine(["claude", "x\u001b[0m"]), null);
  assert.equal(commandLine([]), null);
  assert.equal(commandLine(null), null);
});

test("current claude: the log's model and effort win over the arguments (a /model in the terminal changes what runs); the arguments over the defaults; nothing known, the person's settings", () => {
  const c = current("claude", ["claude", "--model", "sonnet", "--effort", "low"], {}, { model: "opus", effort: "high" });
  assert.equal(c.model, "sonnet");
  assert.equal(c.effort, "low");
  const m = current("claude", ["claude", "--model", "sonnet"], { model: "claude-opus-5-5", effort: "max" }, {});
  assert.equal(m.model, "claude-opus-5-5");
  assert.equal(m.alias, "sonnet");
  assert.equal(m.effort, "max");
  assert.equal(current("claude", ["claude"], {}, { model: "haiku", effort: "medium" }).effort, "medium");
});

test("current codex: the log's model and effort win, then -m and the -c override, else its config", () => {
  const c = current("codex", ["codex", "-m", "gpt-5.5", "-c", 'model_reasoning_effort="low"'], {}, { model: "o3", effort: "high" });
  assert.deepEqual([c.model, c.effort], ["gpt-5.5", "low"]);
  const logged = current("codex", ["codex", "-m", "gpt-5.5", "-c", 'model_reasoning_effort="low"'], { model: "gpt-6", effort: "xhigh" }, { model: "o3", effort: "high" });
  assert.deepEqual([logged.model, logged.effort], ["gpt-6", "xhigh"]);
  assert.deepEqual([current("codex", ["codex"], {}, { model: "o3", effort: "high" }).model], ["o3"]);
});

test("menuFor: only the current agent, models with their levels; no fast or permissions; a long list shows its first five and the one running now", () => {
  const m = menuFor("claude", { effort: "high" });
  assert.equal(m.agent, "claude");
  assert.ok(m.models.some((x) => x.id === "sonnet"));
  assert.deepEqual(m.models[0].efforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(m.models[0].defaultEffort, "high");
  assert.equal("perms" in m, false);
  assert.equal("fast" in m.models[0], false);
  const models = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `m${n}`, label: `M${n}`, efforts: n === 2 ? [] : ["low", "high"], defaultEffort: "low" }));
  const cx = menuFor("codex", { models }, "m7");
  assert.deepEqual(cx.models.map((x) => x.id), ["m1", "m2", "m3", "m4", "m5", "m7"]);
  assert.deepEqual(cx.models[1].efforts, ["low", "medium", "high", "xhigh"]);
  assert.equal(menuFor("gemini", {}), null);
});

test("rowFor: the running model's row (the alias tells Opus from Opus 1M, which the log names alike)", () => {
  assert.equal(rowFor("claude", { model: "claude-sonnet-5-6", alias: null }), "sonnet");
  assert.equal(rowFor("claude", { model: "claude-opus-5-6", alias: "opus[1m]" }), "opus[1m]");
  assert.equal(rowFor("claude", { model: "claude-opus-5-6", alias: "sonnet" }), "opus");
  assert.equal(rowFor("codex", { model: "gpt-5.5" }), "gpt-5.5");
});

test("modelName: ids in words", () => {
  assert.equal(modelName("claude-opus-5-5"), "Opus 5.5");
  assert.equal(modelName("claude-opus-4@20250514"), "Opus 4");
  assert.equal(modelName("claude-opus-4-20250514"), "Opus 4");
  assert.equal(modelName("claude-opus-4-5@20251101"), "Opus 4.5");
  assert.equal(modelName("sonnet"), "Sonnet");
  assert.equal(modelName("opus[1m]"), "Opus 1M");
  assert.equal(modelName("gpt-5.5"), "gpt-5.5");
  assert.equal(modelName(null), null);
});

const menuModels = () => parseDefaults("claude", "known\t\n").models;

test("parseDefaults: the defaults script's lines", () => {
  const { models, ...own } = parseDefaults("claude", "model\tsonnet\neffort\thigh\nper\t{\"claude-opus-5\":\"max\"}\nknown\tclaude-opus-6\n");
  assert.equal(models[0].name, "Opus 6");
  const unset = { envWindow: null, compactWindow: null, modelWindows: {}, autoCompact: true, disable1m: false };
  assert.deepEqual(own,
    { model: "sonnet", effort: "high", per: { "claude-opus-5": "max" }, ...unset });
  assert.deepEqual(parseDefaults("claude", ""), { model: null, effort: null, per: {}, models: menuModels(), ...unset });
  const cache = JSON.stringify({ models: [{ slug: "gpt-5.5", display_name: "GPT-5.5", supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }], default_reasoning_level: "low" }, { slug: "hidden", visibility: "hide" }] });
  const d = parseDefaults("codex", `model\tgpt-5.5\nmodel_reasoning_effort\thigh\ncatalog\t${cache}\n`);
  assert.equal(d.model, "gpt-5.5");
  assert.equal(d.effort, "high");
  assert.deepEqual(d.models, [{ id: "gpt-5.5", label: "GPT-5.5", efforts: ["low", "high"], defaultEffort: "low" }]);
});

test("pickOk: a pick from the menu: its model, and one of that model's levels (or none, as haiku takes no level), so nothing else ever reaches the command line", async () => {
  const { pickOk } = await import("../agent.js");
  const menu = menuFor("claude", {});
  assert.equal(pickOk(menu, { model: "sonnet", effort: "low" }), true);
  assert.equal(pickOk(menu, { model: "opus", effort: "high" }), true);
  assert.equal(pickOk(menu, { model: "sonnet; rm -rf ~", effort: "low" }), false);
  assert.equal(pickOk(menu, { model: "sonnet", effort: "ultra" }), false);
  assert.equal(pickOk(menu, { model: "sonnet", effort: null }), true);
  assert.equal(pickOk(menu, { model: "haiku", effort: "low" }), false);
  assert.equal(pickOk(menu, { model: "haiku", effort: null }), true);
  assert.equal(pickOk(null, { model: "sonnet" }), false);
  assert.equal(pickOk(menu, null), false);
});

test("parseEtime: ps's elapsed time ([[dd-]hh:]mm:ss) in seconds; null when it isn't one", async () => {
  const { parseEtime } = await import("../agent.js");
  assert.equal(parseEtime("   00:07\n"), 7);
  assert.equal(parseEtime("12:34"), 754);
  assert.equal(parseEtime("01:02:03"), 3723);
  assert.equal(parseEtime("2-01:02:03"), 2 * 86400 + 3723);
  assert.equal(parseEtime(""), null);
  assert.equal(parseEtime("abc"), null);
});

test("haiku offers no effort levels", () => {
  const m = menuFor("claude", { effort: "high" });
  const h = m.models.find((x) => x.id === "haiku");
  assert.deepEqual(h.efforts, []);
  assert.equal(h.defaultEffort, null);
});

test("unknown flags are dropped, known ones kept (also --flag=value); variadic values kept", () => {
  assert.deepEqual(keptFlags("claude", ["claude", "--weird", "--weird=1", "--verbose", "--permission-mode=plan", "--x-new", "val",
    "--add-dir", "/a", "/b", "--model", "opus"]), ["--verbose", "--permission-mode=plan", "--add-dir", "/a", "/b"]);
  assert.deepEqual(keptFlags("codex", ["codex", "--weird", "--search", "-s", "read-only", "--unknown=2"]), ["--search", "-s", "read-only"]);
});

test("a word starting with = is quoted (zsh =cmd); backslash and quote stay literal in POSIX quotes", () => {
  assert.equal(shellQuote("=ls"), "'=ls'");
  assert.equal(shellQuote("a=b"), "a=b");
  const backslashAndQuote = String.raw`say \'hi\'`;
  assert.equal(commandLine(["claude", "--append-system-prompt", backslashAndQuote]), String.raw`claude --append-system-prompt 'say \'\''hi\'\'''`);
});

test("argv[0] is the running program when it is an absolute path to claude or codex, else the bare name", async () => {
  const { programFor } = await import("../agent.js");
  assert.equal(programFor("claude", ["/opt/bin/claude", "--resume"]), "/opt/bin/claude");
  assert.equal(programFor("claude", ["claude"]), "claude");
  assert.equal(programFor("claude", ["node", "/x/cli.js"]), "claude");
  assert.equal(programFor("codex", ["node", "/x/bin/codex", "-a", "x"]), "/x/bin/codex");
  assert.equal(programFor("codex", ["../codex"]), "codex");
  assert.equal(programFor("claude", ["/opt/bin/claude-wrapper"]), "claude");
  assert.deepEqual(argvFor("claude", "s1", { model: "sonnet" }, [], "/opt/bin/claude"), ["/opt/bin/claude", "--model", "sonnet", "--resume", "s1"]);
  assert.deepEqual(argvFor("codex", "s1", {}, [], "/x/bin/codex"), ["/x/bin/codex", "resume", "s1"]);
});

test("current claude: the effort it keeps per model (modelSettings) counts once the log names the model, by its id or its id without the last number", () => {
  const dflt = { effort: "low", per: { "claude-opus-5-5": "max", "claude-sonnet-5": "medium" } };
  assert.equal(current("claude", ["claude"], { model: "claude-opus-5-5" }, dflt).effort, "max");
  assert.equal(current("claude", ["claude"], { model: "claude-sonnet-5-5" }, dflt).effort, "medium");
  assert.equal(current("claude", ["claude", "--model", "opus"], {}, dflt).effort, "low");
  assert.equal(current("claude", ["claude"], { model: "claude-haiku-5-5" }, dflt).effort, "low");
});

test("defaults: a run that throws or rejects gives the agent no defaults, never an error", async () => {
  const { defaults } = await import("../agent.js");
  const none = { model: null, effort: null, models: null };
  assert.deepEqual(await defaults("codex", () => { throw new Error("no exec"); }), none);
  assert.deepEqual(await defaults("codex", async () => { throw new Error("ssh failed"); }), none);
  assert.deepEqual(await defaults("codex", async () => null), none);
});

test("a session still on an older Claude version gets its own menu row, so its name is true, its level can change and the new version can be picked", async () => {
  const { pickOk } = await import("../agent.js");
  const dflt = parseDefaults("claude", "known\tclaude-opus-5-5 claude-opus-5-6\n");
  const row = rowFor("claude", { model: "claude-opus-5-5", alias: "opus[1m]" }, dflt);
  assert.equal(row, "claude-opus-5-5[1m]");
  const menu = menuFor("claude", dflt, row);
  assert.deepEqual([menu.models[0].name, menu.models.at(-1).name], ["Opus 5.6", "Opus 5.5 · 1M"]);
  assert.equal(pickOk(menu, { model: row, effort: "low" }), true);
  assert.equal(pickOk(menu, { model: "opus", effort: "low" }), true);
  assert.equal(menuFor("claude", dflt, "opus").models.length, 5);
});

test("defaults: the settings are read in the asker's own turn, as Herdr may drop the answer to a call made from a bare promise callback", async () => {
  const { defaults } = await import("../agent.js");
  let ran = false;
  defaults("codex", async () => { ran = true; return { stdout: "" }; });
  assert.equal(ran, true);
});
