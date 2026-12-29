import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCodexLog } from "../lib/codex-log.js";

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("codex facts", () => {
  const f = parseCodexLog(read("codex-basic.jsonl"));
  assert.equal(f.agent, "codex"); assert.equal(f.id, "01a15d32-5cee-7750-85ce-d74a008bfa85");
  assert.equal(f.cwd, "/Users/a/p"); assert.equal(f.turns, 2); assert.ok(f.lastAssistantText.endsWith("?"));
});
test("file without session_meta", () => assert.equal(parseCodexLog('{"type":"response_item"}\n'), null));
test("codex timestamps", () => {
  const f = parseCodexLog(read("codex-basic.jsonl"));
  assert.equal(f.lastUserAt, Date.parse("2026-10-21T06:43:10.300Z"));
  assert.equal(f.lastAssistantAt, Date.parse("2026-10-21T06:43:15.400Z"));
});
test("imported rollout (no content tags): injected instructions and context and the [external_agent_tool_call|result] echoes of its tool calls are not words", () => {
  const f = parseCodexLog(read("codex-imported.jsonl"));
  assert.equal(f.turns, 1);
  assert.equal(f.lastAssistantText, "Запускаю сборку.");
  assert.equal(f.lastAssistantAt, Date.parse("2026-10-22T08:00:04.000Z"));
  assert.equal(f.lastUserAt, Date.parse("2026-10-22T08:00:03.000Z"));
});
test("incremental parser: lines pushed in pieces give the same facts as one parse", async () => {
  const { codexParser } = await import("../lib/codex-log.js");
  for (const name of ["codex-basic.jsonl", "codex-imported.jsonl"]) {
    const text = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
    const p = codexParser();
    const lines = text.split("\n");
    for (const l of lines.slice(0, 2)) p.push(l);
    p.facts();
    for (const l of lines.slice(2)) p.push(l);
    assert.deepEqual(p.facts(), parseCodexLog(text), name);
  }
});

test("codex activity after every prefix of the log", async () => {
  const { codexParser } = await import("../lib/codex-log.js");
  const lines = read("codex-activity.jsonl").split("\n").filter(Boolean);
  const NO_FACTS_YET = undefined;
  const afterLine = [
    ["session_meta, id only", NO_FACTS_YET],
    ["user message", { key: "thinking" }],
    ["reasoning", { key: "thinking" }],
    ["open shell call", { key: "run", params: { cmd: "npm test" } }],
    ["shell call answered", null],
    ["apply_patch without files", { key: "working" }],
    ["newer apply_patch on tree.js: the newest open call decides", { key: "edit", params: { name: "tree.js" } }],
    ["tree.js patch answered, the first still open", { key: "working" }],
    ["first apply_patch answered", null],
    ["unknown tool", { key: "tool", params: { name: "frobnicate" } }],
    ["unknown tool answered", null],
    ["a reply and nothing else", null],
    ["trailing user message", { key: "thinking" }],
  ];
  const p = codexParser();
  lines.forEach((l, i) => {
    p.push(l);
    const [line, want] = afterLine[i];
    if (want === NO_FACTS_YET) return;
    assert.deepEqual(p.facts().activity, want, `after line ${i + 1}, ${line}`);
  });
  const a = p.facts().activity, b = p.facts().activity;
  assert.equal(a, b);
});

test("codex activity: an MCP tool is named by its own short name", async () => {
  const { codexParser } = await import("../lib/codex-log.js");
  const p = codexParser();
  p.push('{"timestamp":"2026-11-10T09:00:00.000Z","type":"session_meta","payload":{"id":"c1","cwd":"/p"}}');
  p.push('{"timestamp":"2026-11-10T09:00:00.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Go"}]}}');
  p.push('{"timestamp":"2026-11-10T09:00:01.000Z","type":"response_item","payload":{"type":"function_call","name":"mcp__linear__list_issues","arguments":"{}","call_id":"c9"}}');
  assert.deepEqual(p.facts().activity, { key: "tool", params: { name: "list_issues" } });
});

test("Codex lifecycle: completion clears activity; the next turn works again; a completion of another turn is ignored, one that names no turn ends the current one", async () => {
  const { codexParser } = await import('../lib/codex-log.js');
  const p = codexParser();
  const push = (type, payload) => p.push(JSON.stringify({ timestamp: '2026-11-12T10:00:00Z', type, payload }));
  push('session_meta', { id: 's1' });
  push('event_msg', { type: 'task_started', turn_id: 'a' });
  assert.equal(p.facts().turnState, 'running');
  push('response_item', { type: 'function_call', name: 'exec_command', call_id: 'c', arguments: '{"cmd":"npm test"}' });
  push('event_msg', { type: 'task_complete', turn_id: 'a' });
  assert.equal(p.facts().turnState, 'ended');
  assert.equal(p.facts().activity, null);
  push('event_msg', { type: 'task_started', turn_id: 'b' });
  push('event_msg', { type: 'task_complete', turn_id: 'a' });
  assert.equal(p.facts().turnState, 'running');
  push('event_msg', { type: 'turn_aborted', turn_id: 'b' });
  assert.equal(p.facts().turnState, 'ended');
  push('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'continue' }] });
  assert.equal(p.facts().turnState, 'running');
  push('event_msg', { type: 'task_complete' });
  assert.equal(p.facts().turnState, 'ended');
});

test("codex facts after every line of every fixture log, codex-calls.jsonl walking every record kind and call name, are byte-equal to the base", async () => {
  const { snapshot, logFiles } = await import("./codex-snapshot.mjs");
  const base = JSON.parse(read("codex-facts.json"));
  const now = snapshot();
  assert.deepEqual(Object.keys(now), Object.keys(base));
  assert.ok(logFiles().includes("codex-calls.jsonl"));
  for (const name of Object.keys(base)) {
    assert.equal(now[name].length, base[name].length, `${name}: lines`);
    now[name].forEach((facts, i) => assert.equal(facts, base[name][i], `${name} line ${i + 1}`));
  }
});

test("codex: pushing a blank, unknown or waiting line (wait, sleep: calls that only wait are no work) keeps activity the same object", async () => {
  const { codexParser } = await import("../lib/codex-log.js");
  const p = codexParser();
  for (const line of read("codex-activity.jsonl").split("\n").slice(0, 4)) p.push(line);
  const before = p.facts().activity;
  assert.deepEqual(before, { key: "run", params: { cmd: "npm test" } });
  for (const line of ["", "  ", "{not json", "null", '{"type":"turn_context","payload":{}}', '{"type":"event_msg","payload":{"type":"agent_message"}}',
    '{"type":"response_item","payload":{"type":"function_call","name":"wait","call_id":"w"}}',
    '{"type":"response_item","payload":{"type":"function_call","name":"sleep","call_id":"z"}}',
    '{"type":"response_item","payload":{"type":"function_call_output","call_id":"nope"}}']) {
    p.push(line);
    assert.equal(p.facts().activity, before, `activity after ${JSON.stringify(line)}`);
  }
});

test("a reply without a valid time after a timed one resets lastAssistantAt to 0, keeping its words", () => {
  const meta = { timestamp: "2026-10-21T06:42:24.000Z", type: "session_meta", payload: { id: "s1", cwd: "/p" } };
  const reply = (timestamp, text) => ({ timestamp, type: "response_item",
    payload: { type: "message", role: "assistant", content: [{ type: "output_text", text }] } });
  const log = [meta, reply("2026-10-21T06:42:30.000Z", "Готово."), reply("no time", "Ещё вопрос?")].map((r) => JSON.stringify(r)).join("\n");
  const f = parseCodexLog(log);
  assert.equal(f.lastAssistantText, "Ещё вопрос?");
  assert.equal(f.lastAssistantAt, 0);
  assert.equal(f.lastAt, Date.parse("2026-10-21T06:42:30.000Z"), "a bad time does not move lastAt");
});

const META = '{"timestamp":"2026-11-10T09:00:00.000Z","type":"session_meta","payload":{"id":"c1","cwd":"/p"}}';
const userSays = (texts, kinds) => JSON.stringify({ timestamp: "2026-11-10T09:00:01.000Z", type: "response_item", payload: {
  type: "message", role: "user", content: texts.map((text) => ({ type: "input_text", text })),
  ...(kinds ? { internal_chat_message_metadata_passthrough: { content_item_kinds: kinds } } : {}) } });
const callLine = (name, args) => JSON.stringify({ timestamp: "2026-11-10T09:00:02.000Z", type: "response_item",
  payload: { type: "function_call", name, arguments: JSON.stringify(args), call_id: "c" } });
const activityAfter = (...lines) => parseCodexLog([META, userSays(["Go"]), ...lines].join("\n")).activity;

test("a tagged user message: only the items Codex tags user.text are a person's words, whatever their text", () => {
  const tagged = parseCodexLog([META, userSays(["<environment_context>cwd</environment_context>", "# AGENTS.md instructions x"], ["user.text", "environment"])].join("\n"));
  assert.equal(tagged.turns, 1);
  const none = parseCodexLog([META, userSays(["Hello"], ["environment"])].join("\n"));
  assert.equal(none.turns, 0);
  const untagged = parseCodexLog([META, userSays(["<environment_context>cwd</environment_context>"])].join("\n"));
  assert.equal(untagged.turns, 0, "without tags an injected block is not a turn");
});

test("a shell call runs its command without the shell's own bash -lc / sh -c / zsh -lc wrapper", () => {
  assert.deepEqual(activityAfter(callLine("shell", { command: ["bash", "-lc", "npm test"] })), { key: "run", params: { cmd: "npm test" } });
  assert.deepEqual(activityAfter(callLine("exec_command", { cmd: "zsh -lc git status" })), { key: "run", params: { cmd: "git status" } });
  assert.deepEqual(activityAfter(callLine("exec_command", { cmd: "sh -c ls" })), { key: "run", params: { cmd: "ls" } });
});

test("code mode: a script that runs commands through tools.exec_command({cmd: ...}) shows its last command; none: working", () => {
  const script = 'await tools.exec_command({cmd: "npm ci"}); await tools.exec_command({ cmd: "echo \\"hi\\"" });';
  const custom = (input) => JSON.stringify({ timestamp: "2026-11-10T09:00:02.000Z", type: "response_item",
    payload: { type: "custom_tool_call", name: "exec", input, call_id: "c" } });
  assert.deepEqual(activityAfter(custom(script)), { key: "run", params: { cmd: 'echo "hi"' } });
  assert.deepEqual(activityAfter(custom("const x = 1;")), { key: "working" });
});

test("code mode: a command put together from pieces is not named by its first piece", () => {
  assert.deepEqual(activityAfter(callLine("exec", { input: 'await tools.exec_command({cmd:"D="+dir+"; ls"})' })), { key: "working" });
});

test("code mode: a command in backticks or single quotes is shown as one in double quotes", () => {
  assert.deepEqual(activityAfter(callLine("exec", { input: "text(await tools.exec_command({cmd:`git status`}))" })), { key: "run", params: { cmd: "git status" } });
  assert.deepEqual(activityAfter(callLine("exec", { input: "await tools.exec_command({cmd: 'npm test'})" })), { key: "run", params: { cmd: "npm test" } });
});

test("a call named like an Object member (constructor) is a plain tool, not a crash", () => {
  assert.deepEqual(activityAfter(callLine("constructor", {})), { key: "tool", params: { name: "constructor" } });
});

test("the first session_meta names the session; a later one is ignored", () => {
  const later = '{"timestamp":"2026-11-10T09:00:03.000Z","type":"session_meta","payload":{"id":"c2","cwd":"/q"}}';
  const f = parseCodexLog([META, userSays(["Go"]), later].join("\n"));
  assert.equal(f.id, "c1");
  assert.equal(f.cwd, "/p");
});
