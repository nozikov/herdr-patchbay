import test from "node:test";
import assert from "node:assert/strict";
import { adapterFor } from "../agents/index.js";

const T0 = Date.parse("2026-01-01T10:00:00Z");
const at = (s) => new Date(T0 + s * 1000).toISOString();
const human = (s, text = "go") => ({ type: "user", isSidechain: false, timestamp: at(s), message: { role: "user", content: text } });
const launch = (s, id, input = {}, stop = "tool_use") => ({ type: "assistant", isSidechain: false, timestamp: at(s),
  message: { id: `m${id}`, stop_reason: stop, content: [{ type: "tool_use", id, name: "Agent", input: { description: `job ${id}`, subagent_type: "general-purpose", ...input } }] } });
const said = (s, stop = "end_turn") => ({ type: "assistant", isSidechain: false, timestamp: at(s), message: { id: `s${s}`, stop_reason: stop, content: [{ type: "text", text: "ok" }] } });
const R = (data) => {
  const [id, ...tags] = data.split(" "), value = (name) => tags.find((t) => t.startsWith(name))?.slice(name.length) ?? "";
  return { result: { calls: [id], failed: tags.includes("ERR"), ...(tags.includes("ASYNC") ? { launched: { model: value("model="), agent: value("agent=") } } : {}) } };
};
const feedTo = (t, r) => (r?.result ? t.results(r.result) : t.feed(r));
const note = (s, id, status = "completed") => ({ type: "attachment", isSidechain: false, timestamp: at(s),
  attachment: { type: "queued_command", commandMode: "task-notification", prompt: `<task-notification>\n<task-id>x</task-id>\n<tool-use-id>${id}</tool-use-id>\n<status>${status}</status>\n</task-notification>`, timestamp: at(s) } });
const tracker = (...recs) => { const t = adapterFor("claude").tasks(); for (const r of recs) feedTo(t, r); return t; };

test("adapterFor: claude and codex; codex has no task news; unknown and prototype names null", () => {
  assert.equal(adapterFor("claude").kind, "claude");
  assert.equal(adapterFor("codex").kind, "codex");
  assert.equal(adapterFor("codex").tasks, undefined);
  for (const k of ["x", "constructor", "toString", null, undefined]) assert.equal(adapterFor(k), null);
});

test("an async launch is a running background task; the turn ends with the agent's reply", () => {
  const s = tracker(human(0), launch(1, "tu1", { model: "sonnet" }), R("tu1 ASYNC model=claude-sonnet-5-5 agent=ag1"), said(3)).state(T0 + 5000);
  assert.equal(s.turn, "ended");
  assert.deepEqual(s.tasks, [{ id: "tu1", title: "job tu1", type: "general-purpose", model: "claude-sonnet-5-5", background: true, agentId: "ag1",
    status: "running", startedAt: T0 + 1000, endedAt: null, activity: null }]);
});

test("its notification makes it done and the agent takes a turn", () => {
  const s = tracker(human(0), launch(1, "tu1"), R("tu1 ASYNC"), said(3), note(40, "tu1")).state();
  assert.equal(s.tasks[0].status, "done");
  assert.equal(s.tasks[0].endedAt, T0 + 40000);
  assert.equal(s.turn, "running");
});

test("a notification as a user record, a queue-operation, and repeats all work and never go back", () => {
  const xml = (st) => `<task-notification>\n<tool-use-id>tu1</tool-use-id>\n<status>${st}</status>\n</task-notification>`;
  const base = [human(0), launch(1, "tu1"), R("tu1 ASYNC"), said(3)];
  let s = tracker(...base, { type: "user", isSidechain: false, timestamp: at(9), origin: { kind: "task-notification" }, message: { role: "user", content: xml("completed") } }).state();
  assert.equal(s.tasks[0].status, "done");
  s = tracker(...base, { type: "queue-operation", operation: "enqueue", timestamp: at(9), content: xml("failed") }, note(10, "tu1")).state();
  assert.equal(s.tasks[0].status, "failed");
});

test("any status but completed is failed; notices for unknown launches (shell jobs) are ignored", () => {
  for (const st of ["failed", "killed", "stopped"]) assert.equal(tracker(launch(1, "tu1"), R("tu1 ASYNC"), note(5, "tu1", st)).state().tasks[0].status, "failed");
  assert.equal(tracker(launch(1, "tu1"), R("tu1 ASYNC"), note(5, "other")).state().tasks[0].status, "running");
});

test("a foreground launch is running and not background until its result closes it", () => {
  const t = tracker(human(0), launch(1, "tu1"));
  assert.equal(t.state().turn, "running");
  assert.equal(t.state().tasks[0].background, false);
  assert.equal(t.state().tasks[0].status, "running");
  feedTo(t, R("tu1"));
  assert.equal(t.state().tasks[0].status, "done");
  assert.equal(tracker(launch(1, "tu2"), R("tu2 ERR")).state().tasks[0].status, "failed");
});

test("the old name Task counts", () => {
  const rec = launch(1, "tu1"); rec.message.content[0].name = "Task";
  assert.equal(tracker(rec).state().tasks.length, 1);
});

test("turn: unknown with nothing seen, running mid-tool, ended after end_turn, running again after the person writes", () => {
  assert.equal(tracker().state().turn, "unknown");
  assert.equal(tracker(human(0), said(1, "tool_use")).state().turn, "running");
  assert.equal(tracker(human(0), said(1)).state().turn, "ended");
  assert.equal(tracker(said(1), human(5)).state().turn, "running");
  assert.equal(tracker(human(0), { type: "user", isSidechain: false, message: { content: [{ type: "text", text: "[Request interrupted by user]" }] } }).state().turn, "ended");
});

test("sidechain records are not the main agent", () => {
  const side = { ...said(5, "end_turn"), isSidechain: true };
  const sideLaunch = { ...launch(6, "tuX"), isSidechain: true };
  const s = tracker(human(0), said(1, "tool_use"), side, sideLaunch).state();
  assert.equal(s.turn, "running");
  assert.equal(s.tasks.length, 0);
});

test("finished tasks go when the person writes; running ones stay", () => {
  const t = tracker(launch(1, "a"), R("a ASYNC"), launch(2, "b"), R("b ASYNC"), note(9, "a"));
  assert.deepEqual(t.state().tasks.map((x) => [x.id, x.status]), [["a", "done"], ["b", "running"]]);
  t.feed({ type: "attachment", isSidechain: false, attachment: { type: "queued_command", commandMode: "prompt", prompt: "more" } });
  assert.deepEqual(t.state().tasks.map((x) => x.id), ["b"]);
});

test("feeding the same records twice changes nothing: the tracker converges, and a finished task the person moved past never comes back", () => {
  const recs = [human(0), launch(1, "a"), R("a ASYNC model=claude-opus-5-5"), launch(2, "b"), R("b ASYNC"), said(3), note(9, "a"), human(20), said(21)];
  const once = tracker(...recs), twice = tracker(...recs, ...recs);
  assert.deepEqual(twice.state(), once.state());
  assert.deepEqual(once.state().tasks.map((x) => x.id), ["b"]);
  const t = tracker(launch(1, "a"), R("a ASYNC"), said(2));
  const before = t.state();
  for (const r of [launch(1, "a"), R("a ASYNC"), said(2)]) feedTo(t, r);
  assert.deepEqual(t.state(), before);
});

test("taskLog: the subagent's own log next to the session's; null without an agent id", () => {
  const a = adapterFor("claude");
  assert.equal(a.taskLog("/h/.claude/projects/p/sess-1.jsonl", { agentId: "abc123" }), "/h/.claude/projects/p/sess-1/subagents/agent-abc123.jsonl");
  assert.equal(a.taskLog("/h/p/sess-1.jsonl", { agentId: null }), null);
  assert.equal(a.taskLog("/h/p/sess-1.jsonl", { agentId: "../x" }), null);
  assert.equal(a.taskLog(null, { agentId: "abc" }), null);
  const t = tracker(launch(1, "tu1"), R("tu1 ASYNC agent=abc123"));
  assert.equal(t.state().tasks[0].agentId, "abc123");
});

const rec = (type, content) => JSON.stringify({ type, isSidechain: true, message: { content } });
const use = (name, input) => rec("assistant", [{ type: "tool_use", id: "x", name, input }]);
test("activityOf: a call in the main agent's words, thinking without its words, nothing from results or replies", () => {
  const a = adapterFor("claude");
  assert.deepEqual(a.activityOf(use("Read", { file_path: "/a/b/x.js" })), { key: "doing.read", params: { name: "x.js" } });
  assert.deepEqual(a.activityOf(use("Bash", { command: "npm test" })), { key: "doing.run", params: { cmd: "npm test" } });
  assert.deepEqual(a.activityOf(rec("assistant", [{ type: "thinking", thinking: "secret plan" }])), { key: "doing.thinking" });
  assert.equal(JSON.stringify(a.activityOf(rec("assistant", [{ type: "thinking", thinking: "secret plan" }]))).includes("secret"), false);
  assert.equal(a.activityOf(rec("assistant", [{ type: "text", text: "done" }])), null);
  assert.equal(a.activityOf(use("SubagentHandback", { message: "x" })), null);
});

test("activityOf: a tail that starts mid-line, an empty tail, and a tool result's text never leak; a result as the newest record is deciding the next step, thinking", () => {
  const a = adapterFor("claude");
  const tail = `ng":"tail of a cut line"}]}}\n${use("Grep", { pattern: "foo" })}\n`;
  assert.deepEqual(a.activityOf(tail), { key: "doing.grep", params: { pattern: "foo" } });
  assert.equal(a.activityOf(""), null);
  assert.equal(a.activityOf(null), null);
  const after = `${use("Read", { file_path: "/a/x.js" })}\n${rec("user", [{ type: "tool_result", tool_use_id: "x", content: "SECRET OUTPUT" }])}\n`;
  assert.deepEqual(a.activityOf(after), { key: "doing.thinking" });
  const alone = JSON.stringify(a.activityOf(`${rec("user", [{ type: "tool_result", content: "SECRET" }])}\n`));
  assert.ok(!alone.includes("SECRET") && alone.includes("doing.thinking"));
});

test("taskTail: the newest tool call of the subagent's own chain, whatever follows it; else a bare marker", async () => {
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const a = adapterFor("claude");
  const file = `${mkdtempSync(`${tmpdir()}/pb-tail-`)}/agent-x.jsonl`;
  const run = (lines) => { writeFileSync(file, lines.map((l) => `${l}\n`).join("")); return execFileSync("sh", ["-c", a.taskTail, "tail", file]).toString(); };
  const own = (role, block) => JSON.stringify({ parentUuid: "p", isSidechain: true, agentId: "x", message: { role, content: [block] }, type: role });
  const call = own("assistant", { type: "tool_use", id: "t1", name: "Read", input: { file_path: "/a/x.js" } });
  const result = own("user", { type: "tool_result", tool_use_id: "t1", content: "SECRET OUTPUT" });
  const thinking = own("assistant", { type: "thinking", thinking: "private words" });
  const dump = JSON.stringify({ type: "api-request-blob", body: `"role":"assistant" "type":"tool_use" ${"x".repeat(2000)}` });
  const out = run([call, result, thinking, dump]);
  assert.equal(out.trim(), call, "the call stands while it reads the result and thinks");
  assert.ok(!out.includes("SECRET") && !out.includes("private words"));
  assert.deepEqual(a.activityOf(out).key, a.activityOf(`${call}\n`).key);
  assert.deepEqual(a.activityOf(run([thinking])), { key: "doing.thinking" }, "no call yet");
  assert.equal(run([dump]), "", "nothing of its own chain");
  assert.equal(execFileSync("sh", ["-c", a.taskTail, "tail", `${file}.missing`]).toString(), "");
});

const claudeConv = async (...lines) => {
  const { Conversation } = await import("../conversation.js");
  const c = new Conversation("claude");
  c.feed(lines.map((l, i) => ({ off: i, kind: "line", data: JSON.stringify(l) })));
  return c;
};

test("the permission mode: the fixture ends on default (asks)", async () => {
  const { readFileSync } = await import("node:fs");
  const { Conversation } = await import("../conversation.js");
  const c = new Conversation("claude");
  let off = 0;
  const recs = [];
  for (const line of readFileSync(new URL("./fixtures/claude-mode.jsonl", import.meta.url), "utf8").split("\n")) {
    if (line.trim()) recs.push({ off, kind: "line", data: line });
    off += Buffer.byteLength(line) + 1;
  }
  c.feed(recs);
  assert.deepEqual(c.meta.mode, { key: "mode.ask", free: false });
});

test("Claude modes: bypassPermissions acts freely; an unknown value shows nothing; a subagent's record is ignored", async () => {
  const pm = (permissionMode) => ({ type: "permission-mode", permissionMode });
  assert.deepEqual((await claudeConv(pm("bypassPermissions"))).meta.mode, { key: "mode.bypass", free: true });
  assert.equal((await claudeConv(pm("zzz"))).meta.mode, undefined);
  const side = { ...human(1), isSidechain: true, permissionMode: "bypassPermissions" };
  assert.deepEqual((await claudeConv(pm("default"), side)).meta.mode, { key: "mode.ask", free: false });
});

test("unwrap: one message's hc tag comes off; two messages in the box, or a tag inside, stay as they are", () => {
  const { unwrap } = adapterFor("claude");
  assert.equal(unwrap('<hc from="t2">fix it\nand test</hc>'), "fix it\nand test");
  assert.equal(unwrap("fix it"), "fix it");
  const two = '<hc from="t2">one</hc>\n<hc from="t3">two</hc>';
  assert.equal(unwrap(two), two);
  const inner = '<hc from="t2">say </hc> please</hc>';
  assert.equal(unwrap(inner), inner);
  const opened = '<hc from="t2">quote <hc from="x"> here</hc>';
  assert.equal(unwrap(opened), opened);
});

const tu = (id, extra = {}) => ({ type: "tool_use", id, name: "Agent", input: { description: `job ${id}` }, ...extra });
const asst = (s, content, extra = {}) => ({ type: "assistant", isSidechain: false, timestamp: at(s), message: { stop_reason: "tool_use", content }, ...extra });
const userRec = (s, content, extra = {}) => ({ type: "user", isSidechain: false, timestamp: at(s), message: { role: "user", content }, ...extra });
const ids = (t) => t.state().tasks.map((x) => [x.id, x.status]);

test("feed: what is not a main record changes nothing, and only main records move the clock: a later queue-operation or sidechain record does not stamp a result's end, a record without a time leaves the clock, a result before any time ends at null", () => {
  for (const r of [null, "x", 5, { kind: "line", type: "user" }, { type: "summary" }, { type: "queue-operation", operation: "dequeue", content: "<task-notification>" }]) {
    assert.deepEqual(tracker(r).state(), { turn: "unknown", tasks: [] }, JSON.stringify(r));
  }
  const laterNonMainRecordsThenResult = tracker(launch(1, "tu1"), { type: "queue-operation", operation: "enqueue", timestamp: at(50), content: "hi" }, { ...said(60), isSidechain: true },
    { type: "attachment", isSidechain: false, timestamp: at(7), attachment: { type: "other" } }, R("tu1"));
  assert.deepEqual(laterNonMainRecordsThenResult.state().tasks.map((x) => [x.status, x.endedAt]), [["done", T0 + 7000]]);
  assert.equal(laterNonMainRecordsThenResult.state().turn, "running");
  assert.equal(tracker({ ...launch(1, "a"), timestamp: undefined }, R("a")).state().tasks[0].endedAt, null);
  assert.equal(tracker({ ...launch(1, "a"), timestamp: undefined }).state().tasks[0].startedAt, null);
});

test("assistant: an API error ends the turn and launches nothing; stop_sequence ends it; odd blocks are passed by", () => {
  assert.deepEqual(tracker(human(0), asst(1, [tu("a")], { isApiErrorMessage: true })).state(), { turn: "ended", tasks: [] });
  assert.equal(tracker(human(0), said(1, "stop_sequence")).state().turn, "ended");
  assert.equal(tracker(human(0), { type: "assistant", isSidechain: false }).state().turn, "running");
  const t = tracker(asst(1, [null, { type: "text" }, tu("a", { name: "Read" }), tu(""), tu(null), { ...tu("b"), input: undefined }, tu(7, { input: { description: 3, subagent_type: 4, model: 5, run_in_background: "yes" } })]));
  assert.deepEqual(t.state().tasks, [
    { id: "b", title: "", type: "", model: null, background: false, agentId: null, status: "running", startedAt: T0 + 1000, endedAt: null, activity: null },
    { id: "7", title: "3", type: "4", model: "5", background: false, agentId: null, status: "running", startedAt: T0 + 1000, endedAt: null, activity: null }]);
  assert.equal(tracker(asst(1, [tu("a", { input: { run_in_background: true } })])).state().tasks[0].background, true);
  assert.equal(tracker(asst(1, "not a list")).state().tasks.length, 0);
});

test("assistant: a launch seen again keeps its first record; past TASKS_KEPT (200) the oldest goes", () => {
  const first = tracker(asst(1, [tu("a")]), asst(5, [tu("a", { input: { description: "again" } })])).state().tasks;
  assert.deepEqual(first.map((x) => [x.title, x.startedAt]), [["job a", T0 + 1000]]);
  const many = tracker(...Array.from({ length: 201 }, (_, i) => asst(1, [tu(`k${i}`)]))).state().tasks;
  assert.equal(many.length, 200);
  assert.deepEqual([many[0].id, many[199].id], ["k1", "k200"]);
});

test("user: each kind of user record in its order: a tool result is not the person, even with text beside it; a notification by origin or injected without one ends its task and the agent takes a turn; the person drops finished tasks and starts a turn", () => {
  const run = (...recs) => tracker(launch(1, "a"), R("a ASYNC"), said(2), ...recs);
  const xml = "<task-notification><tool-use-id>a</tool-use-id><status>completed</status></task-notification>";
  const toolResultWithText = userRec(3, [{ type: "text", text: "hi" }, { type: "tool_result", content: "x" }]);
  assert.equal(run(toolResultWithText).state().turn, "ended");
  const notificationByOriginInBlocks = run(userRec(3, [{ type: "text", text: xml }, { type: "image" }], { origin: { kind: "task-notification" } }));
  assert.deepEqual([notificationByOriginInBlocks.state().turn, ...ids(notificationByOriginInBlocks)], ["running", ["a", "done"]]);
  for (const extra of [{ isMeta: true }, { isCompactSummary: true }, { isVisibleInTranscriptOnly: true }, { origin: { kind: "hook" } }]) {
    assert.equal(run(userRec(3, "go on", extra)).state().turn, "ended", JSON.stringify(extra));
  }
  assert.equal(run(userRec(3, "go on", { origin: { kind: "human" } })).state().turn, "running");
  assert.equal(run(human(0), userRec(3, "[Request interrupted by user for tool use]")).state().turn, "ended");
  for (const text of ["<system-reminder>x</system-reminder>", "Caveat: The messages below", "   ", "", 42]) {
    assert.equal(run(userRec(3, text)).state().turn, "ended", String(text));
  }
  const injectedWithoutOrigin = run(userRec(3, `  ${xml}`));
  assert.deepEqual([injectedWithoutOrigin.state().turn, ...ids(injectedWithoutOrigin)], ["running", ["a", "done"]]);
  const thePersonAfterTheTaskEnded = run(note(3, "a"), said(4), userRec(5, [{ type: "text", text: "next" }]));
  assert.deepEqual(thePersonAfterTheTaskEnded.state(), { turn: "running", tasks: [] });
});

test("queued: a prompt from the person starts a turn; one from elsewhere or of another mode does not", () => {
  const q = (attachment) => ({ type: "attachment", isSidechain: false, timestamp: at(9), attachment: { type: "queued_command", ...attachment } });
  assert.equal(tracker(said(1), q({ commandMode: "prompt", prompt: "x" })).state().turn, "running");
  assert.equal(tracker(said(1), q({ commandMode: "prompt", prompt: "x", origin: { kind: "human" } })).state().turn, "running");
  assert.equal(tracker(said(1), q({ commandMode: "prompt", prompt: "x", origin: { kind: "hook" } })).state().turn, "ended");
  assert.equal(tracker(said(1), q({ commandMode: "bash", prompt: "x" })).state().turn, "ended");
  const xml = "<task-notification><task-id>a</task-id><status>killed</status></task-notification>";
  const t = tracker(launch(1, "a"), R("a ASYNC"), said(2), q({ commandMode: "task-notification", prompt: [{ type: "text", text: xml }] }));
  assert.deepEqual(t.state().tasks.map((x) => [x.status, x.endedAt]), [["failed", T0 + 9000]]);
});

test("activityOf: the newest main-agent or result record counts; other lines and empty replies are passed by", () => {
  const a = adapterFor("claude");
  const read = use("Read", { file_path: "/a/x.js" });
  assert.deepEqual(a.activityOf(`${read}\n{"type":"system"}\nnull\n42\n"s"\n`), { key: "doing.read", params: { name: "x.js" } });
  assert.deepEqual(a.activityOf(rec("assistant", [{ type: "redacted_thinking" }])), { key: "doing.thinking" });
  assert.equal(a.activityOf(rec("assistant", [])), null);
  assert.equal(a.activityOf(JSON.stringify({ type: "assistant" })), null);
  assert.equal(a.activityOf(`${read}\n${rec("assistant", [{ type: "text", text: "done" }])}`), null);
  assert.deepEqual(a.activityOf(rec("assistant", [{ type: "tool_use" }])), a.activityOf(use("", {})));
  assert.deepEqual(a.activityOf(rec("assistant", [{ type: "tool_use", name: "Grep" }])), a.activityOf(use("Grep", {})));
  assert.deepEqual(a.activityOf(`${rec("user", "x")}\n{"type":"system"}`), { key: "doing.thinking" });
});

test("taskTail: a tool call over 64 KB is passed by and the call before it stands; only the last 512 KB are read", async () => {
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const a = adapterFor("claude");
  const file = `${mkdtempSync(`${tmpdir()}/pb-tail-`)}/agent-x.jsonl`;
  const run = (lines) => { writeFileSync(file, lines.map((l) => `${l}\n`).join("")); return execFileSync("sh", ["-c", a.taskTail, "tail", file]).toString().trim(); };
  const own = (input) => JSON.stringify({ parentUuid: "p", isSidechain: true, message: { role: "assistant", content: [{ type: "tool_use", id: "t", name: "Write", input }] }, type: "assistant" });
  const small = own({ file_path: "/a/small.js", content: "x" });
  const huge = own({ file_path: "/a/huge.js", content: "x".repeat(70000) });
  assert.equal(run([small, huge]), small);
  const old = own({ file_path: "/a/old.js", content: "x" });
  const filler = JSON.stringify({ type: "api-request-blob", body: "y".repeat(600000) });
  assert.equal(run([old, filler]), "");
});
