import "./stubs/hooks.mjs";
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { LogTail } = await import("../tail.js");
const { LOG } = await import("../log-script.js");
const { Conversation } = await import("../conversation.js");
const { onWheel } = await import("../ui/list.js");
const { SEEN } = await import("../chat/shared.js");
const { pageStart, pageEnd, PAGE_BYTES, TURN_BYTES_MAX } = await import("../chat/far.js");

const TURNS = 60, OUTPUT = "z".repeat(100_000), KINDS = ["claude", "codex", "opencode", "pi", "antigravity"];
const at = (n) => new Date(Date.UTC(2026, 10, 1) + n * 1000).toISOString();
const claude = (o) => ({ parentUuid: null, isSidechain: false, ...o });
const message = (n, m) => ({ type: "message", timestamp: at(n), message: m });
const item = (n, payload) => ({ timestamp: at(n), type: "response_item", payload });
const messageLog = {
  ask: (n, text) => message(n, { role: "user", content: [{ type: "text", text }] }),
  call: (n, id) => message(n, { role: "assistant", content: [{ type: "toolCall", id, name: "read", arguments: { path: "/a" } }] }),
  output: (n, id) => message(n, { role: "toolResult", toolCallId: id, content: [{ type: "text", text: OUTPUT }] }),
  say: (n, text) => message(n, { role: "assistant", content: [{ type: "text", text }] }),
};
const MAKE = {
  claude: {
    ask: (n, text) => claude({ type: "user", message: { role: "user", content: text }, uuid: `u${n}`, timestamp: at(n) }),
    call: (n, id) => claude({ message: { id: `m${n}`, type: "message", role: "assistant", content: [{ type: "tool_use", id, name: "Read", input: { file_path: "/a" } }], usage: {} }, type: "assistant", uuid: `c${n}`, timestamp: at(n) }),
    output: (n, id) => claude({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: OUTPUT }] }, uuid: `r${n}`, timestamp: at(n) }),
    say: (n, text) => claude({ message: { id: `s${n}`, type: "message", role: "assistant", content: [{ type: "text", text }], usage: {} }, type: "assistant", uuid: `a${n}`, timestamp: at(n) }),
  },
  codex: {
    ask: (n, text) => item(n, { type: "message", role: "user", content: [{ type: "input_text", text }] }),
    call: (n, id) => item(n, { type: "function_call", name: "exec_command", call_id: id, arguments: "{\"cmd\":\"ls\"}" }),
    output: (n, id) => item(n, { type: "function_call_output", call_id: id, output: OUTPUT }),
    say: (n, text) => item(n, { type: "message", role: "assistant", content: [{ type: "output_text", text }] }),
  },
  pi: messageLog,
  opencode: messageLog,
  antigravity: {
    ask: (n, text) => ({ step_index: n, source: "USER_EXPLICIT", type: "USER_INPUT", status: "DONE", created_at: at(n), content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` }),
    call: (n) => ({ step_index: n, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: at(n), tool_calls: [{ name: "view_file", args: { AbsolutePath: "/a" } }] }),
    output: (n) => ({ step_index: n, source: "MODEL", type: "GENERIC", status: "DONE", created_at: at(n), content: OUTPUT }),
    say: (n, text) => ({ step_index: n, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: at(n), content: text }),
  },
};

function turn(kind, i, outputs = 1) {
  const make = MAKE[kind], n = i * 100, lines = [make.ask(n, `Вопрос ${i} word`)];
  for (let k = 0; k < outputs; k++) lines.push(make.call(n + 1 + 2 * k, `call${i}.${k}`), make.output(n + 2 + 2 * k, `call${i}.${k}`));
  lines.push(make.say(n + 99, `Answer ${i} needle${i}.`));
  return lines.map((l) => `${JSON.stringify(l)}\n`).join("");
}

let home, ran;
const logs = {};

before(() => {
  home = mkdtempSync(join(tmpdir(), "chat-far-"));
  for (const kind of KINDS) {
    logs[kind] = join(home, `${kind}.jsonl`);
    writeFileSync(logs[kind], Array.from({ length: TURNS }, (_, i) => turn(kind, i)).join(""));
  }
  logs.longTurn = join(home, "longTurn.jsonl");
  writeFileSync(logs.longTurn, [turn("claude", 0), turn("claude", 1, 55), ...Array.from({ length: 40 }, (_, i) => turn("claude", i + 2))].join(""));
});
after(() => rmSync(home, { recursive: true, force: true }));

const script = (args) => spawnSync("sh", args, { encoding: "utf8", maxBuffer: 64 << 20 });

beforeEach(() => {
  ran = [];
  Object.assign(state, { sets: [], agents: [{ address: "t1", status: "idle" }], shared: {}, focused: null,
    exec: async (_cmd, args) => { ran.push(args[2] === "log" ? args[3] : args[2]); return args[2] === "log" ? script(args) : { stdout: "" }; } });
});

const whole = (kind, path) => {
  const tail = new LogTail(async (args) => script(["-c", LOG, "log", ...args]));
  tail.openAt(path, 0);
  return tail.laterTo(statSync(path).size).then(() => { const conv = new Conversation(kind); conv.feed(tail.records); return conv.items; });
};

async function chatOn(kind, path = logs[kind]) {
  const c = Object.create(Chat.prototype);
  c.initState();
  c.initList();
  Object.assign(c, { side: false, shown: true, addr: "t1", kind, width: 900, listH: 800, files: [], cmds: [], queues: new Map(), subAct: new Map(), tk: uiOf(null), box: { value: () => "", focus() {} } });
  c.drawnAt = [];
  c.scroll = { scroll_to_item: (i) => c.drawnAt.push(i), scroll_to_bottom: () => c.drawnAt.push("end"), offset: () => ({ y: c.scrollTop ?? 0 }) };
  const tasks = [];
  c.cx = { notify() {}, sleep: async () => {}, spawn: (f) => { const p = f(c.cx); tasks.push(p); return p; } };
  c.settle = async () => { while (tasks.length) await tasks.shift(); };
  c.tail.open(path);
  await c.pull(c.cx);
  c.tail.short = false;
  c.textsSoon(c.cx);
  await c.settle();
  ran = [];
  return c;
}

const ids = (items) => items.map((x) => x.id);
const kindsAtTheEnd = (c) => c.rows().filter((r) => r.kind !== "gap").slice(-2).map((r) => r.id);
const draw = (c) => { const rows = c.rows(), sizes = rows.map(() => 40); return c.placed(rows, sizes); };

async function loadLaterOnce(c) {
  c.loadLater(c.cx);
  await c.settle();
}

async function downToTheEnd(c) {
  for (let n = 0; c.far && n < 50; n++) await loadLaterOnce(c);
}

for (const kind of KINDS) {
  test(`${kind}: the first message is reached by one read of a page around it, the end stays loaded, all dots stay`, async () => {
    const c = await chatOn(kind), marks = c.marks().list, had = c.tail.records.length;
    assert.equal(marks.length, TURNS);
    await c.goTo(marks[0].id, c.cx);
    assert.deepEqual(ran, ["through"]);
    assert.equal(c.anchor.id, marks[0].id);
    assert.ok(c.far.tail.end <= PAGE_BYTES);
    assert.equal(c.tail.records.length, had);
    assert.deepEqual(ids(c.marks().list), ids(marks));
    assert.deepEqual([c.rows()[0].kind, kindsAtTheEnd(c)], ["top", ["loading:later", "end"]]);
  });

  test(`${kind}: read on from the start to the end, the conversation is the one the whole log gives, nothing twice, nothing lost`, async () => {
    const c = await chatOn(kind);
    await c.goTo(c.marks().list[0].id, c.cx);
    await downToTheEnd(c);
    assert.equal(c.far, null);
    assert.equal(c.tail.start, 0);
    assert.deepEqual(c.conv.items, await whole(kind, logs[kind]));
  });
}

test("a dot in the middle opens a page there, and the messages above it load on the way up to the very start", async () => {
  const c = await chatOn("claude"), middle = c.marks().list[TURNS / 2 - 5].id;
  await c.goTo(middle, c.cx);
  assert.equal(c.anchor.id, middle);
  assert.ok(c.far.tail.start > 0 && c.far.tail.end < c.tail.start);
  c.range = { start: 0, end: 5 };
  onWheel(c, c.rows())({ delta: { y: 10 } }, c.cx);
  await c.settle();
  assert.equal(c.far.tail.start, 0);
  assert.equal(c.far.conv.items[0].text, "Вопрос 0 word");
});

test("a word found far from the end is shown with its own row lit, and the count of hits does not change", async () => {
  const c = await chatOn("claude");
  c.find = { open: true, query: "needle7." };
  assert.equal(c.findHits().length, 1);
  c.goHit(0, c.cx);
  await c.settle();
  assert.equal(c.far.conv.items.some((x) => x.id === c.find.now.item), true);
  assert.equal(c.rows().find((r) => r.id === c.anchor.id).text, "Answer 7 needle7.");
  assert.equal(c.findHits().length, 1);
  assert.deepEqual(ran, ["through"]);
});

test("from the start back to the end: the newest is shown at once with no read", async () => {
  const c = await chatOn("claude");
  await c.goTo(c.marks().list[0].id, c.cx);
  ran = [];
  c.range = { start: 0, end: 5 };
  c.goEnd(c.cx);
  assert.equal(c.range, null, "the rows seen at the start say nothing of the end: no earlier page is loaded for them");
  draw(c);
  assert.deepEqual([c.far, c.pinned, c.drawnAt.at(-1), ran], [null, true, "end", []]);
  assert.equal(c.rows().findLast((r) => r.kind === "agent").text, `Answer ${TURNS - 1} needle${TURNS - 1}.`);
});

test("messages that come while the start is read wait at the end and do not move the reader", async () => {
  const path = join(home, "grows.jsonl");
  copyFileSync(logs.claude, path);
  const c = await chatOn("claude", path);
  await c.goTo(c.marks().list[0].id, c.cx);
  draw(c);
  const rows = ids(c.rows());
  appendFileSync(path, turn("claude", TURNS));
  await c.pull(c.cx);
  assert.deepEqual([ids(c.rows()), c.pinned], [rows, false]);
  assert.equal(c.marks().list.length, TURNS + 1);
  await downToTheEnd(c);
  assert.deepEqual(c.conv.items, await whole("claude", path));
});

test("the end of a far page is not the end of the conversation: the wheel there reads on and does not follow the newest", async () => {
  const c = await chatOn("claude");
  await c.goTo(c.marks().list[0].id, c.cx);
  const rows = c.rows(), end = c.far.tail.end;
  c.anchor = null;
  c.range = { start: 2, end: rows.length };
  c.newAt = "x";
  c.placeTick(c.cx);
  onWheel(c, rows)({ delta: { y: -10 } }, c.cx);
  await c.settle();
  assert.equal(c.pinned, false);
  assert.ok(c.far.tail.end > end);
});

test("a far page shorter than the window fills by itself; after a failed read it waits for the person", async () => {
  const c = await chatOn("claude");
  await c.goTo(c.marks().list[0].id, c.cx);
  const end = c.far.tail.end;
  c.watchFar(c.cx);
  await c.settle();
  assert.equal(c.far.tail.end, end);
  c.endDrawn = true;
  c.watchFar(c.cx);
  await c.settle();
  assert.ok(c.far.tail.end > end);
  const run = state.exec;
  state.exec = async () => ({ stdout: "gone" });
  c.endDrawn = true;
  c.watchFar(c.cx);
  await c.settle();
  c.endDrawn = true;
  assert.equal(c.farEndShown(), false);
  state.exec = run;
  await loadLaterOnce(c);
  c.endDrawn = true;
  assert.equal(c.farEndShown(), true);
});

test("the rows on screen stay where they were when the page below joins the end", async () => {
  const c = await chatOn("claude");
  await c.goTo(c.marks().list[0].id, c.cx);
  while (c.far.tail.end + PAGE_BYTES < c.tail.start) await loadLaterOnce(c);
  c.anchor = null; c.reanchor = false;
  draw(c);
  const top = c.rows().findIndex((r) => r.id === c.marks().list[20].id);
  c.scrollTop = top * 40;
  draw(c);
  const moves = c.drawnAt.length;
  await loadLaterOnce(c);
  assert.equal(c.far, null);
  draw(c);
  assert.deepEqual([c.drawnAt.length, c.pinned], [moves, false]);
});

test("a turn too long for one page is shown open, and stays open once its end is read", async () => {
  const c = await chatOn("claude", logs.longTurn);
  const second = c.marks().list[1].id;
  await c.goTo(second, c.cx);
  assert.equal(c.far.cut, true);
  const open = c.rows().find((r) => r.kind === "tools").id;
  assert.ok(!c.rows().some((r) => r.kind === "worked" && c.far.conv.items.at(-1).id === r.id));
  while (c.far?.cut) await loadLaterOnce(c);
  assert.ok(c.rows().some((r) => r.kind === "worked" && r.open));
  assert.ok(c.rows().some((r) => r.id === open));
});

test("the arrow down pressed while a far page is still being read wins over it", async () => {
  const c = await chatOn("claude");
  const going = c.goTo(c.marks().list[0].id, c.cx);
  c.goEnd(c.cx);
  await going;
  assert.deepEqual([c.far, c.pinned, c.anchor, c.note ?? null], [null, true, null, null]);
});

test("of two dots pressed one after another the last one is shown", async () => {
  const c = await chatOn("claude"), marks = c.marks().list;
  c.cx.sleep = () => new Promise((r) => { setTimeout(r, 1); });
  await Promise.all([c.goTo(marks[0].id, c.cx), c.goTo(marks[25].id, c.cx)]);
  assert.equal(c.anchor.id, marks[25].id);
  assert.ok(c.far.conv.items.some((x) => x.id === marks[25].id));
});

test("a dot of the loaded end leaves the far page", async () => {
  const c = await chatOn("claude"), marks = c.marks().list;
  await c.goTo(marks[0].id, c.cx);
  await c.goTo(marks.at(-1).id, c.cx);
  assert.deepEqual([c.far, c.anchor.id], [null, marks.at(-1).id]);
});

test("another session taken while the start is read: the far page is dropped, the end kept in memory, the newest seen stays seen", async () => {
  const c = await chatOn("claude");
  Object.assign(c, { leaveDraft() {}, stopNoteBack() {}, phase: "ready" });
  const last = c.conv.items.at(-1).id;
  await c.goTo(c.marks().list[0].id, c.cx);
  const start = c.tail.start;
  c.follow_to("t2");
  assert.equal(c.far, null);
  assert.equal(state.shared[SEEN].claude.id, last);
  c.follow_to("t1");
  assert.deepEqual([c.far, c.tail.start, c.pinned, c.newAt], [null, start, true, null]);
});

test("the log replaced under a far page: the page is dropped", async () => {
  const path = join(home, "replaced.jsonl");
  copyFileSync(logs.claude, path);
  const c = await chatOn("claude", path);
  await c.goTo(c.marks().list[0].id, c.cx);
  writeFileSync(path, turn("claude", 0));
  await c.pull(c.cx);
  assert.equal(c.far, null);
});

test("inside an answer with its question above the loaded part, the arrow up still leads to that question", async () => {
  const c = await chatOn("claude", logs.longTurn), question = c.marks().list[1].id;
  const answer = c.whole().find((x) => x.text === "Answer 1 needle1.").id;
  await c.goTo(answer, c.cx);
  assert.equal(`a${c.far.tail.start}`, answer);
  c.navAt = null; c.range = { start: 1, end: 2 };
  assert.equal(c.upMark().id, question);
});

test("a page ends before a question, or at the line it reached when the turn is too long, never past the loaded end", () => {
  const questions = [0, 300_000, 900_000, 1_200_000, 9_000_000];
  assert.equal(pageEnd(0, questions, 20_000_000), 900_000);
  assert.equal(pageEnd(900_000, questions, 20_000_000), 1_200_000);
  assert.equal(pageEnd(1_200_000, questions, 20_000_000), 1_200_000 + PAGE_BYTES);
  assert.equal(pageEnd(9_000_000 - TURN_BYTES_MAX, questions, 20_000_000), 9_000_000);
  assert.equal(pageEnd(0, questions, 500_000), 500_000);
  assert.equal(pageStart(1_250_000, questions), 900_000);
  assert.equal(pageStart(20_000, [20_000, 600_000]), 0, "what the log holds before the first question is read with it: the page begins the conversation");
  assert.equal(pageStart(9_000_010, questions), 9_000_000);
  assert.equal(pageStart(8_000_000, questions), 8_000_000);
  assert.equal(pageStart(8_000_000, questions, [...questions, 6_500_000, 7_200_000, 7_900_000]), 7_200_000, "a reply far below its question comes with the replies before it");
});

test("a part asked to end inside a line ends after it, letters of two bytes counted right", async () => {
  const path = logs.claude, tail = new LogTail(async (args) => script(["-c", LOG, "log", ...args]));
  tail.openAt(path, 0);
  assert.equal(await tail.laterTo(150), true);
  assert.equal(tail.end, Buffer.byteLength(turn("claude", 0).split("\n")[0]) + 1);
  assert.equal(await tail.laterTo(tail.end), false);
});
