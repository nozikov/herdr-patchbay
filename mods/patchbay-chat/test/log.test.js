import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, openSync, writeSync, closeSync, appendFileSync, statSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resultText } from "../tool-output.js";
import { summary } from "../work-summary.js";
import { mdParts } from "../md-parts.js";
import { newest, readLog, result, reply, block, row, PAGE_BYTES } from "./log-rows.mjs";
import { Conversation, feedAsync, turnEnds } from "../conversation.js";
import { CAP, CATCH_UP_CAP, LogTail, mayAutoLoad } from "../tail.js";
import en from "../../patchbay/lib/locales/en.js";

const FIX = new URL("../../patchbay/test/fixtures/", import.meta.url);
const OWN = new URL("./fixtures/", import.meta.url);

function jsonRecords(text) {
  const out = [];
  let off = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) out.push({ off, kind: "line", data: line });
    off += Buffer.byteLength(line) + 1;
  }
  return out;
}
function conv(name, kind) {
  const c = new Conversation(kind);
  c.feed(jsonRecords(readFileSync(new URL(name, FIX), "utf8")));
  return c;
}
const count = (c, kind) => c.items.filter((x) => x.kind === kind).length;
const steps = (c) => c.items.filter((x) => x.kind === "tools").reduce((n, x) => n + x.steps.length, 0);

test("claude-basic and codex-basic are hand-written, not in the line shape LOG's awk matches, so the plan-2 fixtures are fed as lines at their byte offsets", () => {
  for (const name of ["claude-basic.jsonl", "codex-basic.jsonl"]) {
    const page = newest(new URL(name, FIX).pathname);
    assert.equal(page.records.length, 0, name);
    assert.ok(jsonRecords(readFileSync(new URL(name, FIX), "utf8")).length > 0, name);
  }
});

test("claude-basic: 3 messages of the person (an sdk prompt counts, as the stock chat shows it; sidechain and meta lines left out), 2 replies, 1 tools row", () => {
  const c = conv("claude-basic.jsonl", "claude");
  assert.equal(count(c, "user"), 3);
  assert.equal(count(c, "agent"), 2);
  assert.equal(count(c, "tools"), 1);
  assert.equal(steps(c), 1);
  assert.deepEqual(c.items.filter((x) => x.kind === "user").map((x) => x.text), ["Разбери колонку SHELF_CODE", "sdk prompt", "Спасибо, закрой тему"]);
});

test("claude-tool-pending: two tools rows split by a reply, each call a keyed line; what it does now is the last call not answered yet", () => {
  const c = conv("claude-tool-pending.jsonl", "claude");
  assert.equal(count(c, "user"), 1);
  assert.equal(count(c, "agent"), 1);
  assert.equal(count(c, "tools"), 2);
  assert.equal(steps(c), 2);
  const [a, b] = c.items.filter((x) => x.kind === "tools").map((x) => x.steps[0]);
  assert.deepEqual(a.lines, [{ key: "tool.ran", params: { cmd: "git status" } }]);
  assert.deepEqual(b.lines, [{ key: "tool.ran", params: { cmd: "git push origin 461-csv-export" } }]);
  assert.deepEqual(c.doing, { key: "doing.run", params: { cmd: "git push origin 461-csv-export" } });
});

test("claude-ask-split: the agent's question is an ask row, its Read a tools row", () => {
  const c = conv("claude-ask-split.jsonl", "claude");
  assert.equal(count(c, "user"), 1);
  assert.equal(count(c, "agent"), 1);
  assert.equal(count(c, "ask"), 1);
  assert.equal(count(c, "tools"), 1);
});

test("codex-basic and codex-imported: injected context is not the person's", () => {
  const b = conv("codex-basic.jsonl", "codex");
  assert.equal(count(b, "user"), 2);
  assert.equal(count(b, "agent"), 2);
  assert.equal(count(b, "tools"), 0);
  const i = conv("codex-imported.jsonl", "codex");
  assert.equal(count(i, "user"), 1);
  assert.equal(i.items.find((x) => x.kind === "user").text, "Проверь сборку");
  assert.equal(count(i, "agent"), 3);
});

test("LOG keeps Pi's message records and drops its session header and model changes", () => {
  const file = new URL("pi/pi-basic.jsonl", FIX).pathname;
  const { records: recs } = newest(file);
  assert.deepEqual(recs.map((r) => r.kind), ["line", "line", "line", "line", "line"]);
  const c = new Conversation("pi");
  c.feed(recs);
  assert.deepEqual(c.items.map((x) => (x.note ? "note" : x.kind)), ["user", "note", "tools", "agent"]);
  assert.equal(c.items[0].text, "Where is the ISBN table?");
  assert.equal(c.items[3].text, "The ISBN table is BOOK_EDITIONS.");
});

test("every plan-2 fixture reads without throwing", () => {
  for (const f of readdirSync(FIX).filter((name) => name.endsWith(".jsonl"))) {
    const c = conv(f, f.startsWith("codex") ? "codex" : "claude");
    assert.ok(c.items.length > 0, f);
  }
});

test("LOG on a real-shaped log: the awk keeps messages and calls, results come back as ids", () => {
  const file = new URL("claude-real.jsonl", OWN).pathname;
  const { state, from, to, records: recs } = newest(file);
  assert.deepEqual([state, from, to], ["read", 0, statSync(file).size]);
  assert.deepEqual(recs.map((r) => r.kind), ["line", "line", "result", "line"]);
  const c = new Conversation("claude");
  c.feed(recs);
  assert.equal(count(c, "user"), 1);
  assert.equal(count(c, "agent"), 1);
  assert.equal(count(c, "tools"), 1);
  const step = c.items.find((x) => x.kind === "tools").steps[0];
  assert.equal(typeof step.out, "number", "the Read got its result");
  assert.deepEqual(step.lines, [{ key: "tool.read", params: { path: "src/status.ts" } }]);
  assert.equal(c.meta.model, "claude-opus-5-5");
});

test("subagents: LOG sends the launch's model and an error with the result ids; the conversation tracks the task", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-sub-"));
  const file = join(dir, "s.jsonl");
  const line = (o) => JSON.stringify(o);
  const t = (s) => new Date(1_800_000_000_000 + s * 1000).toISOString();
  writeFileSync(file, `${[
    line({ isSidechain: false, type: "user", message: { role: "user", content: "go" }, timestamp: t(0) }),
    line({ isSidechain: false, type: "assistant", uuid: "a1", timestamp: t(1), message: { id: "m1", model: "claude-opus-5-5", stop_reason: "tool_use", content: [{ type: "tool_use", id: "tuA", name: "Agent", input: { description: "Find it", subagent_type: "Explore" } }] } }),
    line({ isSidechain: false, type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tuA", content: [{ type: "text", text: "Async agent launched successfully." }] }] }, timestamp: t(2), toolUseResult: { isAsync: true, status: "async_launched", agentId: "ag1", resolvedModel: "claude-sonnet-5-5" } }),
    line({ isSidechain: false, type: "assistant", uuid: "a2", timestamp: t(3), message: { id: "m2", model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "Launched." }] } }),
    line({ isSidechain: false, type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tuB", is_error: true, content: "boom" }] }, timestamp: t(4) }),
  ].join("\n")}\n`);
  try {
    const { records: recs } = newest(file);
    assert.deepEqual(recs.filter((r) => r.kind === "result").map((r) => JSON.parse(r.data)), [{ calls: ["tuA"], launched: { model: "claude-sonnet-5-5", agent: "ag1" } }, { calls: ["tuB"], failed: true }]);
    const c = new Conversation("claude");
    c.feed(recs);
    const card = c.items.find((x) => x.kind === "tools");
    assert.equal(card.card, true);
    assert.deepEqual(card.steps[0].lines, [{ key: "tool.subagent", params: { desc: "Find it" } }]);
    assert.equal(card.steps[0].model, "claude-sonnet-5-5");
    assert.equal(typeof card.steps[0].out, "number", "the launch's result closed the call");
    assert.equal(c.doing, null);
    const s = c.tasks.state();
    assert.equal(s.turn, "ended");
    assert.deepEqual(s.tasks.map((x) => [x.id, x.title, x.type, x.model, x.background, x.status]), [["tuA", "Find it", "Explore", "claude-sonnet-5-5", true, "running"]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subagents: a subagent call is a row of its own and is waited for until it is answered; codex has no tracker", () => {
  const c = new Conversation("claude");
  const J = (o, off) => ({ off, kind: "line", data: JSON.stringify(o) });
  const use = (id, name, input) => ({ type: "assistant", uuid: id, isSidechain: false, message: { id, stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] } });
  c.feed([J({ type: "user", isSidechain: false, message: { content: "go" } }, 0), J(use("x1", "Read", { file_path: "/a/b.js" }), 10), J(use("x2", "Agent", { description: "Check", model: "opus" }), 20),
    J(use("x3", "Agent", { description: "Check 2" }), 30), J(use("x4", "Grep", { pattern: "q" }), 40)]);
  assert.deepEqual(c.items.filter((x) => x.kind === "tools").map((x) => [x.steps.length, Boolean(x.card)]), [[1, false], [1, true], [1, true], [1, false]]);
  assert.deepEqual(c.items.filter((x) => x.card)[0].steps[0].model, "opus");
  c.feed([result(50, "x4")]);
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.subagent" }, true]);
  assert.equal(new Conversation("codex").tasks, null);
});

test("mdParts: a fence becomes a code part; a table stays in the markdown byte for byte", () => {
  const table = "| Книга | Статус |\n|---|---|\n| A | ISSUED |";
  const text = `Итог:\n\n${table}\n\n\`\`\`ts\nexport const S = 1\n\`\`\`\n\nВсё.`;
  assert.deepEqual(mdParts(text), [
    { type: "md", text: `Итог:\n\n${table}` },
    { type: "code", lang: "ts", code: "export const S = 1" },
    { type: "md", text: "Всё." },
  ]);
  assert.deepEqual(mdParts(table), [{ type: "md", text: table }]);
  assert.deepEqual(mdParts("```\nno lang\n```"), [{ type: "code", lang: "", code: "no lang" }]);
  assert.deepEqual(mdParts("an ```inline``` fence is text"), [{ type: "md", text: "an ```inline``` fence is text" }]);
  assert.deepEqual(mdParts(""), []);
});

test("summary: in the published words of the language", () => {
  const text = Object.fromEntries(Object.entries(en).filter(([k]) => k.startsWith("chat.")).map(([k, v]) => [k.slice(5), v]));
  assert.equal(summary([{ kind: "read" }, { kind: "read" }, { kind: "run" }], text), "Read 2 files, ran a command");
  assert.equal(summary([], text), "Worked");
  const ru = { ...text, "sum.read.one": "прочитал файл", "sum.worked": "Работал" };
  assert.equal(summary([{ kind: "read" }], ru), "Прочитал файл");
});

test("feedAsync: gives way every 15 ms, as Herdr stops a mod's JS after about a second of work without a break, and ends with the same conversation as feed; a clock that never moves never gives way", async () => {
  const recs = jsonRecords(readFileSync(new URL("claude-basic.jsonl", FIX), "utf8"));
  const many = Array.from({ length: 40 }, (_, k) => recs.map((r) => ({ ...r, off: r.off + k * 10000 }))).flat();
  let now = 0, pauses = 0;
  const oneMsPerRecord = () => (now += 1);
  const c = new Conversation("claude");
  await feedAsync(c, many, async () => { pauses++; }, oneMsPerRecord);
  const plain = new Conversation("claude");
  plain.feed(many);
  assert.equal(c.items.length, plain.items.length);
  assert.ok(pauses >= Math.floor(many.length / 16), `paused ${pauses} times for ${many.length} records`);
  let pausesOnStillClock = 0;
  const stillClock = () => 0;
  await feedAsync(new Conversation("claude"), many, async () => { pausesOnStillClock++; }, stillClock);
  assert.equal(pausesOnStillClock, 0);
});

const line = (i, text) => JSON.stringify({ parentUuid: null, isSidechain: false, userType: "external", cwd: "/p", sessionId: "s",
  type: "user", message: { role: "user", content: text }, uuid: `u${i}`, timestamp: "2026-11-10T09:00:00.000Z" });

test("a 50 MB log is read as a tail: the newest page, a capped walk back, never the whole file; a tail since its end brings only the new line", { timeout: 60000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-chat-"));
  try {
    const file = join(dir, "big.jsonl");
    const fd = openSync(file, "w");
    const bookkeepingTheChatHides = `${JSON.stringify({ type: "progress", data: "x".repeat(1000) })}\n`;
    const filler = bookkeepingTheChatHides.repeat(1000);
    while (statSync(file).size < 50 * 1024 * 1024) writeSync(fd, filler);
    const messagesAtTheEnd = 5;
    for (let i = 0; i < messagesAtTheEnd; i++) writeSync(fd, `${line(i, `message ${i}`)}\n`);
    closeSync(fd);
    const size = statSync(file).size;
    const t0 = Date.now();
    const { state, from, to, records: recs } = newest(file);
    assert.deepEqual([state, to], ["read", size]);
    assert.ok(from > 0, "did not walk back to the start");
    assert.ok(to - from <= CAP, `read ${to - from} bytes, cap ${CAP}`);
    assert.equal(recs.filter((r) => r.kind === "line").length, messagesAtTheEnd);
    assert.ok(Date.now() - t0 < 20000);
    appendFileSync(file, `${line(9, "new one")}\n`);
    const sinceEnd = readLog("since", file, to, PAGE_BYTES);
    assert.deepEqual([sinceEnd.state, sinceEnd.from], ["read", to]);
    assert.deepEqual(sinceEnd.records.map((r) => JSON.parse(r.data).message.content), ["new one"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("LogTail: the first pull is a page from the end, then tails from where it stopped; a shorter file starts over; only LOG's modes, nothing reads the whole file", async () => {
  const calls = [];
  const replies = [
    reply(block(49000000, 52428800, [row(49000100, line(1, "a"))])),
    reply(block(52428800, 52429000, [row(52428800, line(2, "b"))])),
    reply("again"),
  ];
  const tail = new LogTail(async (args) => { calls.push(args); return replies.shift(); });
  tail.open("/logs/s.jsonl");
  assert.equal((await tail.pull()).news, "page");
  assert.equal(tail.start, 49000000);
  assert.equal(tail.end, 52428800);
  const got = await tail.pull();
  assert.deepEqual([got.news, got.records.length], ["more", 1]);
  assert.equal(tail.end, 52429000);
  assert.equal((await tail.pull()).news, "again");
  assert.equal(tail.start, null);
  assert.deepEqual(calls, [
    ["newest", "/logs/s.jsonl", "200", String(CAP)],
    ["since", "/logs/s.jsonl", "52428800", String(CATCH_UP_CAP)],
    ["since", "/logs/s.jsonl", "52429000", String(CATCH_UP_CAP)],
  ]);
  });

test("LogTail: a missing log forgets its path; earlier pages go before what is held", async () => {
  const replies = [reply(block(500, 900, [row(600, line(1, "b"))])), reply(block(0, 500, [row(10, line(0, "a"))])), { stdout: "gone\n" }];
  const calls = [];
  const tail = new LogTail(async (args) => { calls.push(args); return replies.shift(); });
  tail.open("/l.jsonl");
  await tail.pull();
  assert.equal(await tail.earlier(), true);
  assert.equal(tail.start, 0);
  assert.deepEqual(tail.records.map((r) => r.off), [10, 600]);
  assert.deepEqual(calls[1], ["before", "/l.jsonl", "500", "200", String(CAP)]);
  assert.equal((await tail.pull()).news, "gone");
  assert.equal(tail.path, null);
});

test("LogTail: the same log opened again keeps what is held, another starts clean; a pull with nothing new says so", async () => {
  const replies = [reply(block(0, 100, [row(10, line(0, "a"))])), reply(block(100, 100))];
  const tail = new LogTail(async () => replies.shift());
  assert.equal(tail.open("/a.jsonl"), true);
  await tail.pull();
  assert.equal(tail.open("/a.jsonl"), false);
  assert.equal(tail.records.length, 1);
  assert.equal((await tail.pull()).news, "none");
  assert.equal(tail.open("/b.jsonl"), true);
  assert.deepEqual([tail.records, tail.start, tail.end], [[], null, 0]);
});

test("LogTail: past KEEP records the oldest go, down to three quarters so the whole conversation is rebuilt now and then, not on every message", async () => {
  const many = Array.from({ length: 2100 }, (_, i) => row(i * 10, line(i, `m${i}`)));
  const replies = [reply(block(0, 5)), reply(block(5, 30000, many))];
  const tail = new LogTail(async () => replies.shift());
  tail.open("/l.jsonl");
  await tail.pull();
  assert.equal((await tail.pull()).news, "page");
  assert.equal(tail.records.length, 1500);
  assert.equal(tail.start, tail.records[0].off);
});

const claudeLine = (name, input) => {
  const c = new Conversation("claude");
  c.feed([{ off: 0, kind: "line", data: JSON.stringify({ type: "assistant", message: { id: "m", content: [{ type: "tool_use", id: "x", name, input }] } }) }]);
  return c.items[0].steps[0].lines;
};
const codexLine = (name, args) => {
  const c = new Conversation("codex");
  c.feed([{ off: 0, kind: "line", data: JSON.stringify({ type: "response_item", payload: { type: "function_call", name, call_id: "x", arguments: JSON.stringify(args) } }) }]);
  return c.items[0].steps[0].lines;
};

test("tool lines: a key and its params, read in the published words at render, never English words", () => {
  assert.deepEqual(claudeLine("Edit", { file_path: "/a/b/c/d.js" }), [{ key: "tool.edit", params: { path: "c/d.js" } }]);
  assert.deepEqual(claudeLine("Write", { file_path: "/x.md" }), [{ key: "tool.write", params: { path: "/x.md" } }]);
  assert.deepEqual(claudeLine("Bash", { command: "npm test", description: "Run tests" }), [{ key: "tool.bash", params: { desc: "Run tests", cmd: "npm test" } }]);
  assert.deepEqual(claudeLine("Grep", { pattern: "foo" }), [{ key: "tool.grep", params: { pattern: "foo" } }]);
  assert.deepEqual(claudeLine("mcp__idea__read_file", {}), [{ key: "tool.mcp", params: { server: "idea", tool: "read_file" } }]);
  assert.deepEqual(claudeLine("Frobnicate", {}), [{ key: "tool.used", params: { name: "Frobnicate" } }]);
  assert.deepEqual(codexLine("exec", { input: 'tools.exec_command({cmd: "ls"}); tools.exec_command({cmd: "pwd"})' }),
    [{ key: "tool.ran", params: { cmd: "ls" } }, { key: "tool.ran", params: { cmd: "pwd" } }]);
  assert.deepEqual(codexLine("exec", { input: "tools.exec_command({cmd:`pwd; echo \\`x\\``}); tools.exec_command({cmd: 'echo \"a\"'})" }),
    [{ key: "tool.ran", params: { cmd: "pwd; echo `x`" } }, { key: "tool.ran", params: { cmd: 'echo "a"' } }]);
  for (const glued of ['{cmd:"D="+dir+"; ls"}', "{cmd: `D=` + dir}"]) assert.deepEqual(codexLine("exec", { input: `tools.exec_command(${glued})` }), [{ key: "tool.script" }], "a command put together from pieces is not named by its first one");
  assert.deepEqual(codexLine("exec", { input: 'tools.exec_command({ cmd: "ls" , workdir: d })' }), [{ key: "tool.ran", params: { cmd: "ls" } }]);
  assert.deepEqual(codexLine("apply_patch", { input: "*** Add File: /r/a/b.txt\n" }), [{ key: "tool.editedFiles", params: { files: "a/b.txt" } }]);
});

test("every tool key the log can give is in the published words", () => {
  const src = ["../tool-output.js", "../work-summary.js", "../conversation.js", "../agents/steps.js", "../agents/codex/steps.js"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  const keys = new Set([...src.matchAll(/(?:key: |L\()"(tool\.[\w.]+)"/g)].map((m) => m[1]));
  assert.ok(keys.size >= 15);
  for (const k of keys) assert.ok(Object.hasOwn(en, `chat.${k}`), `en lacks chat.${k}`);
});

test("resultText: the output as a key; more lines and no output are words too", () => {
  const resultLine = (content) => JSON.stringify({ message: { content: [{ type: "tool_result", tool_use_id: "x", content }] } });
  assert.deepEqual(resultText(resultLine("a\nb"), "x"), { key: "tool.out", params: { text: "a\nb" } });
  const long = Array.from({ length: 10 }, (_, i) => `l${i}`).join("\n");
  assert.deepEqual(resultText(resultLine(long), "x"), { key: "tool.outMore", params: { text: "l0\nl1\nl2\nl3\nl4\nl5\nl6\nl7", n: 2 } });
  assert.deepEqual(resultText(resultLine("\n  84 a\n 126 b\n"), "x"), { key: "tool.out", params: { text: "  84 a\n 126 b" } }, "columns stay in line");
  assert.deepEqual(resultText(resultLine(""), "x"), { key: "tool.none" });
  assert.equal(resultText("not json and no content", "x"), null);
});

test("resultText: the block of the asked call (else the first), a payload's output, colours gone, a long line cut at 160", () => {
  const blocks = JSON.stringify({ message: { content: [{ type: "tool_result", tool_use_id: "a", content: "first" }, { type: "tool_result", tool_use_id: "b", content: [{ text: "second" }] }] } });
  assert.deepEqual(resultText(blocks, "b"), { key: "tool.out", params: { text: "second" } });
  assert.deepEqual(resultText(blocks, "zz"), { key: "tool.out", params: { text: "first" } });
  assert.deepEqual(resultText(JSON.stringify({ payload: { output: "\x1b[31mred\x1b[0m" } }), "x"), { key: "tool.out", params: { text: "red" } });
  assert.deepEqual(resultText(JSON.stringify({ payload: { output: { output: "o".repeat(200) } } }), "x"), { key: "tool.out", params: { text: `${"o".repeat(159)}…` } });
});

test("resultText: an output kept as a list of parts is its words, never the parts' JSON or a picture's bytes", () => {
  const words = { type: "input_text", text: "Script completed\nok" }, picture = { type: "input_image", image_url: "data:image/png;base64,AAAA" };
  const shown = (output) => resultText(JSON.stringify({ payload: { output } }), "x");
  assert.deepEqual(shown([words, picture]), { key: "tool.out", params: { text: "Script completed\nok" } });
  assert.deepEqual(shown([{ ...words, text: "a" }, { ...words, text: "b" }]), { key: "tool.out", params: { text: "a\nb" } });
  assert.deepEqual(shown({ content: [words] }), { key: "tool.out", params: { text: "Script completed\nok" } });
  assert.deepEqual(shown([picture]), { key: "tool.none" });
});

test("resultText: a line LOG cut at 64 KB still gives its words up to the cut, an escape cut in half dropped", () => {
  assert.deepEqual(resultText('{"type":"user","message":{"content":[{"type":"tool_result","content":"line one\\nline tw', "x"), { key: "tool.out", params: { text: "line one\nline tw" } });
  assert.deepEqual(resultText('{"payload":{"output":"a\\u00', "x"), { key: "tool.out", params: { text: "a" } });
});

test("a page with no messages and start > 0: no further page without the person", async () => {
  const replies = [reply(block(400, 900, ['<800 {"calls":["t1"]}']))];
  const tail = new LogTail(async () => replies.shift());
  tail.open("/l.jsonl");
  await tail.pull();
  assert.equal(tail.start, 400);
  assert.equal(tail.pageMessages, 0);
  assert.equal(mayAutoLoad(tail, false), false);
});

test("a page that brought messages allows one automatic page per agent, then only the person loads more; at the very start nothing is before", async () => {
  const replies = [reply(block(500, 900, [row(600, line(1, "b"))])), reply(block(100, 500, [row(200, line(0, "a"))]))];
  const tail = new LogTail(async () => replies.shift());
  tail.open("/l.jsonl");
  await tail.pull();
  assert.equal(tail.pageMessages, 1);
  assert.equal(mayAutoLoad(tail, false), true);
  await tail.earlier();
  assert.equal(tail.pageMessages, 1);
  const autoPageSpent = true;
  assert.equal(mayAutoLoad(tail, autoPageSpent), false);
  tail.start = 0;
  assert.equal(mayAutoLoad(tail, false), false);
});

const repliesOf = (c) => c.items.filter((x) => x.kind === "agent" && !x.note);
const withoutThoughts = (recs) => recs.map((r) => ({ ...r, data: r.data.replace(/"thinking": "[^"]*"/, '"thinking": ""') }));
const ownRecords = (name) => jsonRecords(readFileSync(new URL(name, OWN), "utf8"));

test("progress: what it does now, record by record (the working line says that it thinks, never what)", () => {
  const recs = ownRecords("claude-turns.jsonl");
  const c = new Conversation("claude");
  const seen = recs.map((r) => { c.feedOne(r); return c.doing; });
  assert.equal(seen[0], null, "the person's message: nothing done yet");
  assert.deepEqual(seen[1], { key: "doing.thinking" });
  assert.deepEqual(seen[2], { key: "doing.read", params: { name: "main.js" } });
  assert.deepEqual(seen[3], { key: "doing.run", params: { cmd: "npm test" } });
  assert.deepEqual(seen[4], { key: "doing.run", params: { cmd: "npm test" } }, "with the Read answered the Bash call still runs");
  assert.equal(seen[5], null, "both calls answered: back to the model, no call to name");
  assert.deepEqual(seen[6], { key: "doing.thinking" });
  assert.equal(seen[7], null, "its words came: nothing in progress");
  assert.deepEqual(seen[9], { key: "doing.desc", params: { desc: "List the files" } });
  assert.deepEqual(seen[14], { key: "doing.thinking" });
  assert.ok(!JSON.stringify(seen).includes("secret plan"));
  assert.ok(!JSON.stringify(seen).includes("hidden"));
});

test("progress: a call that only waits (hc wait, sleep, a helper) says so and is calm", () => {
  const c = new Conversation("claude");
  const a = (id, name, input) => ({ off: id.length, kind: "line", data: JSON.stringify({ isSidechain: false, type: "assistant", uuid: id, timestamp: "2026-11-10T10:00:00Z",
    message: { id, model: "claude-opus-5-5", content: [{ type: "tool_use", id, name, input }] } }) });
  c.feedOne(a("x1", "Bash", { command: "hc wait t3" }));
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.waitFor", params: { who: "t3" } }, true]);
  c.feedOne(a("x2", "Agent", { description: "Find the bug" }));
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.subagent" }, true]);
  c.feedOne(result(900, "x2"));
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.waitFor", params: { who: "t3" } }, true]);
  c.feedOne(a("x3", "Grep", { pattern: "TODO" }));
  assert.deepEqual([c.doing, c.waiting], [{ key: "doing.grep", params: { pattern: "TODO" } }, false]);
});

test("turns: duration from the person's message to the turn's last assistant record; output tokens once per message id, a message written over 3 records counted once; a message typed mid-turn is part of the turn", () => {
  const c = new Conversation("claude");
  c.feed(ownRecords("claude-turns.jsonl"));
  const ends = turnEnds(c, "idle");
  const agents = repliesOf(c);
  const m1OverThreeRecords = 975, m2 = 450;
  assert.deepEqual(ends.get(agents[0].id), { ms: (2 * 60 + 14) * 1000, tokens: m1OverThreeRecords + m2 });
  assert.deepEqual(ends.get(agents[1].id), { ms: 60000, tokens: 200 + 38000 });
});

test("turns: a turn of only thinking that the agent stopped (idle) gets its footer under its last item, the thought or, with a hidden one, the person's message; working or blocked mid-turn, the unfinished turn has none", () => {
  const recs = ownRecords("claude-turns.jsonl");
  for (const [held, last] of [[recs, "agent"], [withoutThoughts(recs), "user"]]) {
    const c = new Conversation("claude");
    c.feed(held);
    const ends = turnEnds(c, "idle");
    assert.equal(ends.size, 3);
    assert.equal(ends.has(c.items.at(-1).id), true);
    assert.equal(c.items.at(-1).kind, last);
    assert.equal(turnEnds(c, "working").size, 2);
    assert.equal(turnEnds(c, "blocked").size, 2);
  }
});

test("turns: working before the new message lands keeps the finished turn's footer; a turn cut after its tool call, blocked, has none", () => {
  const recs = ownRecords("claude-turns.jsonl");
  const c = new Conversation("claude");
  const upToTurn2EndTurn = recs.slice(0, 13);
  c.feed(upToTurn2EndTurn);
  const agents = repliesOf(c);
  assert.deepEqual(turnEnds(c, "working").get(agents[1].id), { ms: 60000, tokens: 38200 });
  const d = new Conversation("claude");
  const turn2AfterItsToolCall = recs.slice(0, 10);
  d.feed(turn2AfterItsToolCall);
  assert.equal(turnEnds(d, "blocked").size, 1);
});

test("turns: a page that starts mid-turn has no footer for that turn (its start isn't known)", () => {
  const recs = ownRecords("claude-turns.jsonl");
  const c = new Conversation("claude");
  c.feed(recs.slice(2));
  const ends = turnEnds(c, "idle");
  const first = c.items.find((x) => x.kind === "agent");
  assert.equal(ends.has(first.id), false);
  assert.equal(ends.size, 2);
});

test("turns: Codex sums each request's last_token_usage.output_tokens; before task_complete a working turn has none", () => {
  const ev = (type, payload, ts) => ({ off: 0, kind: "line", data: JSON.stringify({ type, timestamp: ts, payload }) });
  const c = new Conversation("codex");
  c.feed([
    ev("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] }, "2026-11-10T10:00:00Z"),
    ev("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 9000, output_tokens: 120, total_tokens: 9120 } } }, "2026-11-10T10:00:04Z"),
    ev("response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text: "hello" }] }, "2026-11-10T10:00:09Z"),
    ev("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 9100, output_tokens: 30, total_tokens: 9130 } } }, "2026-11-10T10:00:10Z"),
  ].map((r, i) => ({ ...r, off: i * 100 })));
  const answer = c.items.find((x) => x.kind === "agent");
  assert.equal(turnEnds(c, "working").size, 0);
  c.feedOne({ off: 900, ...ev("event_msg", { type: "task_complete" }, "2026-11-10T10:00:11Z") });
  assert.deepEqual(turnEnds(c, "working").get(answer.id), { ms: 9000, tokens: 150 });
});

test("turnEnds: a turn without a start time has no footer", () => {
  const lone = { turns: [{ start: undefined, end: 5, last: "a1", done: true, tokens: new Map() }] };
  assert.equal(turnEnds(lone, "idle").size, 0);
});

test("turnEnds: a turn without an end time has no footer", () => {
  const lone = { turns: [{ start: 5, end: undefined, last: "a1", done: true, tokens: new Map() }] };
  assert.equal(turnEnds(lone, "idle").size, 0);
});

const recsOf = (name) => jsonRecords(readFileSync(new URL(name, OWN), "utf8"));
const askOf = (c) => c.items.find((x) => x.kind === "ask");
test("an ask keeps its questions and options, not only their text", () => {
  const c = new Conversation("claude");
  c.feed(recsOf("claude-ask.jsonl"));
  const ask = askOf(c);
  assert.equal(typeof ask.call, "string");
  assert.equal(ask.questions.length >= 1, true);
  const q = ask.questions[0];
  assert.deepEqual(Object.keys(q).sort(), ["header", "multi", "options", "text"]);
  assert.equal(q.options.every((o) => typeof o.label === "string" && "about" in o && "preview" in o), true);
});
test("a Codex request_user_input keeps its questions and options", () => {
  const c = new Conversation("codex");
  const args = { questions: [{ question: "Which?", header: "Pick", options: [{ label: "A", description: "first" }, { label: "B" }] }] };
  const rec = { timestamp: "2026-11-15T10:00:00Z", type: "response_item", payload: { type: "function_call", name: "request_user_input", call_id: "call_1", arguments: JSON.stringify(args) } };
  c.feed(jsonRecords(JSON.stringify(rec)));
  const ask = askOf(c);
  assert.equal(ask.call, "call_1");
  assert.deepEqual(ask.questions, [{ text: "Which?", header: "Pick", multi: false, options: [{ label: "A", about: "first", preview: null }, { label: "B", about: "", preview: null }] }]);
});

const PIC = "/Users/me/.config/herdr-app/data/patchbay/chat-attach/pasted-20261111T104916.png";
const picRecs = () => readFileSync(new URL("claude-picture.jsonl", OWN), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const pictureMetaAfter = (parentUuid, ...paths) => ({ type: "user", isMeta: true, parentUuid, uuid: `m-${paths.length}-${parentUuid}`,
  message: { role: "user", content: paths.map((p) => ({ type: "text", text: `[Image: source: ${p}]` })) }, timestamp: "2026-11-11T10:49:21.000Z" });
const fed = (recs) => { const c = new Conversation("claude"); c.feed(recs.map((r, i) => ({ off: i * 1000, kind: "line", data: JSON.stringify(r) }))); return c; };
const users = (c) => c.items.filter((x) => x.kind === "user");

test("a picture sent from the chat: the meta record after the message names it; its words never show", () => {
  const c = fed(picRecs());
  const us = users(c);
  assert.equal(us.length, 1);
  assert.equal(us[0].text, "look at this");
  assert.equal(us[0].images, 1);
  assert.deepEqual(us[0].files, [PIC]);
  assert.ok(!c.items.some((x) => String(x.text ?? "").includes("[Image: source")));
  const plain = new Conversation("claude");
  plain.feed([{ off: 0, kind: "line", data: line(0, "hello") }]);
  assert.equal(users(plain)[0].files, undefined, "a plain message has no files");
});

test("picture markers: a second record appends, several in one record all count; one whose parent is not the newest message, the first on a page, or one after something else came does nothing", () => {
  const [msg, meta] = picRecs();
  const more = fed([msg, meta, pictureMetaAfter(msg.uuid, "/x/b.png", "/x/c.png")]);
  assert.deepEqual(users(more)[0].files, [PIC, "/x/b.png", "/x/c.png"]);
  assert.equal(users(more)[0].images, 1);
  const parentNotNewest = fed([msg, pictureMetaAfter("someone-else", "/x/b.png")]);
  assert.equal(users(parentNotNewest)[0].files, undefined);
  const withOtherWords = pictureMetaAfter(msg.uuid, "/x/b.png");
  withOtherWords.message.content.push({ type: "text", text: "Caveat: something else" });
  assert.equal(users(fed([msg, withOtherWords]))[0].files, undefined, "a meta record with words besides a marker is not a picture's");
  const firstOnPage = fed([meta]);
  assert.equal(firstOnPage.items.length, 0);
  const somethingBetween = fed([msg, { ...JSON.parse(line(9, "next")), uuid: "u9" }, pictureMetaAfter(msg.uuid, "/x/b.png")]);
  assert.equal(users(somethingBetween)[0].files, undefined);
});

test("a marker in the message's own record still names it, and leaves the words", () => {
  const [msg] = picRecs();
  const same = { ...msg, message: { role: "user", content: [...msg.message.content, { type: "text", text: `[Image: source: ${PIC}]` }] } };
  const u = users(fed([same]))[0];
  assert.equal(u.text, "look at this");
  assert.deepEqual(u.files, [PIC]);
});
