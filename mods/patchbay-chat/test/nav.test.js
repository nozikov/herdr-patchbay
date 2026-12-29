import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";
import { chatOf } from "./rows-snapshot.mjs";
import { row, block, reply } from "./log-rows.mjs";
import { readTexts, wholeOf, coversStart } from "../whole-log.js";
import { marksOf, dotWindow, markInView, previousMark } from "../marks.js";
import { workFolds } from "../turns.js";
import { hitsOf } from "../find.js";
import { LogTail } from "../tail.js";
import { LOG } from "../log-script.js";
import { RowHeights } from "../row-heights.js";

const { listBody } = await import("../ui/list.js");
beforeEach(() => Object.assign(state, { shared: {}, sets: [], exec: null }));

const said = (kind, off, text, more = {}) => ({ kind, id: `${kind[0]}${off}`, text, at: off, ...more });
const tools = (off) => ({ kind: "tools", id: `t${off}`, steps: [{ id: `s${off}`, kind: "read", count: 1, lines: [{ key: "tool.read", params: { path: "a.js" } }] }] });
const TALK = [said("user", 10, "First port"), said("agent", 20, "Answer one"), said("user", 30, "Second"), tools(40), said("agent", 50, "Looking"), tools(60), said("agent", 70, "**Port** done")];

const line = (o) => JSON.stringify({ parentUuid: null, isSidechain: false, ...o });
const human = (text) => line({ type: "user", message: { role: "user", content: text }, uuid: "x", timestamp: "2026-12-01T10:00:00Z" });
const asst = (content) => line({ message: { id: "m1", type: "message", role: "assistant", model: "m", content, stop_reason: "end_turn", usage: {} }, type: "assistant", uuid: "y", timestamp: "2026-12-01T10:01:00Z" });
const bigToolResult = line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "q", content: [{ type: "text", text: "z".repeat(5000) }] }] }, uuid: "r" });

function logFile(lines) {
  const path = join(mkdtempSync(join(tmpdir(), "pb-texts-")), "s.jsonl");
  writeFileSync(path, `${lines.join("\n")}\n`);
  return path;
}
const sh = (script, args) => execFileSync("sh", ["-c", script, "log", ...args], { maxBuffer: 1e8 }).toString();

test("the texts of the whole log: only words said, under the ids the loaded conversation gives them; replies around a step stay two", async () => {
  const lines = [human("Hello порт"), asst([{ type: "text", text: "One" }]), asst([{ type: "tool_use", id: "q", name: "Read", input: { file_path: "/a" } }]), bigToolResult, asst([{ type: "text", text: "Two" }])];
  const path = logFile(lines);
  const out = sh(LOG, ["words", path]);
  assert.ok(!out.includes("zzz"), "a command's output is left in the log");
  const { items, end } = await readTexts("claude", out, async () => {});
  const offs = [0, 1, 4].map((n) => Buffer.byteLength(lines.slice(0, n).map((l) => `${l}\n`).join("")));
  assert.deepEqual(items.map((x) => [x.id, x.text]), [[`u${offs[0]}`, "Hello порт"], [`a${offs[1]}`, "One"], [`a${offs[2]}`, "Two"]]);
  assert.equal(end, Buffer.byteLength(`${lines.join("\n")}\n`));
  assert.equal(await readTexts("claude", sh(LOG, ["words", "/nowhere/x.jsonl"]), async () => {}), null);
});

test("going far back loads the log from that message in one read, not page by page", async () => {
  const lines = Array.from({ length: 900 }, (_, i) => human(`Message ${i} ${"word ".repeat(300)}`));
  const path = logFile(lines);
  let runs = 0;
  const tail = new LogTail(async (args) => { runs++; return { stdout: sh(LOG, args) }; });
  tail.open(path);
  await tail.pull();
  const off = Buffer.byteLength(lines.slice(0, 7).map((l) => `${l}\n`).join(""));
  assert.ok(tail.start > off);
  runs = 0;
  assert.equal(await tail.earlierTo(off), true);
  assert.equal(runs, 1);
  assert.equal(tail.start, off);
  assert.equal(tail.records[0].off, off);
});

test("a long conversation being read is not trimmed under the reader; at the newest it is", async () => {
  const more = Array.from({ length: 10 }, (_, i) => row(1000 + i, "{}"));
  const held = () => Object.assign(new LogTail(async () => reply(block(1, 2000, more))), { path: "/x", start: 0, end: 1, records: Array.from({ length: 2000 }, (_, i) => ({ off: i })) });
  const reading = Object.assign(held(), { keepAll: true });
  assert.equal((await reading.pull()).records.length, 10);
  assert.equal(reading.start, 0);
  const newest = held();
  assert.equal((await newest.pull()).news, "page");
  assert.ok(newest.start > 0);
});

test("the whole conversation: the log's texts before the loaded part, then the loaded messages", () => {
  const texts = { items: [said("user", 1, "old"), said("agent", 5, "reply"), said("user", 30, "stale copy")], end: 90 };
  assert.deepEqual(wholeOf(texts, TALK, 10).map((x) => x.id), ["u1", "a5", "u10", "a20", "u30", "a50", "a70"]);
  assert.deepEqual(wholeOf(null, TALK, 10).map((x) => x.id), ["u10", "a20", "u30", "a50", "a70"]);
  assert.equal(coversStart(texts, 10), true);
  assert.equal(coversStart(texts, 91), false, "the loaded part began later than the texts end: read again");
  assert.equal(coversStart(null, 0), true);
});

test("a mark: the person's question, the turn's last reply without its markup, its number; a brief from another agent is not the person's", () => {
  const marks = marksOf([...TALK, said("user", 80, "from an agent", { from: "t9" })].filter((x) => x.kind !== "tools" && !x.from));
  assert.deepEqual(marks.map((m) => [m.n, m.ask, m.answer]), [[1, "First port", "Answer one"], [2, "Second", "Port done"]]);
  assert.deepEqual(marksOf([said("user", 1, "alone")]), []);
});

test("the dots are made while a frame is drawn: only a turn's last reply is cleaned, and none is cleaned again", () => {
  let reads = 0;
  const counted = (kind, off) => Object.defineProperty(said(kind, off, ""), "text", { get() { reads++; return `text ${off}`; } });
  const turns = Array.from({ length: 10 }, (_, t) => [counted("user", t * 100), ...Array.from({ length: 50 }, (__, i) => counted("agent", t * 100 + i + 1))]).flat();
  assert.equal(marksOf(turns)[9].answer, "text 950");
  const cleaning = 3, asking = 2, first = reads;
  reads = 0;
  marksOf(turns);
  assert.ok(first < turns.length * asking && reads < first, `${first} reads, then ${reads}`);
  assert.ok(reads <= 10 * (cleaning + asking) * 2);
});

test("more messages than dots: the dots around the one on screen, moved by the wheel and never past the ends", () => {
  const marks = Array.from({ length: 100 }, (_, i) => ({ id: `u${i}` }));
  assert.equal(dotWindow(marks, "u50", 0, 40).from, 30);
  assert.equal(dotWindow(marks, "u50", -999, 40).from, 0);
  assert.equal(dotWindow(marks, "u99", 0, 40).from, 60);
  assert.equal(dotWindow(marks.slice(0, 5), "u1", 7, 40).marks.length, 5);
});

test("the arrow up: inside an answer it goes to that answer's question, at the question to the one before", () => {
  const rows = [{ id: "u1", blk: "u1" }, { id: "a1" }, { id: "u2", blk: "u2" }, { id: "a2" }], ids = new Set(["u1", "u2"]), marks = [{ id: "u1" }, { id: "u2" }];
  assert.equal(previousMark(marks, markInView(rows, 3, ids)).id, "u2");
  assert.equal(previousMark(marks, markInView(rows, 2, ids)).id, "u1");
  assert.equal(previousMark(marks, markInView(rows, 0, ids)), null);
});

test("work folds from the message to the last reply; the turn in progress, a question of the agent and a turn without steps do not", () => {
  const [fold] = workFolds(TALK, false);
  assert.deepEqual([fold.id, fold.first, fold.last, [...fold.hidden]], ["w:a70", "t40", "a70", ["t40", "a50", "t60"]]);
  assert.deepEqual(workFolds(TALK, true), []);
  const asking = [said("user", 1, "x"), tools(2), { kind: "ask", id: "q3", text: "Which?" }, tools(4), said("agent", 5, "ok")];
  assert.ok(!workFolds(asking, false)[0].hidden.has("q3"));
});

const kinds = (c) => c.rows().filter((r) => !["gap", "band", "end", "top"].includes(r.kind)).map((r) => r.id);

test("a finished turn is the question, one line of work and the answer; a click opens the work and closes it", () => {
  const c = chatOf(TALK);
  assert.deepEqual(kinds(c), ["u10", "a20", "u30", "w:a70", "a70"]);
  c.clickRow("w:a70", c.rows(), { notify() {} });
  assert.deepEqual(kinds(c), ["u10", "a20", "u30", "w:a70", "t40", "a50", "t60", "a70"]);
  assert.equal(c.pinned, false);
  c.clickRow("w:a70", c.rows(), { notify() {} });
  assert.deepEqual(kinds(c), ["u10", "a20", "u30", "w:a70", "a70"]);
});

test("the side chat folds nothing; «New» inside folded work stands before its line, once", () => {
  assert.ok(kinds(Object.assign(chatOf(TALK), { side: true })).includes("t40"));
  const c = Object.assign(chatOf(TALK), { newAt: "a50" });
  assert.deepEqual(kinds(c), ["u10", "a20", "u30", "new", "w:a70", "a70"]);
  c.workOpen.add("w:a70");
  assert.equal(kinds(c).filter((id) => id === "new").length, 1);
});

test("search: any case, words and code, the hit's row as the list draws it, in the conversation's order", () => {
  const code = said("agent", 90, "See port:\n\n```js\nconst port = 1;\nport();\n```\n\nThe PORT is free");
  assert.deepEqual(hitsOf([...TALK.filter((x) => x.text), code], "port").map((h) => [h.row, h.nth]),
    [["u10", 0], ["a70", 0], ["a90:0", 0], ["a90:c1", 0], ["a90:c1", 1], ["a90:2", 0]]);
  assert.deepEqual(hitsOf(TALK.filter((x) => x.text), "  "), []);
});

function searching(over = {}) {
  const c = chatOf(TALK);
  const went = [];
  Object.assign(c, { addr: "t1", pinned: true, box: { value: () => "", focus() { went.push("box"); } }, find: undefined, listH: 400, width: 900, shown: true, phase: "ready", ...over });
  c.scroll = { scroll_to_item: (i) => went.push(i), scroll_to_bottom() {} };
  const tasks = [];
  const cx = { notify() {}, stop_propagation() {}, sleep: async () => {}, spawn: (f) => { const p = f(cx); tasks.push(p); return p; }, timer: { after: (_ms, f) => f(cx) } };
  return { c, went, cx, settle: () => Promise.all(tasks) };
}

test("typing goes to the hit nearest the place on screen, ⇧Enter back and Enter on go round; a hit in folded work opens it; Esc gives the keys back", async () => {
  const { c, went, cx, settle } = searching();
  c.openFind(cx);
  c.find.input.type("port", cx);
  await settle();
  assert.deepEqual([c.findAt(), c.findHits().length], [1, 2]);
  assert.deepEqual(c.lit().now, { item: "a70", row: "a70", nth: 0, part: 2 / 13 });
  c.find.input.submit({ shift: true }, cx);
  await settle();
  assert.equal(c.findAt(), 0);
  c.find.input.submit({}, cx);
  c.find.input.submit({}, cx);
  await settle();
  assert.equal(c.findAt(), 0);
  c.find.input.type("looking", cx);
  await settle();
  assert.ok(c.workOpen.has("w:a70"));
  assert.equal(c.pinned, false);
  c.closeFind(cx);
  assert.equal(c.lit(), null);
  assert.ok(went.includes("box"));
});

test("a hit in the part not loaded: its messages are read in, then shown", async () => {
  const { c, cx, settle } = searching({ tail: { start: 10, path: "/x.jsonl" }, texts: { items: [said("user", 1, "ancient word"), said("agent", 5, "yes")], end: 90 } });
  const asked = [];
  c.tail.earlierTo = async (off) => { asked.push(off); c.tail.start = off; return true; };
  c.rebuild = async () => { c.conv = { items: [said("user", 1, "ancient word"), said("agent", 5, "yes"), ...TALK], turns: [] }; };
  c.openFind(cx);
  c.find.input.type("ancient", cx);
  await settle();
  assert.deepEqual(asked, [1]);
  assert.equal(c.anchor.id, "u1");
});

test("the texts are read once, for a shown chat whose start is not loaded, never for the side chat or a whole conversation", async () => {
  const { c, cx, settle } = searching({ tail: { start: 10, path: "/x.jsonl" }, kind: "claude" });
  let runs = 0;
  state.exec = async () => { runs++; return reply(block(0, 500, [row(1, human("old"))])); };
  c.textsSoon(cx);
  c.textsSoon(cx);
  await settle();
  c.textsSoon(cx);
  assert.equal(runs, 1);
  assert.equal(c.marks().list.length, 3);
  for (const over of [{ side: true }, { shown: false }, { tail: { start: 0, path: "/x" } }]) assert.equal(Object.assign(searching({ tail: { start: 10, path: "/x" } }).c, over).wantsTexts(), false);
});

function drawnIds(c) {
  state.trace = [];
  try { listBody(c, c.rows(), c.tk); return state.trace; } finally { state.trace = null; }
}

test("dots in a window of any width, with the card of the one under the pointer; the arrow down only when not at the newest", () => {
  const { c } = searching({ width: 420, heights: new RowHeights(420), files: [], cmds: [], dotOver: "u10" });
  const at = drawnIds(c);
  assert.ok(at.includes("#pb-chat-dot-u10") && at.includes("#pb-chat-dot-u30") && at.includes("First port") && at.includes("1 of 2"));
  assert.ok(at.includes("#pb-chat-up") && !at.includes("#pb-chat-end"));
  c.pinned = false;
  assert.ok(drawnIds(c).includes("#pb-chat-end"));
  c.side = true;
  assert.ok(!drawnIds(c).some((x) => x.startsWith("#pb-chat-dot")));
});

test("the keys: ⌘F, ⌥↑ and ⌥⌘↓ work from the chat's own field too, and the search's keys only in the search", async () => {
  const { bindNavKeys } = await import("../chat/nav.js");
  const bound = [];
  bindNavKeys({ bind_keys: (keys) => bound.push(...keys) });
  const of = (key) => bound.filter((k) => k.keystroke === key).map((k) => k.context);
  for (const key of ["cmd-f", "alt-up", "alt-cmd-down"]) assert.ok(of(key).includes("pb_chat > Textarea") && of(key).includes("pb_chat"));
  assert.ok(of("escape").every((x) => x.startsWith("pb_chat_find")));
});
