import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { launchFlagsOf, stoppedFlagsOf, flagsAfterStop } from "../lib/launch-flags.js";
import { parseClaudeLog } from "../lib/claude-log.js";
import { parseConfig } from "../lib/config.js";
import { resumePlan } from "../lib/history.js";

const ID = "0a1b2c3d-2222-4222-8333-444455556661";
const FULL = "--dangerously-skip-permissions", MODE = "--permission-mode";
const rule = "─".repeat(60);
const screen = (modeLine, said = "готово") => [said, `${"─".repeat(50)} Отчёт ─`, "❯ ", rule, "  Haiku 5.5  ·  ctx ▬▬ 12%", `  ${modeLine}`].join("\n");
const CYCLE = " (shift+tab to cycle) · ← 2 agents";
const SHOWN = { full: screen(`⏵⏵ bypass permissions on${CYCLE}`), auto: screen(`⏵⏵ auto mode on${CYCLE}`), edits: screen(`⏵⏵ accept edits on${CYCLE}`),
  plan: screen(`⏸ plan mode on${CYCLE}`), manual: screen("⏸ manual mode on · ← 2 agents") };
const flags = (shown, rest = [], used = undefined) => launchFlagsOf("claude", ["claude", ...rest], shown, used);
const woken = (kept, run = ["claude"]) => resumePlan({ agent: "claude", id: ID, cwd: "/h", ...(kept ? { flags: kept } : {}) }, parseConfig("{}", "/h"), [{ key: "claude", run }]).agentArgv;

test("full access comes back only when it was on at the moment of the sleep", () => {
  assert.deepEqual(flags(SHOWN.full, [FULL]), [FULL]);
  assert.deepEqual(flags(SHOWN.auto, [FULL]), [MODE, "auto"]);
  assert.deepEqual(flags(SHOWN.edits, [FULL]), [MODE, "acceptEdits"]);
  assert.deepEqual(flags(SHOWN.plan, [FULL]), [MODE, "plan"]);
  assert.deepEqual(flags(SHOWN.manual, [FULL]), [MODE, "manual"]);
});

test("the mode is always named: Claude forgets it and would take the one of its settings, which may be wider", () => {
  assert.deepEqual(flags(SHOWN.plan), [MODE, "plan"]);
  assert.deepEqual(flags(SHOWN.manual, [MODE, "auto"]), [MODE, "manual"]);
  assert.deepEqual(flags(SHOWN.auto, [`${MODE}=plan`]), [MODE, "auto"], "changed on the way: the last one counts");
  assert.deepEqual(launchFlagsOf("claude", null, SHOWN.plan), [MODE, "plan"], "also with no command line known");
});

test("a mode that cannot be read is the narrowest one that works", () => {
  for (const text of [null, "", "no box at all", screen("esc to interrupt"), screen("⏵⏵ some new mode on")]) assert.deepEqual(flags(text, [FULL]), [MODE, "manual"]);
});

test("the words of the conversation about a mode are not the mode", () => {
  const said = `⏵⏵ bypass permissions on${CYCLE}`;
  assert.deepEqual(flags(screen("⏸ plan mode on", said), [FULL]), [MODE, "plan"]);
  assert.deepEqual(flags(screen("", said), [FULL]), [MODE, "manual"]);
});

test("full access that no launch flag allowed is not given by one: the settings that gave it decide again", () => {
  assert.deepEqual(flags(SHOWN.full, ["--verbose"]), ["--verbose"]);
  assert.deepEqual(flags(SHOWN.full, ["--allow-dangerously-skip-permissions"]), [FULL, "--allow-dangerously-skip-permissions"]);
  assert.deepEqual(flags(SHOWN.full, [MODE, "bypassPermissions"]), [FULL]);
});

test("limits given at the launch come back whole, or the session would wake with more tools than it had", () => {
  const limits = ["--restricted", "--tools", "Read", "Grep", "--disallowedTools", "Bash(git *)", "Edit", "--add-dir", "/a", "/b", "--settings", "s.json"];
  assert.deepEqual(flags(SHOWN.plan, [...limits, "--name", "Отчёт", "--resume", "x", "--continue"]), [MODE, "plan", ...limits]);
  assert.deepEqual(woken(["--tools", "Read", MODE, "plan"], ["claude", "--allowedTools", "Read"]), ["claude", "--allowedTools", "Read", "--tools", "Read", MODE, "plan", "--resume", ID]);
});

const line = (o) => JSON.stringify({ timestamp: "2026-12-25T10:00:00Z", ...o });
const asked = line({ type: "user", message: { role: "user", content: "hi" } });
const reply = (model, effort, o = {}) => line({ type: "assistant", requestedModel: model, effort, message: { id: "m", role: "assistant", model, stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }, ...o });
const said = (words) => line({ type: "user", message: { role: "user", content: `<local-command-stdout>${words}</local-command-stdout>` } });
const runningIn = (...lines) => parseClaudeLog([asked, ...lines].join("\n"), ID).running;
const used = (...lines) => { const { model, effort, chosen } = runningIn(...lines); return { model, effort, chosen }; };

test("the log tells the model and the effort in use: of the last reply, or chosen since", () => {
  assert.deepEqual(used(reply("claude-opus-5-6", "medium")), { model: "claude-opus-5-6", effort: "medium", chosen: false });
  assert.deepEqual(used(reply("claude-haiku-5-5", "low"), said("Set model to `Sonnet 5.6` for this session only with `high` effort")), { model: "claude-sonnet-5-6", effort: "high", chosen: true });
  assert.deepEqual(used(reply("claude-haiku-5-5", "low"), said("Set effort level to max (saved as your default for new sessions): x")), { model: "claude-haiku-5-5", effort: "max", chosen: false });
  assert.deepEqual(used(said("Set model to `Sonnet 5.6` for this session only"), reply("claude-sonnet-5-6", "low")), { model: "claude-sonnet-5-6", effort: "low", chosen: false });
  assert.deepEqual(used(reply("claude-opus-5-6", "low"), reply("claude-haiku-5-5", "max", { isSidechain: true }), reply("<synthetic>", null)), { model: "claude-opus-5-6", effort: "low", chosen: false });
});

test("a model or an effort chosen later, in the chat or by hand, wins over the launch flags", () => {
  const launch = ["--model", "haiku", "--effort", "low"];
  assert.deepEqual(flags(SHOWN.auto, launch, { model: "claude-haiku-5-5", effort: "low", chosen: false }), [MODE, "auto", "--model", "haiku", "--effort", "low"]);
  assert.deepEqual(flags(SHOWN.auto, launch, { model: "claude-sonnet-5-6", effort: "high", chosen: true }), [MODE, "auto", "--model", "claude-sonnet-5-6", "--effort", "high"]);
  assert.deepEqual(flags(SHOWN.auto, launch, { model: "claude-sonnet-5-6", effort: "high", chosen: false }), [MODE, "auto", "--effort", "high"], "Claude itself restores the model of the last reply");
  assert.deepEqual(flags(SHOWN.auto, ["--model=opus[1m]"], { model: "claude-opus-5-6", effort: "odd", chosen: false }), [MODE, "auto", "--model", "opus[1m]"]);
  assert.deepEqual(flags(SHOWN.auto, launch), [MODE, "auto", ...launch], "nothing said in the log yet");
});

test("a configured command with full access does not outvote a narrower mode: Claude lets that flag win wherever it stands", () => {
  assert.deepEqual(woken([MODE, "plan"], ["claude", FULL, "--verbose"]), ["claude", "--verbose", MODE, "plan", "--resume", ID]);
  assert.deepEqual(woken([MODE, "plan"], ["claude", MODE, "auto"]), ["claude", MODE, "plan", "--resume", ID]);
  assert.deepEqual(woken([FULL], ["claude", FULL]), ["claude", FULL, "--resume", ID]);
});

test("a session asleep from before, with no flags on record, wakes as it did", () => {
  assert.deepEqual(woken(null, ["claude", FULL]), ["claude", FULL, "--resume", ID]);
});

const mode = (permissionMode) => JSON.stringify({ type: "permission-mode", permissionMode });
const closing = JSON.stringify({ type: "cost-state", totalDuration: 5 });
const other = JSON.stringify({ type: "bridge-session" });
const left = (rest, lines, sure = true) => flagsAfterStop("claude", stoppedFlagsOf("claude", ["claude", ...rest]), runningIn(...lines), sure);

test("a stopped Claude that closed its log comes back in the mode it wrote last", () => {
  for (const [name, flag] of [["auto", "auto"], ["default", "manual"], ["acceptEdits", "acceptEdits"], ["plan", "plan"], ["dontAsk", "dontAsk"]]) {
    assert.deepEqual(left([FULL], [mode("bypassPermissions"), other, mode(name), other, closing]), [MODE, flag]);
  }
  assert.deepEqual(left([FULL], [mode("plan"), mode("bypassPermissions"), closing]), [FULL]);
  assert.deepEqual(left([], [mode("bypassPermissions"), closing]), [], "full access no launch flag allowed is not given by one");
});

test("a log that was not closed proves no mode: Claude writes a change only with the next message or on its way out, so a killed one says the old one", () => {
  assert.deepEqual(left([FULL], [mode("bypassPermissions"), other]), [MODE, "manual"]);
  assert.deepEqual(left([FULL], [mode("bypassPermissions"), closing, other]), [MODE, "manual"], "closed by an earlier run, opened again since");
  assert.deepEqual(left([FULL], [mode("bypassPermissions"), closing], false), [MODE, "manual"], "closed long before the stop");
  assert.deepEqual(left([FULL], [mode("some new mode"), closing]), [MODE, "manual"]);
  assert.deepEqual(left([FULL], [closing]), [MODE, "manual"]);
  assert.deepEqual(left([FULL], [mode("plan"), other]), [MODE, "plan"], "the last known one was narrower still");
});

test("a helper's mode is not the session's", () => {
  const helper = line({ type: "user", isSidechain: true, permissionMode: "bypassPermissions", message: { role: "user", content: "x" } });
  assert.deepEqual(left([FULL], [mode("plan"), helper, closing]), [MODE, "plan"]);
});

test("a stopped Claude keeps the model, the effort and the limits by the same rules as a sleeping one", () => {
  const limits = ["--tools", "Read", "Grep", "--disallowedTools", "Bash"];
  const rest = [FULL, "--model", "haiku", "--effort", "low", ...limits, "--name", "Отчёт", "сделай"];
  const lines = [reply("claude-haiku-5-5", "low"), said("Set model to `Sonnet 5.6` for this session only with `high` effort"), mode("auto"), closing];
  assert.deepEqual(left(rest.slice(0, -1), lines), [MODE, "auto", "--model", "claude-sonnet-5-6", "--effort", "high", ...limits]);
  assert.deepEqual(flagsAfterStop("claude", undefined, runningIn(mode("plan"), closing), true), [MODE, "plan"], "also with no command line known");
});

test("the stop of another agent keeps what it kept", () => {
  assert.deepEqual(flagsAfterStop("codex", ["--search"], undefined, true), ["--search"]);
  assert.equal(flagsAfterStop("codex", undefined, undefined, true), undefined);
});
