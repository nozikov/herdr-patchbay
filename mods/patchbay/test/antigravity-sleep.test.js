import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { parseStore, serializeStore } from "../lib/store.js";
import { isAsleepRecord } from "../lib/asleep-store.js";
import { launchFlagsOf } from "../lib/launch-flags.js";
import { resumeRequestOf } from "../lib/parked.js";
import { resumePlan } from "../lib/history.js";
import { boxOf } from "../lib/sleep-rules.js";

const { default: Patchbay } = await import("../main.js");
const { HISTORY_START } = await import("../roles/shared.js");

const ID = "aa4f79bd-41e4-4f64-bfc6-e4e186aa5a69";
const OTHER = "e33381bd-2e4f-4731-9f0b-edb64271987b";
const LOG = (id) => `/h/.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript_full.jsonl`;
const LONG_AGO = Date.now() - 9 * 3600000;
const RULE = "─".repeat(60);
const FOOTER = "? for shortcuts                 auto · Gemini Neon · xhigh";
const HINT = "> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)";
const box = (...words) => ["  ok", "", RULE, ...words, RULE, FOOTER].join("\n");
const NARROWED = box(">").replace("auto · ", "");
const SCREENS = {
  trust: ["Accessing workspace:", "Do you trust the contents of this project?", "> Yes, I trust this folder", "  No, exit", "  ↑/↓ Navigate · enter Confirm"].join("\n"),
  question: ["? What is your favourite colour?", "Question", RULE, "Question 1/1: What is your favourite colour?", "> 1. Blue", "  2. Green", "  3. Red", "  ↑/↓ Navigate · enter Select · esc Skip", "esc to cancel"].join("\n"),
  tasks: ["  started", RULE, ">", RULE, "  ● [11:01:22] sleep 600 running", RULE, `${FOOTER} · 1 task(s) · /tasks`].join("\n"),
};
const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "w1", name: "W", projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h");
const app = mkdtempSync(join(tmpdir(), "pb-agy-sleep-"));
after(() => rmSync(app, { recursive: true, force: true }));

let screen, held, processes, argv, state;
beforeEach(() => {
  [screen, held, processes, state] = [box(">"), LOG(ID), "10 1 agy", {}];
  argv = ["agy", "--dangerously-skip-permissions", "--model", "gemini-4-neon-low", "--conversation", OTHER];
  resetHost({ home: app, appHome: app });
  mkdirSync(join(app, "data/patchbay/chat-drafts"), { recursive: true });
  mkdirSync(join(app, ".gemini/antigravity-cli"), { recursive: true });
  writeFileSync(join(app, ".gemini/antigravity-cli/history.jsonl"), "");
  H.hcResult = () => ({ code: 0, stdout: screen });
  H.exec = (cmd) => ({ code: 0, stdout: { ps: processes, sh: held }[cmd] ?? "", stderr: "" });
  H.onRun = (name) => { if (name === "tab.close") H.terminals = []; };
});

function sidebar() {
  H.terminals = [{ address: "t1", state: "live", labels: { "herdr.tab": "tab-1" }, foreground: { pid: 10, argv, cwd: "/h/p1" } }];
  const record = { position: "tab", archived: false, seenAt: 1, dismissedAt: 0, name: "Ревью", projectId: "p1", task: "AB-7", startedBy: "w1", startedFrom: "parent" };
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records: { [ID]: record } }, pidsOk: true,
    live: [{ id: ID, address: "t1", pid: 10, agent: "antigravity", cwd: "/h/p1", dir: "/h/p1" }], dirty: false, saving: false,
    pids: { 10: ID }, logs: new Map([[ID, { path: LOG(ID), read: true, facts: {} }]]) });
  v.sessions = () => (H.terminals.length ? [{ id: ID, name: "Ревью", agent: "antigravity", state: "idle", address: "t1", tab: "tab-1", shown: false, pinnedAt: 0,
    lastAt: LONG_AGO, cwd: "/h/p1", projectId: "p1", worldId: "w1", said: "ok", children: [], ...state }] : []);
  v.tick = () => {};
  v.flush = async () => { v.dirty = false; };
  return { v, cx: { notify() {}, sleep: async () => {}, spawn: (f) => f() } };
}
const slept = (v) => [H.runs.length, isAsleepRecord(v.store.records[ID])];

test("a quiet Antigravity session falls asleep by itself, silently, and keeps its row, name, task and parent", async () => {
  const { v, cx } = sidebar();
  await v.sleepPass(cx);
  assert.deepEqual([slept(v), H.notified.length], [[1, true], 0]);
  const [row] = v.listed();
  assert.deepEqual([row.id, row.name, row.projectId, row.task?.key ?? row.task, row.startedBy, row.startedFrom, row.program.name], [ID, "Ревью", "p1", "AB-7", "w1", "parent", "Antigravity"]);
});

test("a click wakes the same conversation in its folder with the rights it had last and the flags it was started with", async () => {
  const { v, cx } = sidebar();
  await v.sleepPass(cx);
  v.store = parseStore(serializeStore(v.store));
  await v.open({ id: ID, tab: null }, cx);
  await new Promise((r) => setImmediate(r));
  const req = H.shared[HISTORY_START];
  assert.deepEqual([req.kind, req.agent, req.id, req.cwd, req.name, req.task, req.projectId, req.parkedFrom], ["resume", "antigravity", ID, "/h/p1", "Ревью", "AB-7", "p1", ID]);
  const plan = resumePlan(req, CONFIG, [{ key: "antigravity", run: ["agy"] }]);
  assert.deepEqual(plan.agentArgv, ["agy", "--dangerously-skip-permissions", "--mode", "auto", "--model", "gemini-4-neon-low", "--conversation", ID]);
});

test("a session narrowed to the mode that asks does not wake with full access", async () => {
  screen = NARROWED;
  const { v, cx } = sidebar();
  await v.sleepPass(cx);
  assert.deepEqual(resumeRequestOf(ID, parseStore(serializeStore(v.store)).records[ID]).flags, ["--settings", '{"agentMode":""}', "--model", "gemini-4-neon-low"]);
});

async function wokenName(tab, given) {
  const { v, cx } = sidebar();
  if (!given) delete v.store.records[ID].name;
  H.spaces = [{ id: "s", tabs: [{ id: "tab-1", ...tab }] }];
  await v.sleepPass(cx);
  return resumeRequestOf(ID, parseStore(serializeStore(v.store)).records[ID]).name;
}

test("a name given only to the tab comes back too: the log has no title, and the woken tab is a new one", async () => {
  assert.equal(await wokenName({ named: true, name: "Ревью" }, false), "Ревью");
  assert.equal(await wokenName({ named: true, name: "Другое" }, true), "Ревью");
  assert.equal(await wokenName({ named: false, name: "3" }, false), null, "the terminal's own title is not frozen into a name");
});

const REFUSALS = {
  "at work": () => { state = { state: "working" }; },
  "waiting for an answer": () => { state = { state: "waiting" }; },
  "in focus": () => { state = { shown: true }; },
  "without a conversation id": () => { state = { id: "t-t1-10" }; },
  "with words in its box": () => { screen = box("> не забыть", "  и это"); },
  "asking whether to trust the folder": () => { screen = SCREENS.trust; },
  "asking a question": () => { screen = SCREENS.question; },
  "with a task panel under its box": () => { screen = SCREENS.tasks; },
  "with no screen to read": () => { screen = ""; },
  "running a command, which Antigravity starts without a shell": () => { processes += "\n11 10 sleep 600"; },
  "missing from the process list": () => { processes = ""; },
  "holding another conversation since /clear": () => { held = LOG(OTHER); },
  "holding a conversation without a log": () => { held = "pending"; },
  "holding nothing": () => { held = ""; },
};
for (const [what, set] of Object.entries(REFUSALS)) {
  test(`a session ${what} never falls asleep, by itself or by hand`, async () => {
    set();
    const { v, cx } = sidebar();
    if (!state.id) await v.putToSleep(ID, cx, !state.shown);
    await v.sleepPass(cx);
    assert.deepEqual(slept(v), [0, false]);
  });
}

test("a draft in the chat keeps it awake", async () => {
  const draft = join(app, `data/patchbay/chat-drafts/${ID}.json`);
  writeFileSync(draft, "{}");
  const { v, cx } = sidebar();
  await v.sleepPass(cx);
  rmSync(draft);
  assert.deepEqual(slept(v), [0, false]);
});

test("a refusal by hand says why, also when the box or the conversation is in doubt", async () => {
  const { v, cx } = sidebar();
  screen = SCREENS.trust;
  await v.putToSleep(ID, cx, true);
  [screen, held] = [box(">"), LOG(OTHER)];
  await v.putToSleep(ID, cx, true);
  assert.deepEqual(H.notified.map((n) => n.title.startsWith("sleep.no")), [false, false]);
});

test("a conversation that moved is looked up again instead of keeping the old id", async () => {
  held = LOG(OTHER);
  const { v, cx } = sidebar();
  await v.sleepPass(cx);
  assert.deepEqual([v.needPids, Object.keys(v.pids)], [true, []]);
});

test("the box: empty or Antigravity's own hint is empty, anything else is typed or unreadable", () => {
  assert.deepEqual([box(">"), box(HINT), box("> раз", "  два"), SCREENS.trust, SCREENS.question, SCREENS.tasks, null].map((s) => boxOf("antigravity", s)),
    ["empty", "empty", "typed", "unreadable", "unreadable", "unreadable", "unreadable"]);
});

test("the flags kept for waking are the launch's own: no conversation, no first message, nothing unknown", () => {
  const kept = (...rest) => launchFlagsOf("antigravity", ["/x/agy", ...rest]);
  const asks = ["--settings", '{"agentMode":""}'];
  assert.deepEqual(kept("--add-dir", "/d", "--effort=low", "-c", "--resume", OTHER, "-i", "сделай", "--sandbox", "--strange"), [...asks, "--add-dir", "/d", "--effort=low", "--sandbox"]);
  assert.deepEqual([kept(), launchFlagsOf("antigravity", ["zsh", "--sandbox"]), launchFlagsOf("hermes", ["hermes", "--yolo"]), launchFlagsOf("antigravity", null)], [asks, asks, [], asks]);
});

test("a record without flags asks for none, so the other agents wake as before", () => {
  const record = { asleepAt: 1, asleepSnap: { agent: "codex", cwd: "/h/p1" } };
  assert.equal("flags" in resumeRequestOf(ID, record), false);
});
