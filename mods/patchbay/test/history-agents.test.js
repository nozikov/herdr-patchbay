import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HISTORY_AGENTS, agentOfPath } from "../lib/history-agents.js";

const fixturePath = (name) => fileURLToPath(new URL(`./fixtures/history/${name}`, import.meta.url));
const fixtureLines = (name) => readFileSync(fixturePath(name), "utf8").split("\n").filter(Boolean);
const { claude, codex } = HISTORY_AGENTS;
const DIRS = { claudeDir: "/h/.claude/projects", codexDir: "/h/.codex/sessions" };
const CLAUDE_ID = "0b6c2f5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const CODEX_ID = "01a1d09b-92d2-75b1-a4e1-506e504aaf7a";
const claudeLine = (rec) => JSON.stringify({ isSidechain: false, timestamp: "2026-11-14T07:20:00.000Z", cwd: "/Users/a/p", ...rec });

test("a Claude prompt line is a turn of the person; a tool result is not", () => {
  const [prompt, toolResult, reply] = fixtureLines("claude-plain.jsonl");
  assert.deepEqual(claude.turnOf(prompt), { who: "you", at: Date.parse("2026-11-14T07:12:00.000Z"), text: "first question" });
  assert.equal(claude.turnOf(toolResult), null);
  assert.deepEqual(claude.turnOf(reply), { who: "agent", at: Date.parse("2026-11-14T07:12:10.000Z"), text: "first answer" });
});

test("a prompt given as text blocks is a turn; a thinking or tool-call reply is not", () => {
  const lines = fixtureLines("claude-plain.jsonl");
  assert.deepEqual(claude.turnOf(lines[6]), { who: "you", at: Date.parse("2026-11-14T07:13:00.000Z"), text: "second question" });
  assert.equal(claude.turnOf(lines[3]), null);
  assert.equal(claude.turnOf(lines[4]), null);
});

test("a sidechain line, a meta line, a compact summary, a command and broken JSON are not turns", () => {
  assert.equal(claude.turnOf(fixtureLines("claude-plain.jsonl")[5]), null);
  assert.equal(claude.turnOf(claudeLine({ type: "user", isMeta: true, message: { role: "user", content: "Caveat: meta" } })), null);
  assert.equal(claude.turnOf(claudeLine({ type: "user", isCompactSummary: true, message: { role: "user", content: "This session is being continued" } })), null);
  assert.equal(claude.turnOf('{"type":"user","message":{"role":"us'), null);
  assert.equal(claude.turnOf(""), null);
});

test("a turn without a readable time keeps a null time", () => {
  assert.deepEqual(claude.turnOf(claudeLine({ type: "user", timestamp: "never", message: { role: "user", content: "hi" } })), { who: "you", at: null, text: "hi" });
});

test("the head gives the folder and the branch", () => {
  assert.deepEqual(claude.headOf(fixtureLines("claude-plain.jsonl")),
    { cwd: "/Users/a/p", branch: "feature/X-1", title: null, sidechain: false, launch: null });
});

const launchLine = (hook, cwd, gitBranch) => JSON.stringify({ parentUuid: null, isSidechain: false, type: "attachment",
  attachment: { type: "hook_success", hookName: `SessionStart:${hook}`, hookEvent: "SessionStart", exitCode: 0 },
  timestamp: "2026-11-14T07:00:00.000Z", cwd, gitBranch, sessionId: CLAUDE_ID });

test("the Claude head keeps the first folder seen and the last launch (startup or resume), never a compact's or a later cd's", () => {
  const moved = claudeLine({ type: "user", cwd: "/Users/a/p/sub", gitBranch: "feature/X-9", message: { role: "user", content: "again" } });
  const head = claude.headOf([launchLine("startup", "/Users/a/p", "main"), ...fixtureLines("claude-plain.jsonl"), moved,
    launchLine("resume", "/Users/a/q", "feature/Q-1"), launchLine("compact", "/Users/a/q/deep", "feature/Q-1")]);
  assert.deepEqual([head.cwd, head.branch], ["/Users/a/p", "feature/X-1"]);
  assert.deepEqual(head.launch, { cwd: "/Users/a/q", branch: "feature/Q-1" });
  assert.equal(claude.headOf([launchLine("compact", "/Users/a/q", "x")]).launch, null);
});

test("a manual Claude title wins over the agent's title wherever they stand", () => {
  const lines = fixtureLines("claude-plain.jsonl");
  const named = JSON.stringify({ type: "custom-title", customTitle: "my name", sessionId: CLAUDE_ID });
  const titled = JSON.stringify({ type: "ai-title", aiTitle: "agent title", sessionId: CLAUDE_ID });
  assert.equal(claude.headOf([...lines, titled]).title, "agent title");
  assert.equal(claude.headOf([named, ...lines, titled]).title, "my name");
});

test("a Claude log whose records are a sidechain is a sidechain", () => {
  assert.equal(claude.headOf([fixtureLines("claude-plain.jsonl")[5]]).sidechain, true);
});

test("a Codex user message is the person's, the reply the agent's; instructions, tools and events are not turns", () => {
  const lines = fixtureLines("codex-plain.jsonl");
  const turns = lines.map((l) => codex.turnOf(l)).filter(Boolean);
  assert.deepEqual(turns, [
    { who: "you", at: Date.parse("2026-11-12T19:33:41.000Z"), text: "codex question" },
    { who: "agent", at: Date.parse("2026-11-12T19:33:45.000Z"), text: "codex answer" },
  ]);
  assert.equal(codex.turnOf("{broken"), null);
});

test("the Codex head gives the folder from the session and the turn context, and the branch from git", () => {
  assert.deepEqual(codex.headOf(fixtureLines("codex-plain.jsonl")), { cwd: "/Users/a/c", branch: "feature/Y-2", title: null, sidechain: false });
  const moved = JSON.stringify({ timestamp: "2026-11-12T20:00:00.000Z", type: "turn_context", payload: { cwd: "/Users/a/d" } });
  assert.equal(codex.headOf([moved]).cwd, "/Users/a/d");
  assert.equal(codex.headOf([moved]).branch, null);
});

test("a Codex rollout spawned as a subagent is a sidechain", () => {
  const meta = (payload) => JSON.stringify({ type: "session_meta", payload: { id: CODEX_ID, cwd: "/Users/a/c", ...payload } });
  assert.equal(codex.headOf([meta({ source: { subagent: { thread_spawn: { parent_thread_id: "p" } } } })]).sidechain, true);
  assert.equal(codex.headOf([meta({ source: "vscode", thread_source: "subagent" })]).sidechain, true);
  assert.equal(codex.headOf([meta({ source: "vscode", thread_source: "user" })]).sidechain, false);
});

test("the id of a Claude log is its file name; of a Codex rollout, its trailing uuid; of anything else, null", () => {
  assert.equal(claude.idOf(`/h/.claude/projects/-Users-a-p/${CLAUDE_ID}.jsonl`), CLAUDE_ID);
  assert.equal(claude.idOf("/h/.claude/projects/-Users-a-p/agent-a1b2c3.jsonl"), null);
  assert.equal(claude.idOf("/h/.claude/projects/-Users-a-p/notes.txt"), null);
  assert.equal(codex.idOf(`/h/.codex/sessions/2026/11/12/rollout-2026-11-12T19-33-39-${CODEX_ID}.jsonl`), CODEX_ID);
  assert.equal(codex.idOf("/h/.codex/sessions/2026/11/12/rollout-broken.jsonl"), null);
  assert.equal(codex.idOf(null), null);
});

test("each agent names its log folders and lists only top-level conversation logs", () => {
  assert.deepEqual(claude.roots(DIRS), ["/h/.claude/projects"]);
  assert.deepEqual(codex.roots(DIRS), ["/h/.codex/sessions"]);
  assert.deepEqual(claude.findArgs("/r"), ["/r", "-maxdepth", "2", "-type", "f", "-name", "*.jsonl"]);
  assert.deepEqual(codex.findArgs("/r"), ["/r", "-type", "f", "-name", "rollout-*.jsonl"]);
  assert.equal(claude.key, "claude");
  assert.equal(codex.key, "codex");
  assert.equal(claude.name, "Claude");
  assert.equal(codex.name, "Codex");
});

test("a path belongs to the agent whose folder holds it", () => {
  assert.equal(agentOfPath(`/h/.claude/projects/-Users-a-p/${CLAUDE_ID}.jsonl`, DIRS), "claude");
  assert.equal(agentOfPath(`/h/.codex/sessions/2026/11/12/rollout-x-${CODEX_ID}.jsonl`, DIRS), "codex");
  assert.equal(agentOfPath("/h/.claude/projects-old/x.jsonl", DIRS), null);
  assert.equal(agentOfPath("/elsewhere/x.jsonl", DIRS), null);
});

test("resume commands", () => {
  assert.deepEqual(claude.resumeArgv(["claude"], ["--model", "opus"], "ID"), ["claude", "--model", "opus", "--resume", "ID"]);
  assert.deepEqual(codex.resumeArgv(["codex"], [], "ID"), ["codex", "resume", "ID"]);
  assert.deepEqual(codex.resumeArgv(["codex"], ["-m", "gpt-6.2-sol"], "ID"), ["codex", "resume", "-m", "gpt-6.2-sol", "ID"]);
});

const countedLines = (agent, name) => fixtureLines(name).map((l, i) => (new RegExp(agent.countPattern).test(l) ? i : -1)).filter((i) => i >= 0);

test("the count pattern matches each prompt and each text reply of the fixture once and no tool line", () => {
  assert.deepEqual(countedLines(claude, "claude-plain.jsonl"), [0, 2, 6, 7]);
  assert.deepEqual(countedLines(claude, "claude-tool-only.jsonl"), [0, 3]);
  assert.deepEqual(countedLines(codex, "codex-plain.jsonl"), [4, 8]);
});

test("rg counts the same lines with the count pattern", { skip: spawnSync("rg", ["--version"]).status !== 0 }, () => {
  const count = (agent, name) => spawnSync("rg", ["-c", "--no-messages", "-e", agent.countPattern, "--", fixturePath(name)], { encoding: "utf8" }).stdout.trim();
  assert.equal(count(claude, "claude-plain.jsonl"), "4");
  assert.equal(count(codex, "codex-plain.jsonl"), "2");
});

const sdkPrompt = (text) => claudeLine({ type: "user", promptSource: "sdk", message: { role: "user", content: [{ type: "text", text }] } });
const codexUser = (text) => JSON.stringify({ timestamp: "2026-11-12T19:33:41.000Z", type: "response_item",
  payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
const userText = (content) => claudeLine({ type: "user", message: { role: "user", content } });
const textOfTurn = (t) => t?.text ?? null;

test("a prompt Orca sent through the SDK is a turn of the person, and the lines marker sees it", () => {
  const line = sdkPrompt("look at AB-2037");
  assert.deepEqual(claude.turnOf(line), { who: "you", at: Date.parse("2026-11-14T07:20:00.000Z"), text: "look at AB-2037" });
  assert.match(line, new RegExp(claude.countPattern));
  const side = claudeLine({ type: "user", isSidechain: true, promptSource: "sdk", message: { role: "user", content: [{ type: "text", text: "x" }] } });
  assert.equal(claude.turnOf(side), null);
});

test("a slash command is the turn /name args, never its markup, for Claude and Codex, in any order", () => {
  const markup = "<command-message>implement</command-message>\n<command-name>/implement</command-name>\n<command-args>AB-2052 fines</command-args>";
  assert.equal(textOfTurn(claude.turnOf(userText(markup))), "/implement AB-2052 fines");
  assert.equal(textOfTurn(claude.turnOf(userText("<command-args> x </command-args><command-name>/go</command-name>"))), "/go x");
  assert.equal(textOfTurn(claude.turnOf(userText("<command-name>/clear</command-name><command-args></command-args>"))), "/clear");
  assert.equal(textOfTurn(codex.turnOf(codexUser(markup))), "/implement AB-2052 fines");
  assert.match(userText(markup), new RegExp(claude.countPattern));
  assert.match(codexUser(markup), new RegExp(codex.countPattern));
});

test("harness-injected tags and JSON blobs are not turns of the person", () => {
  for (const text of ["<task-notification>\n<task-id>1</task-id></task-notification>", "<system-reminder>x</system-reminder>",
    "<local-command-stdout>ok</local-command-stdout>", '<hc from="t36">reply ok</hc>', '{"result":"Status: DONE"}', '[{"type":"x"}]']) {
    assert.equal(claude.turnOf(userText(text)), null, text);
    assert.equal(claude.turnOf(sdkPrompt(text)), null, text);
    assert.equal(codex.turnOf(codexUser(text)), null, text);
  }
  assert.equal(textOfTurn(claude.turnOf(userText("{not json, my own words"))), "{not json, my own words");
  assert.equal(textOfTurn(claude.turnOf(userText("<3 thanks"))), "<3 thanks");
});

test("an <hc .../> note line before the person's words leaves the words as the turn", () => {
  const line = userText('<hc from="t7r" reply="hc send t7r"/>\nplease check AB-2052');
  assert.equal(textOfTurn(claude.turnOf(line)), "please check AB-2052");
  assert.match(line, new RegExp(claude.countPattern));
  assert.equal(claude.turnOf(userText('<hc from="t7r"/>')), null);
});

test("the hc alternative of the markers matches a self-closing note line only, not a full hc reply", () => {
  const reply = userText('<hc from="t36">reply ok</hc>');
  const note = userText('<hc from="t7r"/>\nmy words');
  assert.doesNotMatch(reply, new RegExp(claude.countPattern));
  assert.match(note, new RegExp(claude.countPattern));
  assert.doesNotMatch(codexUser('<hc from="t36">reply ok</hc>'), new RegExp(codex.countPattern));
  assert.match(codexUser('<hc from="t7r"/>\nmy words'), new RegExp(codex.countPattern));
});

test("a pasted text is the person's own: its wrapper tags go and the inner text is the turn, which the markers see", () => {
  const pasted = '<pasted_content id="4267">the fines table for AB-2052</pasted_content>\nplease check';
  assert.equal(textOfTurn(claude.turnOf(userText(pasted))), "the fines table for AB-2052\nplease check");
  assert.equal(textOfTurn(claude.turnOf(sdkPrompt(pasted))), "the fines table for AB-2052\nplease check");
  assert.equal(textOfTurn(codex.turnOf(codexUser(pasted))), "the fines table for AB-2052\nplease check");
  assert.match(userText(pasted), new RegExp(claude.countPattern));
  assert.match(sdkPrompt(pasted), new RegExp(claude.countPattern));
  assert.match(codexUser(pasted), new RegExp(codex.countPattern));
  assert.equal(claude.turnOf(userText('<pasted_content id="1"></pasted_content>')), null);
});

test("the person pattern matches the person's text turns only, not replies, tool results or harness tags", () => {
  const person = (agent, line) => new RegExp(agent.personPattern).test(line);
  const [prompt, toolResult, reply] = fixtureLines("claude-plain.jsonl");
  assert.deepEqual([person(claude, prompt), person(claude, toolResult), person(claude, reply)], [true, false, false]);
  assert.equal(person(claude, sdkPrompt("look at AB-2037")), true);
  assert.equal(person(claude, userText("<system-reminder>x</system-reminder>")), false);
  const codexLines = fixtureLines("codex-plain.jsonl");
  assert.deepEqual(codexLines.map((l, i) => (person(codex, l) ? i : -1)).filter((i) => i >= 0), [4]);
});
