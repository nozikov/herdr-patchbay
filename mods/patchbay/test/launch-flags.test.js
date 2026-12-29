import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { stoppedFlagsOf, launchFlagsOf } from "../lib/launch-flags.js";
import { opencodeAuto } from "../lib/agent-box.js";
import { parseConfig } from "../lib/config.js";
import { parseStore, serializeStore } from "../lib/store.js";
import { resumeRequestOf } from "../lib/parked.js";
import { resumePlan } from "../lib/history.js";

const { default: Patchbay } = await import("../main.js");

const CODEX_ID = "01a29d94-0d9d-7121-91d4-115462729bcb";
const codex = (...rest) => launchFlagsOf("codex", ["/x/bin/codex", ...rest]);
const opencode = (screen, ...rest) => launchFlagsOf("opencode", ["/x/bin/opencode", ...rest], screen);
const opencodeScreen = (agentLine) => ["  ┃", "  ┃", `  ┃  ${agentLine}`, `  ╹${"▀".repeat(60)}`, "  /h/p1:main"].join("\n");
const AUTO = opencodeScreen("Build auto · Kimi K3.1 Pro OpenCode Go");
const ASKS = opencodeScreen("Build · Kimi K3.1 Pro OpenCode Go");

test("Codex keeps what its log does not remember: search, folders, profile, features, its own server, other overrides", () => {
  const flags = ["--search", "--add-dir", "/d", "-p", "work", "--enable", "x", "--no-daemon", "-c", 'service_tier="fast"', "--config=foo=1"];
  assert.deepEqual(codex(...flags), flags);
  assert.deepEqual(launchFlagsOf("codex", ["node", "/x/bin/codex.js", "--search"]), ["--search"]);
});

test("Codex itself restores the rights and the model of the last turn; a flag would bring back the wider ones of the launch", () => {
  assert.deepEqual(codex("--dangerously-bypass-approvals-and-sandbox", "-s", "danger-full-access", "-a", "never", "--sandbox=danger-full-access",
    "--full-auto", "--approve-for-me", "-m", "gpt-x", "-c", "model=x", "-c", 'model_reasoning_effort="low"', "-c", 'sandbox_mode="danger-full-access"',
    "--config", "approval_policy=never", "--config=sandbox_workspace_write.network_access=true", "-c", "permissions.x=1", "--search"), ["--search"]);
});

test("Codex: the conversation, the first message, its pictures and a new worktree belong to the start, not to waking", () => {
  assert.deepEqual(codex("resume", "--search", CODEX_ID), ["--search"]);
  assert.deepEqual(codex("--worktree", "-i", "a.png", "-C", "/elsewhere", "--last", "сделай"), []);
});

test("OpenCode wakes with --auto only when it was started with it and still shows it", () => {
  assert.deepEqual([opencode(AUTO, "--auto"), opencode(ASKS, "--auto"), opencode(AUTO), opencode("", "--auto"), opencode(null, "--auto")], [["--auto"], [], [], [], []]);
  assert.deepEqual(opencode(AUTO, "--auto", "--session", "ses_1", "--standalone", "--log-level", "debug", "--prompt", "x", "/dir"), ["--auto", "--standalone", "--log-level", "debug"]);
});

test("the word auto counts only in the line of the agent under the box, not among the words", () => {
  assert.deepEqual([AUTO, ASKS, ["  ┃", "  ┃  Build auto · x", "  ┃", "  ┃  Build · Kimi", `  ╹${"▀".repeat(60)}`].join("\n")].map(opencodeAuto), [true, false, false]);
});

const app = mkdtempSync(join(tmpdir(), "pb-flags-"));
after(() => rmSync(app, { recursive: true, force: true }));
const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "w1", name: "W", projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h");
const CODEX_SCREEN = ["• ok", "", "› Ask Codex to do anything", "", "  proj · GPT-6.3-Astra xhigh"].join("\n");

beforeEach(() => {
  resetHost({ home: "/h", appHome: app });
  mkdirSync(join(app, "data/patchbay/chat-drafts"), { recursive: true });
});

async function wokenArgv(agent, id, argv, screen, run = [agent]) {
  H.hcResult = () => ({ code: 0, stdout: screen });
  H.exec = (cmd) => ({ code: 0, stdout: cmd === "ps" ? `10 1 ${agent}` : "", stderr: "" });
  H.onRun = (name) => { if (name === "tab.close") H.terminals = []; };
  H.terminals = [{ address: "t1", state: "live", labels: { "herdr.tab": "tab-1" }, foreground: { pid: 10, argv, cwd: "/h/p1" } }];
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records: {} }, pidsOk: true,
    live: [{ id, address: "t1", pid: 10, agent, cwd: "/h/p1" }], dirty: false, saving: false, logs: new Map([[id, { path: "/l", read: true, facts: {} }]]) });
  v.sessions = () => (H.terminals.length ? [{ id, name: "N", agent, state: "idle", address: "t1", tab: "tab-1", shown: false, pinnedAt: 0, lastAt: 1, cwd: "/h/p1", children: [] }] : []);
  v.tick = () => {};
  v.flush = async () => { v.dirty = false; };
  await v.sleepPass({ notify() {}, sleep: async () => {}, spawn: (f) => f() });
  const req = resumeRequestOf(id, parseStore(serializeStore(v.store)).records[id]);
  return resumePlan(req, CONFIG, [{ key: agent, run }]).agentArgv;
}

test("asleep and awake again: Codex and OpenCode run the same conversation with the kept flags", async () => {
  assert.deepEqual(await wokenArgv("codex", CODEX_ID, ["/x/codex", "--dangerously-bypass-approvals-and-sandbox", "--search"], CODEX_SCREEN),
    ["codex", "resume", "--search", CODEX_ID]);
  assert.deepEqual(await wokenArgv("opencode", "ses_1", ["/x/opencode", "--auto"], AUTO), ["opencode", "--auto", "--session", "ses_1"]);
});

test("asleep and awake many times: a flag is never given twice, since Codex refuses to start with a repeated one", async () => {
  const run = ["codex", "--no-daemon", "-p", "work"];
  const once = await wokenArgv("codex", CODEX_ID, [...run, "--search", "--add-dir", "/a", "--add-dir", "/b"], CODEX_SCREEN, run);
  assert.deepEqual(once, [...run, "resume", "--search", "--add-dir", "/a", "--add-dir", "/b", CODEX_ID]);
  assert.deepEqual(await wokenArgv("codex", CODEX_ID, once, CODEX_SCREEN, run), once);
  assert.deepEqual(codex("--no-daemon", "-p", "work", "resume", "--search", "--no-daemon", "-p", "work", CODEX_ID), ["--search", "--no-daemon", "-p", "work"]);
});

test("a stopped agent's flags are read from its own command, also behind the shell that started it; a first message and a name are left out", () => {
  const behindShell = (...argv) => ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...argv];
  assert.deepEqual(stoppedFlagsOf("claude", behindShell("claude", "--dangerously-skip-permissions", "--model", "opus", "--name", "Отчёт", "сделай отчёт")), ["--dangerously-skip-permissions", "--model", "opus"]);
  assert.deepEqual(stoppedFlagsOf("claude", ["claude", "--resume", "x"]), [], "started with no flags: opened with none");
  assert.deepEqual(stoppedFlagsOf("codex", behindShell("codex", "--search", "-m", "gpt")), ["--search"]);
  assert.deepEqual([stoppedFlagsOf("claude", ["/bin/zsh", "-l"]), stoppedFlagsOf("pi", ["pi"])], [undefined, undefined], "unknown: the settings decide");
});
