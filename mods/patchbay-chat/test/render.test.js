import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");
const { Conversation } = await import("../conversation.js");
const { uiOf } = await import("../lib.js");
const { tint } = await import("../ui/look.js");

function records(text) {
  const out = [];
  let off = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) out.push({ off, kind: "line", data: line });
    off += Buffer.byteLength(line) + 1;
  }
  return out;
}

function chat(status = null) {
  const conv = new Conversation("claude");
  conv.feed(records(readFileSync(new URL("./fixtures/claude-long.jsonl", import.meta.url), "utf8")));
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), conv, tail: { start: 0 }, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(),
    natural: new Map(), heights: new RowHeights(), measureGen: 0, width: 900, addr: null, queues: new Map() });
  c.status = () => status;
  return c;
}

function handlersFromItemRenderer(fn) {
  state.inRenderer = true;
  state.hits = [];
  try { fn(); } finally { state.inRenderer = false; }
  return state.hits;
}

function everyReplyUnfolded(c) {
  for (const x of c.conv.items) if (x.kind === "agent") c.unfolded.add(x.id);
  return c;
}

test("fixture: a folded reply (clip), a code block and a table are among the rows", () => {
  const rows = chat().rows();
  assert.ok(rows.some((r) => r.kind === "agent" && r.clip), "a clipped reply");
  assert.ok(rows.some((r) => r.kind === "fold"), "Show more");
  const all = everyReplyUnfolded(chat()).rows();
  assert.ok(all.some((r) => r.kind === "code"), "a code block");
  assert.ok(all.some((r) => /\| Status \|/.test(r.text ?? "")), "a table");
});

test("rows drawn for the list register no handler at all and no tooltip, as a row takes no hover of its own (folded and opened)", () => {
  for (const c of [chat(), everyReplyUnfolded(chat()), chat("working")]) {
    const rows = c.rows();
    for (const x of rows) assert.deepEqual(handlersFromItemRenderer(() => c.row(x, c.tk, "v0-")), [], `${x.kind} ${x.id}`);
    const calls = [];
    state.calls = calls;
    try { for (const x of rows) c.row(x, c.tk, "v0-"); } finally { state.calls = null; }
    assert.ok(!calls.some(([name]) => name === "tooltip"));
    const sizes = rows.map(() => 40);
    assert.deepEqual(handlersFromItemRenderer(() => c.rangeRows(rows, sizes, { start: 0, end: rows.length }, c.tk)), [], "the range callback v_virtual_list calls registers a handler");
  }
});

test("the measurer's copy of a folded reply still reports its words' height (natural), measured there only, never from the list's item renderer", () => {
  const c = chat();
  const x = c.rows().find((r) => r.kind === "agent" && r.clip);
  assert.ok(handlersFromItemRenderer(() => c.row(x, c.tk, "m-", true)).includes("on_size_change"));
});

test("a row that throws (one throw would draw nothing for the whole range): an error row in its place, the others drawn, the error logged once per kind, not on every redraw", () => {
  const c = chat();
  const rows = c.rows();
  const sizes = rows.map(() => 40);
  const real = c.row.bind(c);
  let tries = 0;
  c.row = (x, ...rest) => { if (x === rows[2]) { tries++; throw new Error("cannot be registered from a virtual list's item renderer"); } return real(x, ...rest); };
  const log = console.log;
  let logs = 0;
  console.log = () => { logs++; };
  let out;
  try {
    out = c.rangeRows(rows, sizes, { start: 0, end: rows.length }, c.tk);
    c.rangeRows(rows, sizes, { start: 0, end: rows.length }, c.tk);
    c.rangeRows(rows, sizes, { start: 0, end: rows.length }, c.tk);
  } finally { console.log = log; }
  assert.equal(logs, 1, "the error is logged again on a redraw");
  assert.equal(out.length, rows.length);
  assert.equal(tries, 3);
  assert.match(c.renderErr?.message ?? "", /item renderer/);
  assert.equal(c.renderErr.row, rows[2].id);
});

test("each finished turn tells its time once: at the head of its folded work, else in a footer; working before the next message lands keeps them", () => {
  const told = (c) => c.rows().filter((r) => r.kind === "turn" || r.kind === "worked").map((r) => r.text);
  assert.deepEqual(told(chat()), ["Worked for 1m 0s · 940 tokens", "1m 0s · 1.2k tokens"]);
  assert.equal(told(chat("working")).length, 2, "a turn not in the log yet takes an ended turn's time away");
});

test("a shared ui without tint and btn (an older Patchbay): the status washes are its colours at 14% (hex 24), and every block still draws", () => {
  const old = uiOf({ color: { fg: "#dfe1e5" }, size: { r: 8 } });
  assert.equal(old.tint.wait, `${old.color.wait}24`);
  assert.equal(old.tint.run, `${old.color.run}24`);
  assert.equal(uiOf({ color: { wait: "#aa0000" } }).tint.wait, "#aa000024");
  assert.deepEqual(Object.keys(tint(old)).sort(), ["add", "del", "found", "foundNow", "run", "wait"]);
  assert.equal(tint(old).add, `${old.color.done}24`);
  assert.equal(tint(old).del, `${old.color.wait}24`);
  assert.equal(old.color.btn, "#316dea");
  const c = chat("working");
  c.tk = old;
  c.rs = { addr: null, text: "Restarting", warn: true, open: true, busy: false };
  c.queues.set(null, [{ id: "q1", text: "hello", files: [], failed: "no" }]);
  assert.doesNotThrow(() => {
    for (const x of everyReplyUnfolded(c).rows()) c.row(x, old, "v0-");
    c.header(old); c.statusRow(old); c.restartRow(old); c.waiting(old); c.notice(old, "Title", "Body");
    c.row({ id: "a", kind: "ask", text: "Which?", closed: false }, old, "v0-");
  });
});

test("levelsHeight: one row, a wrap, Cyrillic-length labels at 7.5 px a letter", async () => {
  const { levelsHeight, MENU } = await import("../models-menu.js");
  assert.equal(typeof levelsHeight, "function");
  const one = 32;
  assert.equal(one, MENU.SEG, "one row of chips is not the segmented control's height");
  const two = 2 * 26 + 4 + 4;
  assert.equal(levelsHeight([{ efforts: ["low", "medium", "high"] }], { low: "Низкий", medium: "Средний", high: "Высокий" }), one);
  assert.equal(levelsHeight([], {}), one);
  assert.equal(levelsHeight([{ efforts: [] }], {}), one);
  const words = { a: "Предельный", b: "Наибольший", c: "Длительный" };
  const ROW = 282;
  const THREE_TEN_LETTER_CHIPS = 3 * (20 + 10 * 7.5) + 2 * 4;
  assert.ok(THREE_TEN_LETTER_CHIPS > ROW, "three 10-letter chips fit the row, so they show no wrap");
  assert.equal(levelsHeight([{ efforts: ["a", "b", "c"] }], words), two, "three 10-letter words did not wrap");
  assert.equal(levelsHeight([{ efforts: ["low"] }, { efforts: ["a", "b", "c", "a", "b", "c"] }], words), 3 * 26 + 2 * 4 + 4, "the tallest model does not decide, or a word not in the words is not measured as its key");
});

test("menuHeight: the model menu's height as openModels counted it", async () => {
  const { levelsHeight, MENU, menuHeight } = await import("../models-menu.js");
  const menu = { models: [{ id: "a", efforts: ["low", "high"] }, { id: "b", efforts: ["low", "medium", "high"] }] };
  const levels = { low: "Низкий", medium: "Средний", high: "Высокий" };
  const want = MENU.PAD + MENU.HEAD + 28 * 2 + MENU.SEP + MENU.HEAD + levelsHeight(menu.models, levels, { width: MENU.W - 18, chip: MENU.CHIP, min: MENU.SEG }) + MENU.FOOT;
  assert.equal(menuHeight(menu, levels, 28), want);
  assert.equal(menuHeight(menu, levels, 28), 10 + 24 + 56 + 9 + 24 + 32 + 36);
  assert.equal(menuHeight(menu, levels, undefined), want, "with no density row the menu's own ROW is not used");
});

test("listHeight caps the model list and counts provider group rows; menuHeight uses it", async () => {
  const { listHeight, menuHeight, LIST_MAX, MENU, levelsHeight } = await import("../models-menu.js");
  const plain = [{ id: "a", efforts: [] }, { id: "b", efforts: [] }];
  assert.equal(listHeight(plain, 28), 2 * 28);
  const groups = [
    { id: "x1", provider: "alpha", efforts: [] }, { id: "x2", provider: "alpha", efforts: [] },
    { id: "y1", provider: "beta", efforts: [] },
  ];
  assert.equal(listHeight(groups, 28), (3 + 2) * 28);
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, provider: i < 20 ? "a" : "b", efforts: [] }));
  assert.equal(listHeight(many, 28), LIST_MAX * 28);
  const want = MENU.PAD + MENU.HEAD + listHeight(many, 28) + MENU.SEP + MENU.HEAD + levelsHeight(many, {}, { width: MENU.W - 18, chip: MENU.CHIP, min: MENU.SEG }) + MENU.FOOT;
  assert.equal(menuHeight({ models: many }, {}, 28), want);
});

const { newAnswer } = await import("../questions.js");
const { chat: shownChat } = await import("./rows-snapshot.mjs");

function idsAndWordsDrawn(fn) {
  state.trace = [];
  try { fn(); return state.trace; } finally { state.trace = null; }
}
const ASK = { kind: "ask", id: "qa1", text: "Keep the summary?", call: "c1",
  questions: [{ text: "Keep the summary?", header: "Summary", multi: false, options: [{ label: "Keep", about: "as now" }, { label: "Only projects" }] }] };
function shownWithOpenQuestionLast(status, over = {}) {
  const box = { value: () => "", set_value() {}, set_rows() {}, focus() {} };
  const c = shownChat({ addr: "t1", machine: null, phase: "ready", kind: "claude", t: { foreground: { argv: ["claude"] } }, dflts: {}, rs: null,
    box, files: [], subOpen: new Set(), subAct: new Map(), sentAt: new Map(), goneAt: new Map(), slashSel: 0, slashOff: null,
    cmds: [], note: null, focused: true, hint: null, lineH: 21, textH: 21, boxKey: "1|false", pinned: true, stick: true, workingSince: Date.now(), ...over });
  c.conv.items = [...c.conv.items, ASK];
  c.status = () => status;
  c.busy = () => status;
  return c;
}

test("blocked with a form state: the question form in place of «Needs you»; without one, «Needs you»", () => {
  const c = shownWithOpenQuestionLast("blocked");
  c.ans = newAnswer(ASK);
  const withForm = idsAndWordsDrawn(() => c.footer(c.tk));
  assert.ok(withForm.includes("#pb-chat-answer"));
  assert.ok(!withForm.includes("#pb-chat-needs"));
  c.ans = null;
  const without = idsAndWordsDrawn(() => c.footer(c.tk));
  assert.ok(without.includes("#pb-chat-needs"));
  assert.ok(!without.includes("#pb-chat-answer"));
});

test("a form state for another question than the open one draws «Needs you»", () => {
  const c = shownWithOpenQuestionLast("blocked");
  c.ans = { ...newAnswer(ASK), id: "old" };
  assert.ok(idsAndWordsDrawn(() => c.footer(c.tk)).includes("#pb-chat-needs"));
});

test("a message not sent stands whole with every way on: again, back to the box, away; the reason in plain words, the technical one in the tip", () => {
  const c = shownWithOpenQuestionLast("idle"), T = c.tk.text;
  const long = `first line\nsecond line\n${"x".repeat(900)}`;
  const row = (m) => { c.queues = new Map([["t1", [{ id: "a1", addr: "t1", text: long, files: [], ...m }]]]); return idsAndWordsDrawn(() => c.waiting(c.tk)); };
  for (const [m, word, again] of [[{ failed: "x", doubt: true }, T.maybeSent, T.sendAgain], [{ failed: "`herdr.hc`: down", raw: true }, T.notSent, T.retry]]) {
    const out = row(m);
    for (const x of [long, word, again, T.toBox, "#pb-q-retry-a1", "#pb-q-edit-a1", "#pb-q-x-a1"]) assert.ok(out.includes(x), x.slice(0, 40));
    assert.ok(!out.some((x) => x.includes("herdr.hc")));
  }
  const boxed = row({ failed: "x", doubt: true, boxed: true });
  assert.ok(boxed.includes(T.leftInBox) && boxed.includes("#pb-q-term-a1"));
  assert.ok(!boxed.includes("#pb-q-retry-a1"), "sent again, it would be typed after the words already there");
});

test("while the chat checks and tries again the row is calm: its word, no red, nothing to press", () => {
  const c = shownWithOpenQuestionLast("idle"), T = c.tk.text;
  c.queues = new Map([["t1", [{ id: "b1", addr: "t1", text: "fix it", files: [], sending: true, busy: true }]]]);
  state.bgs = [];
  try {
    const out = idsAndWordsDrawn(() => c.waiting(c.tk));
    assert.ok(out.includes(T.sendingBusy));
    assert.ok(!out.some((x) => /^#pb-q-(retry|x|now)/.test(x)));
    assert.deepEqual(new Set(state.bgs), new Set([c.tk.color.raise]));
  } finally { state.bgs = null; }
});

test("a removed message leaves a line that brings it back", () => {
  const c = shownWithOpenQuestionLast("idle");
  c.queues = new Map([["t1", [{ id: "r1", addr: "t1", text: "fix it", files: [], failed: "x", removed: 5 }]]]);
  const out = idsAndWordsDrawn(() => c.waiting(c.tk));
  assert.ok(out.includes("#pb-q-undo-r1") && out.includes("Removed: fix it"));
});

test("a queue row's word: waiting, stopped by Stop, the box's words waiting for you, in doubt", () => {
  const c = shownWithOpenQuestionLast("idle");
  const T = c.tk.text;
  c.queues = new Map([["t1", [{ id: "w1", addr: "t1", text: "a", files: [] }, { id: "s1", addr: "t1", text: "b", files: [], stopped: true },
    { id: "y1", addr: "t1", text: "c", files: [], stopped: true, fromBox: true }, { id: "d1", addr: "t1", text: "d", files: [], failed: "x", doubt: true }]]]);
  const out = idsAndWordsDrawn(() => c.waiting(c.tk));
  for (const w of [T.queued, T.stopped, T.waitsYou, T.maybeSent]) assert.equal(out.filter((x) => x === w).length, 1, w);
  c.queues = new Map([["t1", [{ id: "y2", addr: "t1", text: "c", files: [], stopped: false, fromBox: true }]]]);
  assert.ok(idsAndWordsDrawn(() => c.waiting(c.tk)).includes(T.queued), "a box's words sent on their way (Send now) are named by the mark alone");
});

test("the daemon's form: command and folder whole in a mono block, the reason whole, its two choices and Submit, no «Other…»", async () => {
  const { adapterFor } = await import("../agents/index.js");
  const { wordsOf } = await import("../chat/daemon.js");
  const c = shownWithOpenQuestionLast("blocked");
  const rq = { id: 0, item: "exec-1", thread: "01a1de87-ff4a-7700-93e1-07827b579d34", kind: "command", command: "/bin/zsh -lc 'curl -sI https://example.com | head -1'",
    cwd: "/Users/me/play", reason: "May I run this with network access?", hash: "ab".repeat(32), choices: ["accept", "cancel"] };
  const ask = adapterFor("codex").daemon.ask(rq, wordsOf(c.tk.text));
  c.dask = { ...ask, addr: "t1" };
  c.ans = newAnswer(ask);
  const out = idsAndWordsDrawn(() => c.footer(c.tk));
  for (const w of [rq.command, rq.cwd, rq.reason, c.tk.text.allow, c.tk.text.deny]) assert.ok(out.includes(w), w);
  assert.ok(out.includes("#pb-chat-answer-code"));
  const inMonoBlock = out.slice(out.indexOf("#pb-chat-answer-code") + 1, out.indexOf(rq.cwd) + 1);
  assert.deepEqual(inMonoBlock.filter((x) => x.startsWith("#")), [], "the command and its folder are not in the mono block");
  assert.deepEqual(inMonoBlock, [rq.command, rq.cwd]);
  assert.ok(out.includes("#pb-chat-answer-submit"));
  assert.ok(!out.includes("#pb-chat-answer-other"));
  assert.ok(!out.includes(c.tk.text.other));
});

test("a stopped message's queue row says Stopped, not that it sends when the agent is free", () => {
  const c = shownWithOpenQuestionLast("idle");
  c.queues = new Map([["t1", [{ id: "s1", addr: "t1", text: "fix it", files: [], stopped: true }]]]);
  const out = idsAndWordsDrawn(() => c.waiting(c.tk));
  assert.ok(out.includes(c.tk.text.stopped));
  assert.ok(!out.includes(c.tk.text.queued));
});

test("a note that opens the terminal looks like «Needs you»: the wait row, clickable", () => {
  const c = shownWithOpenQuestionLast("idle", { note: { text: "kept", warn: true, until: Date.now() + 5000, open: true } });
  state.bgs = [];
  const out = idsAndWordsDrawn(() => c.footer(c.tk));
  const bgs = state.bgs;
  state.bgs = null;
  assert.ok(out.includes("#pb-chat-note-open"));
  assert.ok(bgs.includes(tint(c.tk).wait));
  c.note = { text: "plain", warn: false, until: Date.now() + 5000 };
  assert.ok(!idsAndWordsDrawn(() => c.footer(c.tk)).includes("#pb-chat-note-open"));
});

test("Stop: in the status row while the agent works, not while it is blocked, as Esc would dismiss its dialog", () => {
  const working = shownWithOpenQuestionLast("working");
  assert.ok(idsAndWordsDrawn(() => working.statusRow(working.tk)).includes("#pb-chat-stop"));
  const blocked = shownWithOpenQuestionLast("blocked");
  assert.ok(!idsAndWordsDrawn(() => blocked.statusRow(blocked.tk)).includes("#pb-chat-stop"));
});

test("the line under the box: the context used in percent; nothing when nothing is known", () => {
  const c = shownWithOpenQuestionLast("idle");
  c.conv.meta = { used: 84000, window: 200000 };
  const out = idsAndWordsDrawn(() => c.footer(c.tk));
  assert.ok(out.includes("#pb-chat-info"));
  assert.ok(out.slice(out.indexOf("#pb-chat-info")).some((x) => /42/.test(x)));
  c.conv.meta = {};
  assert.ok(!idsAndWordsDrawn(() => c.footer(c.tk)).includes("#pb-chat-info"));
});

const hintShown = (kind, row, meta) => {
  const c = shownWithOpenQuestionLast("idle", { kind });
  state.shared = { "patchbay.sessions": { rows: [{ id: "c1", address: "t1", name: "x", ...row }] } }; c.conv.meta = meta;
  try { return idsAndWordsDrawn(() => c.footer(c.tk)).includes("#pb-chat-clean-slate"); } finally { state.shared = {}; }
};
test("the hint never shows for an ordinary session", () => {
  assert.deepEqual([hintShown("claude", {}, { used: 190000, window: 200000 }), hintShown("claude", { coordinates: "fw" }, { used: 190000, window: 200000 })], [false, false]);
});
test("the hint shows from the agent's threshold", () => {
  const row = { coordinates: "fw", cleanSlate: true };
  assert.deepEqual([hintShown("claude", row, { used: 149999, window: 200000 }), hintShown("claude", row, { used: 150000, window: 200000 }), hintShown("claude", row, { used: 150000, window: 1000000 })], [false, true, true]);
  assert.deepEqual([hintShown("codex", row, { used: 300000, window: 400000 }), hintShown("codex", row, { used: 300000 })], [false, false]);
  assert.deepEqual([hintShown("opencode", row, { used: 300000, window: 400000 }), hintShown("pi", row, { used: 300000, window: 400000 })], [false, false]);
});
test("the hint asks the sidebar like the menu item", () => {
  const c = shownWithOpenQuestionLast("idle");
  state.shared = { "patchbay.sessions": { rows: [{ id: "coord-1", address: "t1", name: "c", coordinates: "fw", cleanSlate: true }] } }; c.conv.meta = { used: 150000, window: 200000 };
  const calls = []; state.calls = calls; state.sets = [];
  try { c.footer(c.tk); } finally { state.calls = null; state.shared = {}; }
  calls.slice(calls.findIndex((k) => k[0] === "id" && k[1] === "pb-chat-clean-slate")).find((k) => k[0] === "on_click")[1]({}, { stop_propagation() {} });
  const act = state.sets.findLast(([k]) => k === "patchbay.menu.act")?.[1];
  assert.deepEqual([Object.keys(act).sort(), act.name, act.kind, act.id, typeof act.at], [["at", "id", "kind", "name"], "cleanSlate", "session", "coord-1", "number"]);
});

test("a newer version is named under the box, and the button asks the sidebar for the update", () => {
  const c = shownWithOpenQuestionLast("idle"), calls = [];
  state.shared = { "patchbay.sessions": { rows: [{ id: "coord-1", address: "t1", name: "c", coordinates: "fw", update: { from: "2.1.356", to: "2.1.358", says: "2.1.358 is installed, this is 2.1.356", act: "Update now" } }] } };
  c.conv.meta = {};
  const drawn = idsAndWordsDrawn(() => c.footer(c.tk));
  assert.ok(drawn.includes("#pb-chat-update") && drawn.some((x) => x.includes("2.1.358") && x.includes("2.1.356")));
  state.calls = calls; state.sets = [];
  try { c.footer(c.tk); } finally { state.calls = null; state.shared = {}; }
  calls.slice(calls.findIndex((k) => k[0] === "id" && k[1] === "pb-chat-update")).find((k) => k[0] === "on_click")[1]({}, { stop_propagation() {} });
  const act = state.sets.findLast(([k]) => k === "patchbay.menu.act")?.[1];
  assert.deepEqual([act.name, act.id], ["updateNow", "coord-1"]);
});
test("while the agent moves to a new version the line over the box says where to", () => {
  const c = shownWithOpenQuestionLast("idle");
  c.slateLine = "t1";
  state.shared = { "patchbay.slates": [{ id: "coord-1", address: "t1", at: Date.now(), until: Date.now() + 60000, phase: "update", to: "2.1.358", says: "Moving to version 2.1.358" }] };
  try { assert.ok(idsAndWordsDrawn(() => c.statusRow(c.tk)).some((x) => x.includes("2.1.358"))); } finally { state.shared = {}; }
});

test("Quote under a reply: an icon part after Copy; a press on it quotes that reply", () => {
  const c = shownWithOpenQuestionLast("idle");
  const band = c.rows().find((r) => r.kind === "band" && r.bar.side === "agent");
  const parts = c.barLayout(band.bar).parts;
  const quote = parts.find((p) => p.what === "quote");
  assert.ok(quote && quote.x > parts.find((p) => p.what === "copy").x);
  let quoted = null;
  c.quote = (bar) => { quoted = bar; };
  c.press = { x: quote.x + 2, at: Date.now() };
  c.clickRow(band.id, c.rows(), { notify() {}, timer: { after() {} } });
  assert.equal(quoted?.id, band.bar.id);
});

test("an opened edit with a diff: its removed lines on tint.del, the added on tint.add, no handler in the row", () => {
  const c = chat();
  const x = { kind: "tools", id: "dx", steps: [{ id: "e1", kind: "edit", lines: [{ key: "tool.edit", params: { path: "ui/a.js" } }],
    diff: { del: ["old line"], add: ["new line", "another"], more: 0 } }] };
  c.conv.items = [...c.conv.items, x];
  c.opened.add(x.id);
  state.bgs = [];
  const hits = handlersFromItemRenderer(() => c.row(x, c.tk, "v0-"));
  const bgs = state.bgs;
  state.bgs = null;
  assert.deepEqual(hits, []);
  assert.equal(bgs.filter((b) => b === tint(c.tk).del).length, 1);
  assert.equal(bgs.filter((b) => b === tint(c.tk).add).length, 2);
});

test("a long diff shows its first lines and «N more»; a folded row draws no diff", () => {
  const c = chat();
  const x = { kind: "tools", id: "dy", steps: [{ id: "e1", kind: "edit", lines: [{ key: "tool.edit", params: { path: "ui/a.js" } }],
    diff: { del: [], add: Array.from({ length: 30 }, (_, i) => `line ${i}`), more: 5 } }] };
  c.conv.items = [...c.conv.items, x];
  const folded = idsAndWordsDrawn(() => c.row(x, c.tk, "v0-"));
  assert.ok(!folded.includes("line 0"));
  c.opened.add(x.id);
  const open = idsAndWordsDrawn(() => c.row(x, c.tk, "v0-"));
  assert.ok(open.some((l) => /line 13$/.test(l)) && !open.some((l) => /line 14$/.test(l)));
  assert.ok(open.includes("21 more"));
});

test("the «New» row draws its word with no handler", () => {
  const c = chat();
  c.newAt = c.conv.items[2].id;
  const x = c.rows().find((r) => r.kind === "new");
  assert.ok(x);
  assert.deepEqual(handlersFromItemRenderer(() => c.row(x, c.tk, "v0-")), []);
  assert.ok(idsAndWordsDrawn(() => c.row(x, c.tk, "v0-")).includes(c.tk.text.new));
});

test("a picture that waits with its message is seen in the row, and in the card of one that did not go", () => {
  const NOWHERE_ELSE = 7;
  const drawn = (more) => {
    const c = shownWithOpenQuestionLast("idle"), calls = [];
    c.queues = new Map([["t1", [{ id: "w1", addr: "t1", text: "a", files: [{ path: "/p/1.png", name: "1.png", image: true }], ...more }]]]);
    c.fileThumb = () => ({ path: "data/one.png", w: NOWHERE_ELSE, h: NOWHERE_ELSE });
    state.calls = calls;
    try { c.waiting(c.tk); } finally { state.calls = null; }
    return calls.some((k) => k[0] === "w" && k[1] === NOWHERE_ELSE);
  };
  assert.equal(drawn({}), true);
  assert.equal(drawn({ failed: "no" }), true);
});

test("a waiting row's word keeps its cap", () => {
  const c = shownWithOpenQuestionLast("idle"), calls = [];
  c.queues = new Map([["t1", [{ id: "w1", addr: "t1", text: "a", files: [] }]]]);
  state.calls = calls;
  try { c.waiting(c.tk); } finally { state.calls = null; }
  const at = calls.findIndex((k) => k[0] === "id" && k[1] === "pb-q-why-w1");
  assert.equal(calls.slice(at).find((k) => k[0] === "max_w")?.[1], 240);
});

test("every line of a drawn diff is DIFF_H tall, the «N more» line too, so the guess counts them exactly", async () => {
  const { diffBlock } = await import("../ui/steps.js");
  const { DIFF_H, diffLines } = await import("../ui/look.js");
  const c = shownWithOpenQuestionLast("idle");
  const diff = { del: Array.from({ length: 9 }, (_, i) => `d${i}`), add: Array.from({ length: 9 }, (_, i) => `a${i}`), more: 2 };
  const calls = [];
  state.calls = calls;
  try { diffBlock(c.tk, diff); } finally { state.calls = null; }
  const tall = calls.filter((k) => k[0] === "h" && k[1] === DIFF_H).length;
  assert.equal(tall, diffLines([{ diff }]));
});

test("files dropped anywhere on the chat go with the next message; with no agent to write to, nowhere", async () => {
  const { frame } = await import("../ui/frame.js");
  const c = shownWithOpenQuestionLast("idle");
  const added = [];
  c.addFiles = (files) => added.push(files);
  state.capture = true;
  state.handlers = [];
  try { frame(c, c.tk, null); } finally { state.capture = false; }
  const drop = state.handlers.find(([name]) => name === "on_drop")[1];
  drop({ paths: ["/tmp/a.txt"] }, { notify() {} });
  assert.equal(added.length, 1);
  c.addr = null;
  drop({ paths: ["/tmp/a.txt"] }, { notify() {} });
  assert.equal(added.length, 1);
});

test("the person's words keep the line breaks they typed: a single newline is a markdown hard break, outside code fences, closed or not", async () => {
  const { typed } = await import("../typed.js");
  assert.equal(typed("one\ntwo"), "one  \ntwo");
  assert.equal(typed("one\n\ntwo"), "one\n\ntwo");
  assert.equal(typed("a\nb\n```\nx\ny\n```\nc\nd"), "a  \nb  \n```\nx\ny\n```\nc  \nd");
  assert.equal(typed("a\nb\n```\nx\ny"), "a  \nb  \n```\nx\ny");
});

test("the status row's time runs from the turn's first message; a turn that ended with its reply before this work began counts from when the status said working, as the new message is not in the log yet", () => {
  const now = Date.now();
  const c = shownWithOpenQuestionLast("working", { workingSince: now - 5000 });
  const reply = { kind: "agent", id: "r1", text: "Done." };
  const timeShown = () => idsAndWordsDrawn(() => c.statusRow(c.tk)).findLast((word) => !word.startsWith("#"));
  c.conv.items = [...c.conv.items, reply];
  c.conv.turns = [{ start: now - 90000, end: now - 60000 }];
  assert.equal(timeShown(), "0:05");
  c.conv.turns = [{ start: now - 90000, end: now - 6000 }];
  assert.equal(timeShown(), "1:30", "ended within the 2 s slack: the same turn");
  c.conv.turns = [{ start: now - 90000, end: now - 60000 }];
  c.conv.items = [...c.conv.items, { kind: "user", id: "u9", text: "next" }];
  assert.equal(timeShown(), "1:30", "the new message is in the log: its turn");
});

test("the restart line shows whatever the chat shows, as mid-restart the agent is gone a moment; only for the agent shown", () => {
  const c = shownWithOpenQuestionLast("idle", { phase: "loading", rs: { addr: "t1", text: "Restarting", busy: true } });
  c.conv = null;
  assert.ok(idsAndWordsDrawn(() => c.restartRow(c.tk)).includes("#pb-chat-restart"));
  c.rs = { addr: "t2", text: "Restarting", busy: true };
  assert.equal(c.restartRow(c.tk), null);
});

test("a queued message on its way takes no click to edit; a waiting one does", () => {
  const c = shownWithOpenQuestionLast("working");
  const editCell = (m) => {
    const calls = [];
    state.calls = calls;
    c.queues = new Map([["t1", [m]]]);
    try { c.waiting(c.tk); } finally { state.calls = null; }
    const at = calls.findIndex((k) => k[0] === "id" && k[1] === `pb-q-edit-${m.id}`);
    const end = calls.findIndex((k, i) => i > at && k[0] === "child" && k[1] === m.text);
    return calls.slice(at, end).map((k) => k[0]);
  };
  const sending = editCell({ id: "s1", addr: "t1", text: "on its way", files: [], sending: true });
  assert.ok(!sending.includes("on_click") && sending.includes("tooltip"), sending.join(" "));
  const waiting = editCell({ id: "w1", addr: "t1", text: "waits", files: [] });
  assert.ok(waiting.includes("on_click") && waiting.includes("tooltip"), waiting.join(" "));
});

test("while an act runs the form is dimmed and inert: a click on an option or «Other…» changes nothing", async () => {
  const { pickOption, pickOwn, DIMMED } = await import("../ui/question-form.js");
  const c = shownWithOpenQuestionLast("blocked");
  c.ans = newAnswer(ASK);
  c.ansBusy = true;
  const acts = [];
  c.answerAct = (act) => acts.push(act);
  const before = c.ans;
  pickOption(c, ASK, 0, {});
  pickOwn(c);
  assert.equal(c.ans, before);
  assert.deepEqual(acts, []);
  const calls = [];
  state.calls = calls;
  try { c.questionForm(c.tk); } finally { state.calls = null; }
  assert.ok(calls.some((k) => k[0] === "opacity" && k[1] === DIMMED));
});

test("one single-select question is answered at once by a click, so it has no Back, Next or Submit; several questions have them", async () => {
  const { pickOption } = await import("../ui/question-form.js");
  const c = shownWithOpenQuestionLast("blocked");
  c.ans = newAnswer(ASK);
  const acts = [];
  c.answerAct = (act) => acts.push(act);
  const single = idsAndWordsDrawn(() => c.footer(c.tk));
  for (const id of ["#pb-chat-answer-back", "#pb-chat-answer-next", "#pb-chat-answer-submit"]) assert.ok(!single.includes(id), id);
  pickOption(c, ASK, 1, {});
  assert.deepEqual(acts, [{ type: "pick", index: 1 }]);
  const two = { ...ASK, id: "qa2", questions: [ASK.questions[0], { ...ASK.questions[0], text: "And the rest?" }] };
  c.conv.items = [...c.conv.items, two];
  c.ans = newAnswer(two);
  acts.length = 0;
  assert.ok(idsAndWordsDrawn(() => c.footer(c.tk)).includes("#pb-chat-answer-next"));
  pickOption(c, two, 0, {});
  assert.deepEqual(acts, []);
});

test("an ask row is red while its dialog is open and calm once answered or closed", () => {
  const c = chat();
  const bgsOf = (x) => {
    state.bgs = [];
    try { c.row(x, c.tk, "v0-"); return state.bgs; } finally { state.bgs = null; }
  };
  const open = bgsOf({ kind: "ask", id: "a1", text: "Keep it?" });
  assert.ok(open.includes(tint(c.tk).wait) && !open.includes(c.tk.color.raise));
  for (const closed of ["answered", true]) {
    const calm = bgsOf({ kind: "ask", id: "a2", text: "Keep it?", closed });
    assert.ok(calm.includes(c.tk.color.raise) && !calm.includes(tint(c.tk).wait));
  }
});

test("the list does not clip a message's last row, as its actions are drawn below it over the band; a plain row and a band are clipped", () => {
  const c = shownWithOpenQuestionLast("idle");
  const rows = c.rows();
  const clippedAt = (i) => {
    const calls = [];
    state.calls = calls;
    try { c.rangeRows(rows, rows.map(() => 437), { start: i, end: i + 1 }, c.tk); } finally { state.calls = null; }
    const at = calls.findLastIndex((k) => k[0] === "h" && k[1] === 437);
    return calls.slice(at + 1).some((k) => k[0] === "overflow_hidden");
  };
  const last = rows.findIndex((r) => r.bar && r.kind !== "band");
  const band = rows.findIndex((r) => r.kind === "band");
  const plain = rows.findIndex((r) => !r.bar);
  assert.ok(last >= 0 && band >= 0 && plain >= 0);
  assert.equal(clippedAt(last), false);
  assert.equal(clippedAt(band), true);
  assert.equal(clippedAt(plain), true);
});

test("a code block scrolled sideways keeps one id across redraws, so the host keeps its offset; wrapped it has none", () => {
  const c = everyReplyUnfolded(chat());
  const x = c.rows().find((r) => r.kind === "code");
  c.codeWrap = false;
  const id = `#v0-code-x-${x.id}`;
  assert.ok(idsAndWordsDrawn(() => c.row(x, c.tk, "v0-")).includes(id));
  assert.ok(idsAndWordsDrawn(() => c.row(x, c.tk, "v0-")).includes(id));
  c.codeWrap = true;
  assert.ok(!idsAndWordsDrawn(() => c.row(x, c.tk, "v0-")).some((s) => s.startsWith("#v0-code-x-")));
});

test("the clean slate hint does not depend on the window being known", () => {
  assert.equal(hintShown("claude", { coordinates: "fw", cleanSlate: true }, { used: 190000, model: "claude-unknown" }), true);
});
