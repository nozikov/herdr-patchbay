import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseClaudeLog, claudeParser } from "../lib/claude-log.js";
import { subagentLog, subagentSteps } from "../lib/claude-tasks.js";
import { toolActivity } from "../lib/claude-tools.js";

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("basic facts", () => {
  const f = parseClaudeLog(read("claude-basic.jsonl"), "s1");
  assert.equal(f.id, "s1"); assert.equal(f.agent, "claude");
  assert.equal(f.cwd, "/Users/a/p"); assert.equal(f.branch, "feature/AB-2040-x");
  assert.equal(f.title, "Анализ SHELF_CODE"); assert.equal(f.turns, 2);
  assert.equal(f.lastAssistantText, "Готово. Что-нибудь ещё?"); assert.equal(f.pendingAsk, false);
  assert.ok(f.lastAt >= f.firstAt);
});
test("pending formal question", () => assert.equal(parseClaudeLog(read("claude-ask.jsonl"), "s2").pendingAsk, true));
test("truncated last line is skipped", () => assert.equal(parseClaudeLog(read("claude-truncated.jsonl"), "s3").turns, 1));
test("sidechain, meta and sdk records are ignored", () => assert.equal(parseClaudeLog(read("claude-basic.jsonl"), "s1").turns, 2));
test("no human message means no session", () => assert.equal(parseClaudeLog('{"type":"ai-title","aiTitle":"x"}\n', "s4"), null));
test("partial: a log tail without a human message still gives facts", () => {
  const tail = [
    '{"type":"ai-title","aiTitle":"Спека"}',
    '{"type":"assistant","cwd":"/Users/a/p","gitBranch":"issue-12","timestamp":"2026-11-10T10:00:00Z","message":{"stop_reason":"end_turn","content":[{"type":"text","text":"Готово?"}]}}',
  ].join("\n");
  assert.equal(parseClaudeLog(tail, "s5"), null);
  const f = parseClaudeLog(tail, "s5", { partial: true });
  assert.equal(f.turns, 0); assert.equal(f.title, "Спека"); assert.equal(f.cwd, "/Users/a/p"); assert.equal(f.branch, "issue-12");
  assert.equal(f.lastAssistantText, "Готово?"); assert.ok(f.lastAssistantAt > 0);
});
test("partial: a tail with nothing usable is still no session", () =>
  assert.equal(parseClaudeLog('{"type":"progress"}\n', "s6", { partial: true }), null));
test("incremental parser: lines pushed in pieces, the facts asked mid-way, give the same facts as one parse", async () => {
  for (const name of ["claude-basic.jsonl", "claude-ask.jsonl", "claude-truncated.jsonl", "claude-ask-split.jsonl", "claude-thinking-end.jsonl", "claude-tool-pending.jsonl", "claude-created.jsonl"]) {
    const lines = read(name).split("\n");
    const p = claudeParser("s1");
    const half = Math.floor(lines.length / 2);
    for (const l of lines.slice(0, half)) p.push(l);
    p.facts();
    for (const l of lines.slice(half)) p.push(l);
    assert.deepEqual(p.facts(), parseClaudeLog(read(name), "s1"), name);
  }
  const q = claudeParser("s5", { partial: true });
  q.push('{"type":"ai-title","aiTitle":"T"}');
  assert.equal(q.facts().title, "T");
});

test("an AskUserQuestion anywhere in the last assistant message is pending until answered", async () => {
  const text = read("claude-ask-split.jsonl");
  assert.equal(parseClaudeLog(text, "s7").pendingAsk, true);
  const answered = `${text}{"type":"user","timestamp":"2026-11-03T09:01:00.000Z","sessionId":"s7","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"ask1","content":"A"}]}}\n`;
  assert.equal(parseClaudeLog(answered, "s7").pendingAsk, false);
  const next = `${text}{"type":"assistant","timestamp":"2026-11-03T09:02:00.000Z","sessionId":"s7","message":{"id":"msg_2","role":"assistant","content":[{"type":"text","text":"x"}],"stop_reason":null}}\n`;
  assert.equal(parseClaudeLog(next, "s7").pendingAsk, false);
});
test("an end_turn with only thinking keeps the previous reply", () => {
  const f = parseClaudeLog(read("claude-thinking-end.jsonl"), "s8");
  assert.equal(f.lastAssistantText, "Тесты зелёные. Коммитить?");
  assert.equal(f.lastAssistantAt, Date.parse("2026-11-04T09:00:10.000Z"));
});
test("Claude writes one record per content block, records of one message share message.id: their text is joined for its end_turn", () => {
  const lines = [
    '{"type":"user","timestamp":"2026-11-05T09:00:00.000Z","sessionId":"s9","message":{"role":"user","content":"Go"}}',
    '{"type":"assistant","timestamp":"2026-11-05T09:00:10.000Z","sessionId":"s9","message":{"id":"m","role":"assistant","content":[{"type":"text","text":"Готово."}],"stop_reason":null}}',
    '{"type":"assistant","timestamp":"2026-11-05T09:00:11.000Z","sessionId":"s9","message":{"id":"m","role":"assistant","content":[{"type":"thinking","thinking":"t"}],"stop_reason":"end_turn"}}',
  ];
  assert.equal(parseClaudeLog(lines.join("\n"), "s9").lastAssistantText, "Готово.");
});

test("the last tool use without a result is the pending tool, one line", () => {
  const text = read("claude-tool-pending.jsonl");
  const f = parseClaudeLog(text, "s1");
  assert.equal(f.pendingTool, "git push origin 461-csv-export");
  const done = `${text}{"type":"user","timestamp":"2026-11-10T09:00:20.000Z","sessionId":"s1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t2","content":"ok"}]}}\n`;
  assert.equal(parseClaudeLog(done, "s1").pendingTool, null);
  const next = `${text}{"type":"user","timestamp":"2026-11-10T09:00:30.000Z","sessionId":"s1","message":{"role":"user","content":"stop"}}\n`;
  assert.equal(parseClaudeLog(next, "s1").pendingTool, null);
});
test("a tool other than Bash is named with its path; a long command keeps its head", () => {
  const rec = (input, name) => JSON.stringify({ type: "assistant", timestamp: "2026-11-10T09:00:05.000Z", sessionId: "s1",
    message: { id: "m", role: "assistant", content: [{ type: "tool_use", id: "t", name, input }], stop_reason: "tool_use" } });
  const head = '{"type":"user","timestamp":"2026-11-10T09:00:00.000Z","sessionId":"s1","message":{"role":"user","content":"Go"}}\n';
  assert.equal(parseClaudeLog(head + rec({ file_path: "/a/b.js", old_string: "x" }, "Edit"), "s1").pendingTool, "Edit /a/b.js");
  assert.equal(parseClaudeLog(head + rec({}, "WebSearch"), "s1").pendingTool, "WebSearch");
  const long = parseClaudeLog(head + rec({ command: `echo ${"a".repeat(400)}` }, "Bash"), "s1").pendingTool;
  assert.ok(long.startsWith("echo aaa")); assert.ok([...long].length <= 200); assert.ok(long.endsWith("…"));
  assert.equal(parseClaudeLog(read("claude-basic.jsonl"), "s1").pendingTool, null);
});
test("a pending AskUserQuestion is a question, not a permission: it gives its question text, not a pending tool, and no activity", () => {
  const f = parseClaudeLog(read("claude-ask.jsonl"), "s2");
  assert.equal(f.askText, "Какую схему?"); assert.equal(f.pendingTool, null);
  assert.equal(toolActivity({ name: "AskUserQuestion", input: { questions: [{ question: "Q?" }] } }), null);
  assert.equal(parseClaudeLog(read("claude-basic.jsonl"), "s1").askText, null);
});
test("an open subagent, plan exit or nameless tool is no command to allow; the last open use decides, even one that is none", () => {
  const head = '{"type":"user","timestamp":"2026-11-10T09:00:00.000Z","sessionId":"s1","message":{"role":"user","content":"Go"}}\n';
  const msg = (...uses) => head + JSON.stringify({ type: "assistant", timestamp: "2026-11-10T09:00:05.000Z", sessionId: "s1",
    message: { id: "m", role: "assistant", content: uses.map(([id, name, input]) => ({ type: "tool_use", id, name, input })), stop_reason: "tool_use" } });
  for (const name of ["Task", "Agent", "ExitPlanMode"]) {
    assert.equal(parseClaudeLog(msg(["t1", name, { description: "look around", prompt: "x", plan: "p" }]), "s1").pendingTool, null, name);
    assert.equal(parseClaudeLog(msg(["t0", "Bash", { command: "ls" }], ["t1", name, { description: "d" }]), "s1").pendingTool, null, name);
  }
  assert.equal(parseClaudeLog(msg(["t1", "", {}]), "s1").pendingTool, null);
  assert.equal(parseClaudeLog(msg(["t1", "Task", { description: "d" }], ["t2", "Bash", { command: "ls" }]), "s1").pendingTool, "ls");
});

test("createdFiles: each file whose tool result says \"File created successfully at: <path>\" (an overwrite says \"has been updated\", a subagent's is not the session's), with its time; toolUseResult's filePath is the exact path", () => {
  const f = parseClaudeLog(read("claude-created.jsonl"), "s1");
  assert.deepEqual(f.createdFiles, [
    { path: "/tmp/x/new.md", at: Date.parse("2026-11-10T10:00:05Z") },
    { path: "/tmp/x/code.js", at: Date.parse("2026-11-10T10:00:10Z") },
    { path: "/tmp/x/real (1).md", at: Date.parse("2026-11-10T10:01:05Z") },
    { path: "/tmp/x/notes.txt", at: Date.parse("2026-11-10T10:01:08Z") },
  ]);
  assert.deepEqual(parseClaudeLog(read("claude-basic.jsonl"), "s1").createdFiles, []);
});

test("createdFiles: the same array while nothing new is created (sameFacts compares by identity)", async () => {
  const lines = read("claude-created.jsonl").split("\n");
  const p = claudeParser("s1");
  for (const l of lines.slice(0, 3)) p.push(l);
  const a = p.facts().createdFiles;
  assert.equal(a.length, 1);
  p.push(lines[3]); p.push(lines[4]);
  assert.equal(p.facts().createdFiles, a, "an overwrite changes nothing");
  p.push(lines[5]); p.push(lines[6]);
  assert.notEqual(p.facts().createdFiles, a);
  assert.equal(p.facts().createdFiles.length, 2);
});

test("createdFiles: only the latest CREATED_KEEP are kept", async () => {
  const { CREATED_KEEP } = await import("../lib/claude-tools.js");
  const p = claudeParser("s1", { partial: true });
  for (let i = 0; i < CREATED_KEEP + 5; i++) {
    p.push(JSON.stringify({ type: "user", timestamp: new Date(1e12 + i * 1000).toISOString(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: `File created successfully at: /tmp/f${i}.md` }] } }));
  }
  const files = p.facts().createdFiles;
  assert.equal(files.length, CREATED_KEEP);
  assert.equal(files.at(-1).path, `/tmp/f${CREATED_KEEP + 4}.md`);
});

test("createdFiles: from the text alone, only Claude Code's known note (2.1.3xx adds \" (file state is current …)\") is cut off a path", () => {
  const rec = (text) => JSON.stringify({ type: "user", timestamp: "2026-11-10T10:00:00Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: text }] } });
  const paths = (text) => parseClaudeLog(rec(text), "s", { partial: true }).createdFiles.map((f) => f.path);
  assert.deepEqual(paths("File created successfully at: /tmp/a.md (file state is current in your context — no need to Read it back)"), ["/tmp/a.md"]);
  assert.deepEqual(paths("File created successfully at: /tmp/b (draft)"), ["/tmp/b (draft)"]);
});

test("activity after every prefix of the log", async () => {
  const lines = read("claude-activity.jsonl").split("\n").filter(Boolean);
  const cmd = `npm test -- --watch=false && ${"x".repeat(90)}`;
  const afterLine = [
    ["user message", { key: "thinking" }],
    ["thinking block", { key: "thinking" }],
    ["open Read", { key: "read", params: { name: "tree.js" } }],
    ["Read answered, nothing after", null],
    ["open Bash, one line, clipped to 80", { key: "run", params: { cmd: `${[...cmd].slice(0, 79).join("")}…` } }],
    ["Bash answered", null],
    ["unknown tool", { key: "tool", params: { name: "Frobnicate" } }],
    ["unknown tool answered", null],
    ["open Grep", { key: "grep", params: { pattern: "TODO" } }],
    ["open Glob: the newest open call decides", { key: "glob", params: { pattern: "**/*.js" } }],
    ["Glob answered, Grep still open", { key: "grep", params: { pattern: "TODO" } }],
    ["Grep answered", null],
    ["a reply and nothing else", null],
    ["trailing user message", { key: "thinking" }],
  ];
  const p = claudeParser("s1");
  lines.forEach((l, i) => {
    p.push(l);
    const [line, want] = afterLine[i];
    assert.deepEqual(p.facts().activity, want, `after line ${i + 1}, ${line}`);
  });
  const a = p.facts().activity, b = p.facts().activity;
  assert.equal(a, b, "same object while nothing changed (sameFacts compares by identity)");
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a, "plain JSON");
});
test("activity: an open Bash in the pending fixture is a run", () => {
  assert.deepEqual(parseClaudeLog(read("claude-tool-pending.jsonl"), "s1").activity,
    { key: "run", params: { cmd: "git push origin 461-csv-export" } });
});

test("activity: an MCP tool is named by its own short name (mcp__server__tool -> tool)", () => {
  const log = (name) => [
    '{"type":"user","timestamp":"2026-11-10T09:00:00.000Z","cwd":"/p","message":{"role":"user","content":"Go"}}',
    `{"type":"assistant","timestamp":"2026-11-10T09:00:01.000Z","cwd":"/p","message":{"role":"assistant","id":"m1","content":[{"type":"tool_use","id":"t1","name":"${name}","input":{}}]}}`,
  ].join("\n");
  assert.deepEqual(parseClaudeLog(log("mcp__claude_ai_Notion__notion-search"), "s1").activity, { key: "tool", params: { name: "notion-search" } });
  assert.deepEqual(parseClaudeLog(log("mcp__idea__get_file_problems"), "s1").activity, { key: "tool", params: { name: "get_file_problems" } });
  assert.deepEqual(parseClaudeLog(log("Frobnicate"), "s1").activity, { key: "tool", params: { name: "Frobnicate" } });
});

const J = (o) => JSON.stringify(o);
const human = (text, at = "2026-11-12T10:00:00Z") => J({ type: "user", timestamp: at, message: { role: "user", content: text } });
const call = (id, input, name = "Agent") => J({ type: "assistant", timestamp: "2026-11-12T10:00:01Z",
  message: { id: `m-${id}`, stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] } });
const asyncResult = (id, agentId) => J({ type: "user", timestamp: "2026-11-12T10:00:02Z", toolUseResult: { isAsync: true, status: "async_launched", agentId },
  message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content: [{ type: "text", text: `Async agent launched successfully.\nagentId: ${agentId} (internal ID)` }] }] } });
const notification = (id, agentId) => `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${id}</tool-use-id>\n<status>completed</status>\n</task-notification>`;
const tasksOf = (lines) => parseClaudeLog(lines.join("\n"), "s1").tasks;

test("tasks: a background launch (Agent, input description, subagent_type, prompt) runs from its async result until a task-notification names its tool-use-id or its task-id (the agentId)", () => {
  const launch = [human("go"), call("toolu_1", { description: "Builder check", subagent_type: "general-purpose", prompt: "Read the spec." })];
  assert.deepEqual(tasksOf(launch), [], "no result yet: not known to be in the background");
  const running = [...launch, asyncResult("toolu_1", "a77")];
  assert.deepEqual(tasksOf(running), [{ id: "toolu_1", name: "Builder check", type: "general-purpose", task: "Read the spec.", agentId: "a77",
    startedAt: Date.parse("2026-11-12T10:00:01Z") }]);
  const enqueue = J({ type: "queue-operation", operation: "enqueue", content: notification("toolu_1", "a77") });
  const queued = J({ type: "attachment", attachment: { type: "queued_command", commandMode: "task-notification", prompt: notification("toolu_1", "a77") } });
  const handed = J({ type: "user", origin: { kind: "task-notification" }, isMeta: true, message: { role: "user", content: notification("toolu_1", "a77") } });
  const byAgent = J({ type: "queue-operation", operation: "enqueue", content: "<task-notification><task-id>a77</task-id><status>failed</status></task-notification>" });
  const everyFormOfTheEnd = [enqueue, queued, handed, byAgent];
  for (const end of everyFormOfTheEnd) assert.deepEqual(tasksOf([...running, end]), [], end.slice(0, 40));
});

test("tasks: a foreground call or an error is no task; an older launch named Task counts; a notice for a launch never seen changes nothing; a sidechain launch (a subagent's own) is not the session's", () => {
  const fg = J({ type: "user", message: { role: "user", content: [{ tool_use_id: "toolu_2", type: "tool_result", content: "the report" }] } });
  assert.deepEqual(tasksOf([human("go"), call("toolu_2", { description: "x" }), fg]), []);
  const err = J({ type: "user", message: { role: "user", content: [{ tool_use_id: "toolu_3", type: "tool_result", is_error: true, content: "Async agent launched? no" }] } });
  assert.deepEqual(tasksOf([human("go"), call("toolu_3", { description: "x" }), err]), []);
  const lines = [human("go"), call("toolu_4", { description: "y" }, "Task"), asyncResult("toolu_4", "a4"),
    J({ type: "queue-operation", operation: "enqueue", content: notification("toolu_9", "a9") })];
  assert.deepEqual(tasksOf(lines).map((x) => x.id), ["toolu_4"]);
  const side = J({ type: "assistant", isSidechain: true, message: { content: [{ type: "tool_use", id: "toolu_5", name: "Agent", input: {} }] } });
  assert.deepEqual(tasksOf([human("go"), side, asyncResult("toolu_5", "a5")]), []);
});

test("tasks: the same array while nothing changes (facts compare by identity)", () => {
  const p = claudeParser("s1");
  for (const l of [human("go"), call("toolu_1", { description: "a" }), asyncResult("toolu_1", "a1")]) p.push(l);
  const first = p.facts().tasks;
  p.push(human("more"));
  assert.equal(p.facts().tasks, first);
});

test("subagentLog: a background subagent writes its own log next to the session's, <log without .jsonl>/subagents/agent-<id>.jsonl, only for a plain agent id", () => {
  assert.equal(subagentLog("/h/.claude/projects/p/s1.jsonl", "a77"), "/h/.claude/projects/p/s1/subagents/agent-a77.jsonl");
  assert.equal(subagentLog("/h/.claude/projects/p/s1.jsonl", "../x"), null);
  assert.equal(subagentLog("/h/.claude/projects/p/s1.jsonl", null), null);
  assert.equal(subagentLog(null, "a77"), null);
});

test("subagentSteps: from the end of its own log (the read may start mid-line), its tool calls, oldest first, the last n; thinking while it decides (its newest record a thought or a tool's result); done at its hand-back or end_turn", () => {
  const rec = (type, content, at, extra = {}) => J({ type, isSidechain: true, timestamp: at, message: { role: type, content, ...extra } });
  const use = (name, input) => ({ type: "tool_use", id: name, name, input });
  const lines = ['{"half a line', rec("user", "task text", "2026-11-12T10:00:00Z"),
    rec("assistant", [use("Read", { file_path: "/x/spec.md" })], "2026-11-12T10:00:01Z"),
    rec("user", [{ type: "tool_result", tool_use_id: "Read", content: "…" }], "2026-11-12T10:00:02Z"),
    rec("assistant", [use("Grep", { pattern: "HoverCard" })], "2026-11-12T10:00:03Z"),
    rec("user", [{ type: "tool_result", tool_use_id: "Grep", content: "…" }], "2026-11-12T10:00:04Z")];
  const r = subagentSteps(lines.join("\n"));
  assert.deepEqual(r.steps.map((s) => s.activity.key), ["read", "grep", "thinking"]);
  assert.equal(r.steps[2].at, Date.parse("2026-11-12T10:00:04Z")); assert.equal(r.done, false);
  assert.deepEqual(subagentSteps(lines.join("\n"), 2).steps.map((s) => s.activity.key), ["grep", "thinking"]);
  const over = subagentSteps([...lines, rec("assistant", [use("SubagentHandback", { message: "report" })], "2026-11-12T10:00:05Z")].join("\n"));
  assert.equal(over.done, true); assert.deepEqual(over.steps.map((s) => s.activity.key), ["read", "grep"]);
  assert.equal(subagentSteps([...lines, rec("assistant", [{ type: "text", text: "done" }], "2026-11-12T10:00:06Z", { stop_reason: "end_turn" })].join("\n")).done, true);
  assert.deepEqual(subagentSteps(""), { steps: [], done: false });
});

test("subagentSteps takes every record of the subagent's own log, as every record there is a sidechain one, whatever its isSidechain flag; a record without a time gives a step at 0 (unknown)", () => {
  const use = (name, input) => ({ type: "tool_use", id: name, name, input });
  const lines = [J({ type: "assistant", timestamp: "2026-11-12T10:00:01Z", message: { role: "assistant", content: [use("Read", { file_path: "/x/a.md" })] } }),
    J({ type: "assistant", isSidechain: false, message: { role: "assistant", content: [use("Grep", { pattern: "x" })] } })];
  const r = subagentSteps(lines.join("\n"));
  assert.deepEqual(r.steps.map((s) => [s.activity.key, s.at]), [["read", Date.parse("2026-11-12T10:00:01Z")], ["grep", 0]]);
});

test("activity: a person's message empties the open calls, so a call left without a result is no longer the activity", () => {
  const log = [
    '{"type":"user","timestamp":"2026-11-10T09:00:00.000Z","cwd":"/p","message":{"role":"user","content":"Go"}}',
    '{"type":"assistant","timestamp":"2026-11-10T09:00:01.000Z","cwd":"/p","message":{"role":"assistant","id":"m1","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}',
  ];
  assert.notEqual(parseClaudeLog(log.join("\n"), "s1").activity?.key, "thinking");
  const after = [...log, '{"type":"user","timestamp":"2026-11-10T09:00:02.000Z","cwd":"/p","message":{"role":"user","content":"Stop, do this instead"}}'];
  assert.deepEqual(parseClaudeLog(after.join("\n"), "s1").activity, { key: "thinking" });
});

const textOnlyAsync = (id, agentId) => J({ type: "user", timestamp: "2026-11-12T10:00:02Z",
  message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content: [{ type: "text", text: `Async agent launched successfully.\nagentId: ${agentId} (internal ID)` }] }] } });

test("tasks: a result whose text alone says \"Async agent launched\" (no toolUseResult) puts it in the background, its agentId read from the text", () => {
  const lines = [human("go"), call("toolu_1", { description: "d" }), textOnlyAsync("toolu_1", "a12")];
  assert.deepEqual(tasksOf(lines).map((x) => [x.id, x.agentId]), [["toolu_1", "a12"]]);
});

test("tasks: a user record whose text starts with <task-notification> (no origin) ends it; a resumed one that notifies again is still over", () => {
  const running = [human("go"), call("toolu_1", { description: "d" }), asyncResult("toolu_1", "a77")];
  const said = J({ type: "user", message: { role: "user", content: `  ${notification("toolu_1", "a77")}` } });
  assert.deepEqual(tasksOf([...running, said]), []);
  assert.deepEqual(tasksOf([...running, said, asyncResult("toolu_1", "a77"), said]), []);
});

test("tasks: a task-notification on a meta user record is noticed before the sidechain and meta filter, and is not a turn", () => {
  const running = [human("go"), call("toolu_1", { description: "d" }), asyncResult("toolu_1", "a77")];
  const handed = J({ type: "user", origin: { kind: "task-notification" }, isMeta: true, message: { role: "user", content: notification("toolu_1", "a77") } });
  const f = parseClaudeLog([...running, handed].join("\n"), "s1");
  assert.deepEqual(f.tasks, []);
  assert.equal(f.turns, 1);
});

test("tasks: only launches seen in the read part of the log count (a tail may start after one)", () => {
  const tail = [human("go"), asyncResult("toolu_1", "a77")];
  assert.deepEqual(tasksOf(tail), []);
});

test("tasks: at most 200 launches are remembered, the oldest dropped first", () => {
  const lines = [human("go")];
  for (let i = 0; i <= 200; i++) lines.push(call(`toolu_${i}`, { description: `d${i}` }), asyncResult(`toolu_${i}`, `a${i}`));
  const ids = tasksOf(lines).map((x) => x.id);
  assert.equal(ids.length, 200);
  assert.equal(ids[0], "toolu_1");
  assert.equal(ids.at(-1), "toolu_200");
});

test("createdFiles: toolUseResult's exact path counts only for a lone result whose text says created; several results are read from their text", () => {
  const rec = (contents, toolUseResult) => J({ type: "user", timestamp: "2026-11-10T10:00:00Z", toolUseResult,
    message: { role: "user", content: contents.map((content, i) => ({ type: "tool_result", tool_use_id: `t${i}`, content })) } });
  const paths = (r) => parseClaudeLog(r, "s", { partial: true }).createdFiles.map((x) => x.path);
  const made = { type: "create", filePath: "/tmp/exact (1).md" };
  assert.deepEqual(paths(rec(["File created successfully at: /tmp/exact (1).md (file state is current)"], made)), ["/tmp/exact (1).md"]);
  assert.deepEqual(paths(rec(["The file /tmp/exact (1).md has been updated."], made)), []);
  assert.deepEqual(paths(rec(["File created successfully at: /tmp/a.md", "File created successfully at: /tmp/b.md"], made)), ["/tmp/a.md", "/tmp/b.md"]);
});
