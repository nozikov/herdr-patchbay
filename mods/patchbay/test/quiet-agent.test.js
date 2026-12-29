import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { parseClaudeLog } from "../lib/claude-log.js";
import { sessionState } from "../lib/state.js";
import { liveAgents, liveSessions, stubFacts } from "../lib/live.js";

const J = (o) => JSON.stringify(o);
const T = (s) => `2026-11-17T06:00:${String(s).padStart(2, "0")}Z`;
const human = (text, s = 0) => J({ type: "user", timestamp: T(s), message: { role: "user", content: text } });
const said = (stop, block, s = 1) => J({ type: "assistant", timestamp: T(s), message: { id: `m${s}`, stop_reason: stop, content: [block] } });
const uses = (id, s) => said("tool_use", { type: "tool_use", id, name: "Bash", input: { command: "ls" } }, s);
const result = (id, s, extra = []) => J({ type: "user", timestamp: T(s), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }, ...extra] } });
const reply = (s, stop = "end_turn") => said(stop, { type: "text", text: "Сделал." }, s);
const turnEnd = J({ type: "system", subtype: "turn_duration", timestamp: T(9) });
const turnOf = (lines) => parseClaudeLog(lines.join("\n"), "s1").turnState;

test("a Claude turn runs from the human message through tool calls and results, and ends with a reply that is not a tool call", () => {
  assert.equal(turnOf([human("go")]), "running");
  assert.equal(turnOf([human("go"), uses("u1", 1)]), "running");
  assert.equal(turnOf([human("go"), uses("u1", 1), result("u1", 2)]), "running");
  assert.equal(turnOf([human("go"), uses("u1", 1), result("u1", 2), reply(3)]), "ended");
  assert.equal(turnOf([human("go"), reply(1, "stop_sequence")]), "ended");
  assert.equal(turnOf([human("go"), reply(1), human("more", 2)]), "running");
});

test("a turn the person interrupted has ended, whether the note stands alone or rides with a tool result", () => {
  assert.equal(turnOf([human("go"), uses("u1", 1), human("[Request interrupted by user]", 2)]), "ended");
  const withResult = result("u1", 2, [{ type: "text", text: "[Request interrupted by user for tool use]" }]);
  assert.equal(turnOf([human("go"), uses("u1", 1), withResult]), "ended");
});

test("the log's own end-of-turn record ends the turn; a subagent's does not", () => {
  assert.equal(turnOf([human("go"), uses("u1", 1), turnEnd]), "ended");
  const ofSubagent = J({ type: "system", subtype: "turn_duration", isSidechain: true });
  assert.equal(turnOf([human("go"), uses("u1", 1), ofSubagent]), "running");
});

test("text the command line injects (a local command's output) starts no turn; a reply without a stop reason changes nothing", () => {
  const injected = J({ type: "user", timestamp: T(5), message: { role: "user", content: "<local-command-stdout>Set model</local-command-stdout>" } });
  assert.equal(turnOf([human("go"), reply(1), injected]), "ended");
  assert.equal(turnOf([human("go"), reply(1), said(null, { type: "text", text: "…" }, 2)]), "ended");
  assert.equal(turnOf([human("go"), said(null, { type: "thinking", thinking: "" }, 1)]), "running");
});

test("the summary Claude writes when it compacts a conversation is no message from the person: it starts no turn and is not counted as one", () => {
  const summary = J({ type: "user", timestamp: T(7), isCompactSummary: true, isVisibleInTranscriptOnly: true,
    message: { role: "user", content: "This session is being continued from a previous conversation that ran out of context." } });
  const after = parseClaudeLog([human("go"), reply(1), summary].join("\n"), "s1");
  assert.equal(after.turnState, "ended");
  assert.equal(after.turns, 1);
  assert.equal(after.lastUserAt, Date.parse(T(0)));
  assert.equal(turnOf([human("go"), uses("u1", 1), summary, result("u1", 8)]), "running", "compacted in the middle of a turn: the turn goes on");
});

const base = { live: "idle", pendingAsk: false, lastAssistantText: "Сделал.", lastAssistantAt: 100, lastUserAt: 50, lastAt: 100,
  seenAt: 0, dismissedAt: 0, logExists: true, quiet: { since: 10 } };
const st = (o) => sessionState({ ...base, ...o }).state;

test("an agent that never told Herdr its status is read from its log: a running turn is working, an ended one is done until seen", () => {
  assert.equal(st({ turnState: "running" }), "working");
  assert.equal(st({ turnState: "ended" }), "done");
  assert.equal(st({ turnState: "ended", seenAt: 150 }), "idle");
  assert.equal(st({ turnState: null }), "idle");
  assert.equal(st({ turnState: undefined }), "idle");
});

test("a quiet agent's log counts only past the moment it went quiet: a turn cut by a restart is not working, an old reply is not news", () => {
  assert.equal(st({ turnState: "running", lastAt: 10 }), "idle");
  assert.equal(st({ turnState: "running", lastAt: 11 }), "working");
  assert.equal(st({ turnState: "ended", lastAt: 9, lastAssistantAt: 9 }), "idle");
});

test("a quiet agent still waits on a formal ask, a blocked subagent and a question in its reply", () => {
  assert.deepEqual(sessionState({ ...base, turnState: "running", pendingAsk: true }), { state: "waiting", blocking: true });
  assert.deepEqual(sessionState({ ...base, turnState: "running", childBlocked: true }), { state: "waiting", blocking: true });
  assert.equal(st({ turnState: "ended", lastAssistantText: "В ветке?" }), "waiting");
});

test("an agent that does report keeps Herdr's word whatever its log says", () => {
  assert.equal(st({ quiet: null, live: "idle", turnState: "running" }), "idle");
  assert.equal(st({ quiet: undefined, live: "working", agent: "claude", turnState: "ended" }), "working");
});

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "os", name: "Open source", projects: [{ id: "herdr-patchbay", name: "herdr-patchbay", folder: "~/IdeaProjects/herdr-patchbay" }] }] }), "/Users/a");
const term = (address, extra = {}) => ({ address, state: "live", parent: null, program: { key: "claude", agent: false },
  foreground: { argv: ["claude"], pid: 7, cwd: "/Users/a/IdeaProjects/herdr-patchbay" }, labels: { "revive.session": `s-${address}` }, ...extra });
const known = new Set(["claude"]);
const rowsOf = (terms, agents = []) => liveAgents(terms, { agents, spaces: [], pids: {}, known });

test("a terminal Herdr says never reported is quiet since its status was last cleared, else since it was made; one that reports is not", () => {
  const [cleared, fresh, word, listed, unsaid] = rowsOf([
    term("t1", { reported: false, status: null, status_ms: 500, created_ms: 100 }),
    term("t2", { reported: false, status: null, status_ms: null, created_ms: 100 }),
    term("t3", { reported: false, status: "idle" }),
    term("t4", { reported: false, status: null }),
    term("t5", { status: null }),
  ], [{ address: "t4", status: "working" }]);
  assert.deepEqual(cleared.quiet, { since: 500 });
  assert.deepEqual(fresh.quiet, { since: 100 });
  for (const row of [word, listed, unsaid]) assert.equal("quiet" in row, false, row.address);
  assert.equal(cleared.status, "idle");
});

test("end to end: a quiet Claude in the middle of a turn shows as working in the sidebar, and as idle once the same log is older than its restart", () => {
  const facts = { ...stubFacts({ id: "s-t1", agent: "claude" }), turns: 1, turnState: "running", lastAt: 900, lastUserAt: 900 };
  const sidebar = (statusMs) => liveSessions(rowsOf([term("t1", { reported: false, status: null, status_ms: statusMs })]), { "s-t1": facts },
    { version: 1, records: {} }, { config: CFG, exists: () => true })[0].state;
  assert.equal(sidebar(500), "working");
  assert.equal(sidebar(1000), "idle");
});
