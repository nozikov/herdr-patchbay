import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot, chat, chatOf } from "./rows-snapshot.mjs";

test("rows, keys, guesses and band places are what they were (fixture made at the base): a row's id and key never change, or the list forgets the heights it measured and jumps", () => {
  assert.deepEqual(snapshot(), JSON.parse(readFileSync(new URL("./fixtures/chat-rows.json", import.meta.url), "utf8")));
});
test("rows: items without a time carry no day line", () => {
  const c = chatOf([{ kind: "user", id: "u1", text: "hi" }, { kind: "agent", id: "a1", text: "yo" }]);
  assert.equal(c.rows().filter((r) => r.kind === "day").length, 0);
});
test("rows: an item whose time is not a number carries no day line either, as a date string or NaN is neither above nor at most 1e12", () => {
  const c = chatOf([{ kind: "user", id: "u1", text: "hi", at: "2026-11-12T10:00:00Z" }, { kind: "agent", id: "a1", text: "yo", at: Number.NaN }]);
  assert.equal(c.rows().filter((r) => r.kind === "day").length, 0);
});
test("rangeRows: an empty range marks the list blank; a drawn one does not", () => {
  const c = chat(); const rows = c.rows(); const sizes = rows.map(() => 40);
  c.rangeRows(rows, sizes, { start: 3, end: 3 }, c.tk); assert.ok(c.blankSince > 0);
  c.rangeRows(rows, sizes, { start: 0, end: 2 }, c.tk); assert.equal(c.blankSince, null);
});
test("rangeRows: rows drawn after an empty range are not blank: the place found by a search and its heights stay", () => {
  const c = chat(); const rows = c.rows(); const sizes = rows.map(() => 40);
  const anchor = { id: rows[0].id, until: Date.now() + 3000 };
  Object.assign(c, { anchor, pinned: false });
  c.heights.set("a", 9);
  const kept = { notify() { throw new Error("the list was thrown away"); } };
  c.rangeRows(rows, sizes, { start: 3, end: 3 }, c.tk);
  c.watchBlank(kept);
  c.rangeRows(rows, sizes, { start: 0, end: 2 }, c.tk);
  c.watchBlank(kept);
  assert.deepEqual([c.anchor, c.pinned, c.heights.size], [anchor, false, 1]);
});
test("rangeRows: a range with no end marks the list blank", () => {
  const c = chat(); const rows = c.rows(); const sizes = rows.map(() => 40);
  c.rangeRows(rows, sizes, { start: 0 }, c.tk); assert.ok(c.blankSince > 0);
});

const { kindOf, summary } = await import("../work-summary.js");
const { keyOf } = await import("../chat/row-size.js");
const { uiOf } = await import("../lib.js");
const THINK = (id, secs) => ({ id, kind: "think", lines: [{ key: "tool.thought", params: { secs } }] });
const DIFF = { del: ["a", "b"], add: ["c", "d", "e"], more: 0 };

test("kindOf: the most frequent kind, ties to the last; thinking only when nothing else is there", () => {
  assert.equal(kindOf([{ kind: "read" }, { kind: "read" }, { kind: "edit" }]), "read");
  assert.equal(kindOf([{ kind: "read" }, { kind: "edit" }]), "edit");
  assert.equal(kindOf([{ kind: "run", count: 3 }, { kind: "read" }, { kind: "read" }]), "run");
  assert.equal(kindOf([THINK("a", 2), THINK("b", 3), { kind: "edit" }]), "edit");
  assert.equal(kindOf([THINK("a", 2)]), "think");
});

test("summary: a row of thinking only reads «Thought for N s» (the seconds summed); mixed rows leave it out", () => {
  const T = uiOf(null).text;
  assert.equal(summary([THINK("a", 2), THINK("b", 3)], T), "Thought for 5s");
  assert.equal(summary([THINK("a", 2), { kind: "read" }], T), "Read a file");
});

test("liveLines: thinking is not among the lines under a running row (the status row says it)", () => {
  const c = chat();
  const x = { kind: "tools", id: "lv", steps: [{ id: "s1", kind: "read", lines: [{ key: "doing.read", params: { name: "a.js" } }] }, THINK("s2", 4)] };
  c.conv.items = [...c.conv.items, x];
  c.busy = () => "working";
  assert.deepEqual(c.liveLines(x).map((l) => l.key), ["doing.read"]);
  const only = { kind: "tools", id: "lv2", steps: [THINK("s3", 4)] };
  c.conv.items = [...c.conv.items, only];
  assert.equal(c.liveLines(only), null);
});

test("keyOf: an opened row with a diff keys apart from one without; rows without a diff keep today's key", () => {
  const plain = { kind: "tools", id: "k1", steps: [{ id: "s", kind: "edit", lines: [] }] };
  const withDiff = { ...plain, steps: [{ ...plain.steps[0], diff: DIFF }] };
  assert.equal(keyOf(plain, { open: true, live: 0, shown: 1 }), "k1|tools|o1.1|0|00|||");
  assert.notEqual(keyOf(withDiff, { open: true, live: 0, shown: 1 }), keyOf(plain, { open: true, live: 0, shown: 1 }));
  assert.equal(keyOf(withDiff, { open: false, live: 0, shown: 0 }), keyOf(plain, { open: false, live: 0, shown: 0 }));
  const c = chat();
  c.opened.add("k1");
  const tall = { ...plain, steps: [{ ...plain.steps[0], diff: { del: [], add: Array.from({ length: 30 }, (_, i) => `l${i}`), more: 0 } }] };
  assert.ok(c.guess(withDiff) > c.guess(plain) && c.guess(tall) > c.guess(withDiff));
});

const DAY1 = Date.UTC(2026, 10, 10, 12), DAY2 = Date.UTC(2026, 10, 12, 12);
const TWO_DAYS = [{ kind: "user", id: "u1", at: DAY1, text: "one" }, { kind: "agent", id: "a1", at: DAY1 + 1000, text: "yo" },
  { kind: "user", id: "u2", at: DAY2, text: "two" }, { kind: "agent", id: "a2", at: DAY2 + 1000, text: "ok" }];
const shownKinds = (rows) => rows.filter((r) => r.kind !== "gap");

test("rows: newAt puts one «new» row before that item's first row, after the day line that belongs to it", () => {
  const c = chatOf(TWO_DAYS);
  c.newAt = "u2";
  const rows = shownKinds(c.rows());
  assert.equal(rows.filter((r) => r.kind === "new").length, 1);
  const i = rows.findIndex((r) => r.kind === "new");
  assert.equal(rows[i - 1].kind, "day");
  assert.equal(rows[i + 1].id, "u2");
  c.newAt = "a1";
  const mid = shownKinds(c.rows());
  assert.equal(mid[mid.findIndex((r) => r.kind === "new") + 1].id, "a1");
});
test("rows: no «new» row without newAt, nor in the side copy", () => {
  const c = chatOf(TWO_DAYS);
  assert.equal(c.rows().filter((r) => r.kind === "new").length, 0);
  c.newAt = null;
  assert.equal(c.rows().filter((r) => r.kind === "new").length, 0);
  const side = chat({ conv: { items: TWO_DAYS, turns: [] }, side: true, newAt: "u2" });
  assert.equal(side.rows().filter((r) => r.kind === "new").length, 0);
});

const LONG = `${"word ".repeat(40)}\n`;
test("rows: nothing said yet is no «Start of conversation» row, so the empty notice shows; once something is said the top row leads", () => {
  assert.deepEqual(chatOf([]).rows(), []);
  assert.equal(chatOf(TWO_DAYS).rows()[0].kind, "top");
  const paged = chatOf(TWO_DAYS);
  paged.tail = { start: 300 };
  assert.equal(paged.rows()[0].kind, "loading");
});

test("rows: the side copy is compact, a clean slate: no turn footers, no day lines, no «Start of conversation»", () => {
  const main = chat().rows();
  assert.ok(main.some((r) => r.kind === "turn") && main.some((r) => r.kind === "day") && main[0].kind === "top");
  const side = chat({ side: true }).rows();
  assert.deepEqual(side.filter((r) => r.kind === "turn" || r.kind === "day" || r.kind === "top"), []);
});

test("rows: every reply gets its band while the agent works, but the newest, which it may still be writing, waits", () => {
  const items = [{ kind: "user", id: "u1", text: "go" }, { kind: "agent", id: "a1", text: "first" }, { kind: "agent", id: "a2", text: "still writing" }];
  const c = chatOf(items);
  const bands = () => c.rows().filter((r) => r.kind === "band").map((r) => r.bar.of);
  c.busy = () => "working";
  assert.deepEqual(bands(), ["u1", "a1"]);
  c.busy = () => "idle";
  assert.deepEqual(bands(), ["u1", "a1", "a2"]);
});

test("foldOf: a reply estimated long but drawn short (natural) is not folded after all; a long one shows its first lines", () => {
  const x = { kind: "agent", id: "a1", text: LONG.repeat(60) };
  const c = chatOf([x]);
  const ps = [{ type: "md", text: x.text }];
  const fold = c.foldOf(x, ps);
  assert.deepEqual([fold.open, fold.last, fold.clip > 0], [false, 0, true]);
  c.natural.set("a1", 200);
  assert.equal(c.foldOf(x, ps), null);
});

test("toggleFold: Show more grows the reply where it is and stops following the newest; Show less from far down brings its start back", () => {
  const c = chatOf([{ kind: "user", id: "u1", text: "go" }, { kind: "agent", id: "a1", text: LONG.repeat(60) }]);
  const scrolls = [];
  Object.assign(c, { pinned: true, range: { start: 6, end: 9 }, scroll: { scroll_to_item: (i, s) => scrolls.push([i, s]) } });
  const drawn = () => { const list = c.rows(); c.placed(list, list.map(() => 40)); };
  const rows = c.rows(), fold = rows.find((r) => r.kind === "fold");
  c.toggleFold(fold, rows);
  assert.equal(c.pinned, false);
  assert.equal(c.unfolded.has("a1"), true);
  assert.deepEqual(scrolls, []);
  c.pinned = true;
  c.toggleFold(fold, c.rows());
  assert.equal(c.unfolded.has("a1"), false);
  assert.equal(c.pinned, false);
  drawn();
  assert.deepEqual(scrolls, [[rows.findIndex((r) => r.blk === "a1"), "top"]]);
  c.range = { start: 0, end: 9 };
  c.unfolded.add("a1");
  c.toggleFold(fold, c.rows());
  drawn();
  assert.equal(scrolls.length, 1);
});

test("sender: the name a message came with, else its terminal's name (on the agent's machine), else «Another agent»; never its address", async () => {
  const { state } = await import("./stubs/ui.mjs");
  const c = chatOf([]);
  state.terminals = [{ address: "m1/t7", name: "fix-login" }];
  assert.equal(c.sender("t7 herd-12-fix-login"), "herd-12-fix-login");
  assert.equal(c.sender("t7"), c.tk.text.another);
  c.machine = "m1";
  assert.equal(c.sender("t7"), "fix-login");
  assert.equal(c.sender("t9"), c.tk.text.another);
  assert.equal(c.sender(undefined), c.tk.text.another);
  state.terminals = [];
});

test("liveLines: only the newest row of calls while the agent works, never a subagent's card or an opened row, its last four steps", () => {
  const c = chat();
  const steps = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, kind: "read", lines: [{ key: "doing.read", params: { name: `f${i}` } }] }));
  const x = { kind: "tools", id: "lv", steps };
  c.conv.items = [...c.conv.items, x];
  c.busy = () => "working";
  assert.deepEqual(c.liveLines(x).map((l) => l.params.name), ["f2", "f3", "f4", "f5"]);
  assert.equal(c.liveLines({ ...x, card: true }), null);
  c.opened.add("lv");
  assert.equal(c.liveLines(x), null);
  c.opened.delete("lv");
  c.busy = () => "idle";
  assert.equal(c.liveLines(x), null);
  c.busy = () => "working";
  c.conv.items = [...c.conv.items, { kind: "agent", id: "after", text: "done" }];
  assert.equal(c.liveLines(x), null);
});
