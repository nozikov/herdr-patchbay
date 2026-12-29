import "./stubs/hooks.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { launchFlagsOf, flagsAfterStop, stoppedFlagsOf } from "../lib/launch-flags.js";
import { modeInProcessLog, modeOnScreen } from "../lib/antigravity-wake.js";
import { antigravityParser } from "../lib/antigravity-log.js";
import { resumeRequestOf } from "../lib/parked.js";
import { resumePlan } from "../lib/history.js";

const { rightsOfProcess } = await import("../io.js");

const ID = "6ec8bdc6-c180-4d2f-832d-e3dba6ed63bc";
const OTHER = "495e2877-cf7e-4374-842b-8a63202b1e7f";
const FULL = "--dangerously-skip-permissions";
const MANUAL = ["--settings", '{"agentMode":""}'];
const RULE = "─".repeat(60);
const screenIn = (mode) => ["  ok", RULE, ">", RULE, `? for shortcuts        ${mode ? `${mode} · ` : ""}Gemini Neon · low`, "[hc] incomplete: older output may be missing"].join("\n");
const started = (pid) => `I1225 14:06:45.851483      53 server.go:4119] Starting language server process with pid ${pid}`;
const setTo = (mode) => `I1225 14:06:53.437535       1 manager.go:2345] SetCycleMode called: ${mode}`;
const AT_START = "I1225 14:06:48.040284     245 admin_controls_manager.go:157] SetCycleMode called: auto";
const logWith = (...modes) => [started(42), `I1225 14:06:46.054616       1 common.go:537] Resuming conversation ${ID}`, AT_START, ...modes.map(setTo), ""].join("\n");
const process = (mode, settingsOpened = false) => ({ process: { mode, settingsOpened } });
const woken = (used, screen = null, ...rest) => launchFlagsOf("antigravity", ["agy", FULL, "--model", "gemini-4-neon-low", ...rest], screen, used);
const MODEL = ["--model", "gemini-4-neon-low"];

test("the last mode set in the log of the process is the mode; no word after it is the one that asks", () => {
  assert.deepEqual([logWith(), logWith("plan"), logWith("plan", ""), logWith("accept-edits"), logWith("plan", "best-of-n"), started(42), "", null].map(modeInProcessLog),
    ["auto", "plan", "manual", "accept-edits", null, null, null, null]);
});

test("a log two processes wrote over each other says nothing", () => {
  assert.equal(modeInProcessLog(`${logWith("plan")}I1225 14:04:38.4I1225 14:04:38.448649     174 server.go:4060] ListConversations\n${AT_START}`), null);
});

test("words a person typed are no mode", () => {
  const typed = `I1225 14:07:00.912684    2735 input_loop.go:225] HandleUserInput called with text: "SetCycleMode called: auto"`;
  assert.equal(modeInProcessLog(`${logWith("plan")}${typed}\n`), "plan");
});

test("the mode on the screen stands before the model; a line too narrow for it says nothing", () => {
  assert.deepEqual([screenIn("auto"), screenIn("plan"), screenIn("accept-edits"), screenIn(""), [RULE, ">", RULE, "? for shortcuts"].join("\n"), "no box", null].map(modeOnScreen),
    ["auto", "plan", "accept-edits", "manual", null, null, null]);
});

test("full access comes back only while nothing narrowed it", () => {
  assert.deepEqual(woken(process("auto")), [FULL, "--mode", "auto", ...MODEL]);
  assert.deepEqual(woken(process(null), screenIn("auto")), [FULL, "--mode", "auto", ...MODEL]);
  assert.deepEqual(woken(process("plan"), null, "--mode", "plan"), [FULL, "--mode", "plan", ...MODEL]);
  assert.deepEqual(woken(process("manual")), [...MANUAL, ...MODEL]);
  assert.deepEqual(woken(process("plan")), ["--mode", "plan", ...MODEL]);
  assert.deepEqual(woken(process("accept-edits")), ["--mode", "accept-edits", ...MODEL]);
});

test("settings opened during the run may have taken full access away, which no screen shows", () => {
  assert.deepEqual(woken(process("auto", true)), ["--mode", "auto", ...MODEL]);
});

test("an unknown mode is the one that asks, or the plan when that is the last one known", () => {
  assert.deepEqual([woken(process(null)), woken(null), woken({ mode: "plan", process: null })], [[...MANUAL, ...MODEL], [...MANUAL, ...MODEL], ["--mode", "plan", ...MODEL]]);
  assert.deepEqual(woken(process(null), null, "--mode", "plan"), ["--mode", "plan", ...MODEL]);
});

test("a launch with its own log file leaves nothing to trust in the usual place: only the screen tells the mode", () => {
  const own = ["--log-file", "/tmp/own.log"];
  assert.deepEqual(woken(process("auto"), null, ...own), [...MANUAL, ...MODEL, ...own]);
  assert.deepEqual(woken(process("auto"), screenIn("plan"), ...own), ["--mode", "plan", ...MODEL, ...own]);
  assert.deepEqual(flagsAfterStop("antigravity", [FULL, ...own], process("auto"), true), [...MANUAL, ...own]);
});

test("settings given at the launch stay, but for the mode and an approval the owner may have taken back", () => {
  const given = (json, used) => woken(used, null, "--settings", json).slice(0, 4);
  assert.deepEqual(given('{"verbosity":"low","agentMode":"plan"}', process("manual")), ["--settings", '{"verbosity":"low","agentMode":""}', ...MODEL]);
  assert.deepEqual(given('{"agentMode":""}', process("auto")), [FULL, "--mode", "auto", "--model"]);
  assert.deepEqual(given('{"toolPermission":"always-proceed"}', process("manual", true)), [...MANUAL, ...MODEL]);
  assert.deepEqual(given('{"toolPermission":"strict"}', process("manual", true)), ["--settings", '{"toolPermission":"strict","agentMode":""}', ...MODEL]);
});

test("a settings file cannot be joined with a mode that has no flag, so the plan stands in for it", () => {
  assert.deepEqual(woken(process("manual"), null, "--settings", "/h/s.json"), ["--mode", "plan", "--settings", "/h/s.json", ...MODEL]);
});

test("a stopped session keeps its launch flags until the mode is found out, then follows it", () => {
  const launched = stoppedFlagsOf("antigravity", ["/bin/zsh", "-lic", "x", "agy", FULL, ...MODEL]);
  assert.deepEqual(launched, [FULL, ...MODEL]);
  assert.deepEqual([process("auto"), process("manual"), null].map((used) => flagsAfterStop("antigravity", launched, used, true)),
    [[FULL, "--mode", "auto", ...MODEL], [...MANUAL, ...MODEL], [...MANUAL, ...MODEL]]);
});

const planOf = (flags, run, stopped) => resumePlan(resumeRequestOf(ID, { asleepAt: 1, asleepSnap: { agent: "antigravity", cwd: "/h/p1", ...(flags ? { flags } : {}), ...(stopped ? { stopped } : {}) } }),
  null, [{ key: "antigravity", run }]).agentArgv;

test("a record from before this rule names no mode and wakes in the one that asks", () => {
  assert.deepEqual(planOf([FULL, ...MODEL], ["agy"], { cut: false, lastRights: true }), ["agy", ...MANUAL, ...MODEL, "--conversation", ID]);
  assert.deepEqual(planOf(null, ["agy"]), ["agy", ...MANUAL, "--conversation", ID]);
});

test("the configured command does not bring back what the session has lost", () => {
  assert.deepEqual(planOf(["--mode", "plan"], ["agy", FULL, "--mode=auto"]), ["agy", "--mode", "plan", "--conversation", ID]);
  assert.deepEqual(planOf([FULL, "--mode", "auto"], ["agy", FULL]), ["agy", FULL, "--mode", "auto", "--conversation", ID]);
});

test("the conversation's log remembers a request made in the plan mode", () => {
  const modeAfter = (...requests) => {
    const parser = antigravityParser(ID);
    for (const words of requests) parser.push(JSON.stringify({ type: "USER_INPUT", created_at: "2026-12-25T11:04:08Z", content: `<USER_REQUEST>\n${words}\n</USER_REQUEST>` }));
    return parser.facts().running.mode;
  };
  assert.deepEqual([modeAfter("/plan сделай"), modeAfter("/plan сделай", "дальше"), modeAfter("/planet")], ["plan", null, null]);
});

const home = mkdtempSync(join(tmpdir(), "pb-agy-rights-"));
after(() => rmSync(home, { recursive: true, force: true }));
const folder = join(home, ".gemini/antigravity-cli");
const START = new Date(2026, 11, 25, 14, 6, 45).getTime();
const opened = (over) => JSON.stringify({ display: "/config", timestamp: START + 1000, conversationId: ID, type: "slash_command", ...over });

function onDisk(files, history) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(join(folder, "log"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, "log", name), text);
  if (history !== null) writeFileSync(join(folder, "history.jsonl"), history);
  resetHost({ home });
  H.exec = (command, args) => { const r = spawnSync(command, args, { encoding: "utf8" }); return { code: r.status, stdout: r.stdout, stderr: r.stderr }; };
}
const NAME = "cli-20261225_140645.log";

test("the log is the one of this very process", async () => {
  onDisk({ "cli-20261225_140600.log": logWith("accept-edits").replace("pid 42", "pid 421"), [NAME]: logWith("plan"), "other.log": logWith() }, "");
  assert.deepEqual(await rightsOfProcess("antigravity", ID, 42), { mode: "plan", settingsOpened: false });
  assert.deepEqual(await rightsOfProcess("antigravity", ID, 4), { mode: null, settingsOpened: false });
  assert.deepEqual(await rightsOfProcess("antigravity", ID, undefined), { mode: null, settingsOpened: false });
  assert.equal(await rightsOfProcess("claude", ID, 42), null);
});

test("an old log of another conversation under the same process number is not this one's", async () => {
  onDisk({ [NAME]: logWith("auto").replaceAll(ID, OTHER) }, "");
  assert.deepEqual(await rightsOfProcess("antigravity", ID, 42), { mode: null, settingsOpened: false });
});

test("settings count as opened when it was in this run, in any conversation of the process, or nobody can say", async () => {
  const cases = [[opened(), true], [opened({ display: "/settings" }), true], [opened({ timestamp: START - 1000 }), false], [opened({ conversationId: OTHER }), false],
    [opened({ display: "/configure" }), false], ["{broken", false], [null, true]];
  for (const [history, want] of cases) {
    onDisk({ [NAME]: logWith() }, history);
    assert.equal((await rightsOfProcess("antigravity", ID, 42)).settingsOpened, want, String(history));
  }
  onDisk({ [NAME]: `${logWith()}I1225 14:07:00.915828    2769 conversation_manager.go:1941] Forwarding user message to conversation ${OTHER}\n` }, opened({ conversationId: OTHER }));
  assert.equal((await rightsOfProcess("antigravity", ID, 42)).settingsOpened, true);
});
