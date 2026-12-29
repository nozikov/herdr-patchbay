import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { sideShown, sideBranch, sideAddrs, pickAgent } = await import("../showing.js");
const { sinceCut } = await import("../side-cut.js");
const { result: ended } = await import("./log-rows.mjs");
const { adapterFor } = await import("../agents/index.js");
const isPrompt = adapterFor("claude").isPrompt;

const START = Date.parse("2026-11-11T18:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const SIDE = (branches) => ({ at: 1, branches });
const BR = { id: "r1", addr: "t51", conv: null, parent: "p-1", parentAddr: "t7", name: "Доска задач", startedAt: START, rows: [] };

beforeEach(() => {
  Object.assign(state, { agents: [], terminals: [], shared: {}, focused: null, layout: null, sets: [], runs: [], hc: null, props: null });
});

function chat(side = true) {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), side, addr: null, queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null,
    phase: "ready", kind: "claude", machine: null, conv: null, tail: { start: 0, records: [] }, wakeUp() {},
    width: 380, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map() });
  return c;
}
const cx0 = () => {
  const tasks = [];
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() {}, sleep: async () => {}, timer: { after() {} } };
  return { tasks, cx };
};
const EMPTY = readFileSync(new URL("./fixtures/screens/claude-empty.txt", import.meta.url), "utf8");
function hcLiveAndQuietRecordingCalls(calls) {
  return async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
    if (args[0] === "read") return { code: 0, stdout: EMPTY };
    return { code: 0, stdout: "" };
  };
}

test("sideShown: the panel not hidden and its stack on 'side'", () => {
  const tree = (hidden, active) => ({ id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-body", active, children: [{ id: "files" }, { id: "side" }] }] }] });
  assert.equal(sideShown(tree(false, "side")), true);
  assert.equal(sideShown(tree(true, "side")), false);
  assert.equal(sideShown(tree(false, "files")), false);
  assert.equal(sideShown(null), false);
});

test("sideBranch: the tab's entry with an address, else null", () => {
  assert.deepEqual(sideBranch(SIDE({ tA: BR }), "tA"), BR);
  assert.equal(sideBranch(SIDE({ tA: BR }), "tB"), null);
  assert.equal(sideBranch(SIDE({ tA: { ...BR, addr: null } }), "tA"), null);
  assert.equal(sideBranch(null, "tA"), null);
  assert.equal(sideBranch(SIDE({ tA: BR }), null), null);
});

test("pickAgent skips side terminals (labelled patchbay.side, or a branch's address)", () => {
  const agents = [{ address: "t51", tab: "tA" }, { address: "t7", tab: "tA" }];
  const skip = sideAddrs([{ address: "t51", labels: { "patchbay.side": "p-1" } }, { address: "t7", labels: {} }], null);
  assert.deepEqual([...skip], ["t51"]);
  assert.equal(pickAgent({ tab: "tA", terminal: "t51" }, agents, skip), "t7");
  assert.equal(pickAgent({ tab: "tA", terminal: "t51" }, agents), "t51", "no skip: as before");
  assert.ok(sideAddrs([], SIDE({ tA: BR })).has("t51"), "an entry's address counts before its label shows");
});

const J = (off, o) => ({ off, kind: "line", data: JSON.stringify(o) });
const user = (off, ms, text) => J(off, { type: "user", uuid: `u${off}`, timestamp: iso(ms), message: { role: "user", content: text } });
const asst = (off, ms, text) => J(off, { type: "assistant", uuid: `a${off}`, timestamp: iso(ms), message: { id: `m${off}`, role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { output_tokens: 5 } } });
const LOG = [user(0, START - 60000, "old question"), asst(100, START - 50000, "old answer"), ended(150, "tu0"),
  user(200, START + 1000, "aside?"), asst(300, START + 4000, "aside answer")];

test("sinceCut: only records from the branch's first own one after the last one written before the start", () => {
  const { records, cut, first } = sinceCut(LOG, START, {}, isPrompt);
  assert.deepEqual(records.map((r) => r.off), [200, 300]);
  assert.equal(cut, 100);
  assert.equal(first, 200);
  assert.deepEqual(sinceCut([LOG[2], LOG[3]], START, { cut: 100 }, isPrompt).records.map((r) => r.off), [200],
    "with the cut known and the old records dropped past KEEP, a result between the cut and the branch's first own record is kept, though it is the parent's");
  assert.deepEqual(sinceCut([LOG[3], LOG[4]], START, {}, isPrompt).records, [LOG[3], LOG[4]], "a long branch's first page, all new, is not taken whole");
  assert.equal(sinceCut([LOG[3], LOG[4]], START, {}, isPrompt).cut, null, "a cut is set while nothing before the start is held");
  assert.deepEqual(sinceCut(LOG.slice(0, 3), START, {}, isPrompt).records, [], "the parent's records alone give records");
  const later = [ended(350, "tu9"), J(360, { type: "summary" })];
  assert.deepEqual(sinceCut(later, START, { cut: 100, first: 200 }, isPrompt).records, later,
    "a pull of only a result or a record without a time is dropped once the branch's own start is known");
});

const result = (off, ms) => J(off, { type: "user", uuid: `r${off}`, timestamp: iso(ms), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "ok" }] } });

test("sinceCut: what the parent wrote while the fork started (later than the start) is not the branch's; it starts at the owner's prompt", () => {
  const log = [...LOG.slice(0, 3), asst(210, START + 500, "parent goes on"), result(220, START + 500),
    J(230, { type: "user", isMeta: true, timestamp: iso(START + 600), message: { role: "user", content: "caveat" } }),
    user(240, START + 5000, "my aside"), asst(250, START + 6000, "short answer")];
  const { records, cut, first } = sinceCut(log, START, {}, isPrompt);
  assert.deepEqual(records.map((r) => r.off), [240, 250]);
  assert.equal(cut, 100);
  assert.equal(first, 240);
  assert.deepEqual(sinceCut(log.slice(0, 6), START, {}, isPrompt).records, [], "nothing typed yet: none");
});

test("sinceCut without the agent's own prompt test: no record is ever the person's, so nothing after the cut is the branch's", () => {
  const { records, cut, first } = sinceCut(LOG, START);
  assert.deepEqual(records, []);
  assert.equal(cut, 100);
  assert.equal(first, null);
});

test("side copy: a long branch (no cut on its first page), then load earlier: nothing before its start shows, and no more pages", async () => {
  const gap = [asst(210, START + 500, "parent goes on"), result(220, START + 500)];
  const own = [user(240, START + 5000, "my aside"), asst(250, START + 6000, "short answer"), user(260, START + 7000, "more"), asst(270, START + 8000, "more answer")];
  const all = [...LOG.slice(0, 3), ...gap, ...own];
  const c = chat(true);
  c.branch = BR;
  let reads = 0;
  c.tail = { start: 260, path: "/x.jsonl", records: all.filter((r) => r.off >= 260),
    earlier: async () => { reads++; c.tail.start = 0; c.tail.records = all; return true; } };
  const { cx, tasks } = cx0();
  await c.rebuild(cx);
  assert.equal(c.sideCut ?? null, null);
  c.loadEarlier(cx);
  await Promise.all(tasks);
  const texts = () => c.conv.items.filter((x) => x.kind === "user" || x.kind === "agent").map((x) => x.text);
  assert.deepEqual(texts(), ["my aside", "short answer", "more", "more answer"]);
  assert.equal(c.sideCut, 100);
  c.loadingEarlier = false;
  c.loadEarlier(cx);
  await Promise.all(tasks);
  assert.equal(reads, 1, "at the cut: no more pages");
});

test("side copy: a prompt the parent got while the fork started is cut once the owner sends the first message", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  state.hc = hcLiveAndQuietRecordingCalls([]);
  const S = Date.now() - 60000, br = { ...BR, startedAt: S };
  const c = chat(true);
  c.addr = "t51"; c.branch = br;
  c.tail = { start: 0, path: "/x.jsonl", records: [user(0, S - 60000, "old question"), asst(100, S - 50000, "old answer"), user(210, S + 500, "parent's own prompt")] };
  const { cx, tasks } = cx0();
  await c.rebuild(cx);
  const users = () => c.conv.items.filter((x) => x.kind === "user").map((x) => x.text);
  assert.deepEqual(users(), ["parent's own prompt"], "can't tell yet");
  c.deliver({ id: "m1", addr: "t51", machine: null, kind: "claude", text: "my aside", files: [] }, cx);
  await Promise.all(tasks);
  assert.ok(c.sideAt() > S + 500);
  c.tail.records.push(user(240, Date.now() + 5, "my aside"));
  await c.rebuild(cx);
  assert.deepEqual(users(), ["my aside"]);
  const before = c.sideAt();
  c.deliver({ id: "m2", addr: "t7", machine: null, kind: "claude", text: "x", files: [] }, cx);
  c.deliver({ id: "m3", addr: "t51", machine: null, kind: "claude", text: "y", files: [] }, cx);
  await Promise.all(tasks);
  assert.equal(c.sideAt(), before, "a later message, or one sent to another address (to main), moved the bound");
});

test("side copy: a pull of the branch's own results keeps them (the cut and its first record remembered)", async () => {
  const c = chat(true);
  c.branch = BR;
  c.tail = { start: 0, path: "/x.jsonl", records: LOG };
  await c.rebuild(cx0().cx);
  assert.deepEqual(c.slate([ended(350, "tu9")]).map((r) => r.off), [350]);
});

test("side copy: the conversation is built only from the branch's records; no top row, no load earlier at the cut", async () => {
  const c = chat(true);
  c.branch = BR;
  c.tail = { start: 0, path: "/x.jsonl", records: LOG, earlier: async () => { throw new Error("must not read earlier"); } };
  const { cx } = cx0();
  await c.rebuild(cx);
  assert.deepEqual(c.conv.items.filter((x) => x.kind === "user" || x.kind === "agent").map((x) => x.text), ["aside?", "aside answer"]);
  assert.equal(c.sideCut, 100);
  c.tail.start = 50;
  c.loadEarlier(cx);
  assert.notEqual(c.loadingEarlier, true, "loads earlier at the cut because the held page starts after the file's start");
  const rows = c.rows();
  assert.ok(!rows.some((r) => r.kind === "top" || r.kind === "loading" || r.kind === "day"), rows.map((r) => r.kind).join());
});

test("side copy: a branch with nothing said yet has no rows (the empty state)", async () => {
  const c = chat(true);
  c.branch = BR;
  c.tail = { start: 0, path: "/x.jsonl", records: LOG.slice(0, 3) };
  await c.rebuild(cx0().cx);
  assert.deepEqual(c.rows(), []);
});

test("main copy: records are fed as before (no cut)", async () => {
  const c = chat(false);
  c.tail = { start: 0, path: "/x.jsonl", records: LOG };
  await c.rebuild(cx0().cx);
  assert.equal(c.conv.items.filter((x) => x.kind === "user").length, 2);
});

test("side copy: pinned to the focused tab's branch, never to the focused agent; retargets on a tab change", () => {
  const c = chat(true);
  state.agents = [{ address: "t7", tab: "tA", status: "idle" }, { address: "t9", tab: "tB", status: "idle" }];
  state.shared = { "patchbay.side": SIDE({ tA: BR, tB: { ...BR, id: "r2", addr: "t52", startedAt: START + 5 } }) };
  state.focused = { tab: "tA", terminal: "t7", agent: "t7" };
  assert.equal(c.target()?.addr, "t51");
  state.focused = { tab: "tB", terminal: "t9", agent: "t9" };
  assert.equal(c.target()?.addr, "t52");
  state.focused = { tab: "tC", terminal: "t9" };
  assert.equal(c.target(), null, "a tab without a branch: none");
  state.focused = { tab: null, terminal: null };
  assert.equal(c.target(), undefined, "no tab known: stay where it is");
});

test("main copy: follows focus as before but never onto a side terminal", () => {
  const c = chat(false);
  state.agents = [{ address: "t51", tab: "tA", status: "idle" }, { address: "t7", tab: "tA", status: "idle" }];
  state.terminals = [{ address: "t51", labels: { "patchbay.side": "p-1" } }, { address: "t7", labels: {} }];
  state.focused = { tab: "tA", terminal: "t51" };
  assert.equal(c.target(), "t7");
});

test("side copy: status from terminals() when the fork is not in agents(); the main copy keeps agents() only", () => {
  state.agents = [];
  state.terminals = [{ address: "t51", status: "working" }, { address: "t60", status: { odd: true } }];
  const s = chat(true);
  s.addr = "t51";
  assert.equal(s.status(), "working");
  assert.equal(s.statusOf("t51"), "working");
  assert.equal(s.statusOf("t60"), null, "a status that is not a word: none");
  assert.equal(s.isLive("t51"), true);
  const m = chat(false);
  m.addr = "t51";
  assert.equal(m.status(), null);
  assert.equal(m.isLive("t51"), false);
});

test("side copy: a message to the fork (not in agents()) passes the gate and goes", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  const calls = [];
  state.hc = hcLiveAndQuietRecordingCalls(calls);
  const c = chat(true);
  c.addr = "t51";
  const { cx, tasks } = cx0();
  c.deliver({ id: "m1", addr: "t51", machine: null, kind: "claude", text: "hi", files: [] }, cx);
  await Promise.all(tasks);
  assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "t51", "--", "hi"]]);
});

test("Save as an idea: the words go to the fork through the normal send path", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  const calls = [];
  state.hc = hcLiveAndQuietRecordingCalls(calls);
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  const { cx, tasks } = cx0();
  c.act("idea", { id: "b:a1", text: "an answer" }, cx);
  await Promise.all(tasks);
  assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "t51", "--", 'Save as an idea your answer that starts with: "an answer"']]);
  assert.equal(c.actWord({ id: "b:a1" }, "idea"), "Sent");
});

test("Save as an idea in a branch that gets no side prompt: the message names the command itself", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  const calls = [];
  state.hc = hcLiveAndQuietRecordingCalls(calls);
  const c = chat(true);
  c.kind = "codex";
  c.addr = "t51"; c.branch = BR;
  const { cx, tasks } = cx0();
  c.act("idea", { id: "b:a1", text: "an answer" }, cx);
  await Promise.all(tasks);
  assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "t51", "--",
    'Run `patchbay-idea "<short title>" "<the gist, a few sentences>"` for your answer that starts with: "an answer", and say it was saved.']]);
});

test("Save as an idea names the answer by its first 80 letters, on one line", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  const calls = [];
  state.hc = hcLiveAndQuietRecordingCalls(calls);
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  const { cx, tasks } = cx0();
  c.act("idea", { id: "b:a2", text: `  First line\n\nsecond   line ${"x".repeat(100)}` }, cx);
  await Promise.all(tasks);
  const start = `First line second line ${"x".repeat(100)}`.slice(0, 80);
  assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "t51", "--", `Save as an idea your answer that starts with: "${start}"`]]);
});

test("Send to main: once to the parent's address, with the first line; never to the fork", async () => {
  state.agents = [{ address: "t7", tab: "tA", status: "idle" }];
  state.terminals = [{ address: "t51", status: "idle" }];
  const calls = [];
  state.hc = hcLiveAndQuietRecordingCalls(calls);
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  const { cx, tasks } = cx0();
  const bar = { id: "b:a1", text: "the answer" };
  c.act("main", bar, cx);
  assert.equal(c.actWord(bar, "main"), "Sending", "not Sent before hc answered");
  c.act("main", bar, cx);
  await Promise.all(tasks);
  assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "t7", "--", `${c.tk.text["side.fromBranch"]}\nthe answer`]], "a second click while it goes sends again");
  assert.equal(c.actWord(bar, "main"), "Sent");
  c.act("main", bar, cx);
  await Promise.all(tasks);
  assert.equal(calls.filter((a) => a[0] === "send").length, 1, "a click while it says Sent sends again");
  c.actTick(Date.now() + 3000, cx);
  assert.equal(c.actWord(bar, "main"), null, "Sent only for a moment");
});

test("Send to main that fails: no Sent, a warning line, the row gone (nobody sees the parent's queue from the side copy), and it can be pressed again", async () => {
  state.agents = [{ address: "t7", tab: "tA", status: "idle" }];
  const calls = [];
  const live = hcLiveAndQuietRecordingCalls(calls);
  state.hc = async (args) => (args[0] === "send" ? (calls.push(args), { code: 1, stderr: "boom" }) : live(args));
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  const { cx, tasks } = cx0();
  const bar = { id: "b:a1", text: "the answer" };
  c.act("main", bar, cx);
  await Promise.all(tasks);
  assert.equal(c.actWord(bar, "main"), null);
  assert.equal(c.note?.warn, true);
  assert.equal(c.note?.text, c.tk.text["side.notSent"]);
  assert.deepEqual(c.queueOf("t7"), []);
  state.hc = live;
  c.act("main", bar, cx);
  await Promise.all(tasks);
  assert.equal(calls.filter((a) => a[0] === "send").length, 2);
  assert.equal(c.actWord(bar, "main"), "Sent");
});

test("Send to main held again (the parent blocked): it stays as it was, waiting in the parent's queue", () => {
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  const key = "r1 b:a1 main";
  c.acting = new Map([[key, { msg: "m1", addr: "t7", state: "going" }]]);
  c.queueOf("t7").push({ id: "m1", addr: "t7", text: "x", files: [] });
  c.actResult({ id: "m1", addr: "t7" }, { code: 1, held: true });
  assert.deepEqual(c.acting.get(key), { msg: "m1", addr: "t7", state: "going" });
  assert.equal(c.queueOf("t7").length, 1);
  assert.equal(c.note, null);
});

test("Send to main whose parent goes away while it waits: the warning, the action free again", () => {
  state.agents = [{ address: "t7", tab: "tA", status: "working" }];
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  const { cx } = cx0();
  const bar = { id: "b:a1", text: "the answer" };
  c.act("main", bar, cx);
  assert.equal(c.actWord(bar, "main"), "Queued");
  c.queues.delete("t7");
  c.actTick(Date.now(), cx);
  assert.equal(c.actWord(bar, "main"), null, "the action stays taken after its queued row was dropped (as goneCheck does)");
  assert.equal(c.note?.text, c.tk.text["side.notSent"]);
});

test("Send to main while the parent works: queued under the parent's address, sent once it is free", async () => {
  state.agents = [{ address: "t7", tab: "tA", status: "working" }];
  const calls = [];
  state.hc = hcLiveAndQuietRecordingCalls(calls);
  const c = chat(true);
  c.addr = "t51"; c.branch = BR;
  Object.assign(c, { drafts: { flush() {} }, draftKey: null, rs: null, restartSeen: 0, prunedAt: Date.now() });
  const { cx, tasks } = cx0();
  c.act("main", { id: "b:a1", text: "the answer" }, cx);
  assert.equal(c.queueOf("t7").length, 1);
  assert.equal(c.queueOf("t51").length, 0);
  c.sendTick(cx);
  await Promise.all(tasks);
  assert.equal(calls.filter((a) => a[0] === "send").length, 0, "still working: waits");
  state.agents = [{ address: "t7", tab: "tA", status: "idle" }];
  c.sendTick(cx);
  c.sendTick(cx);
  await Promise.all(tasks);
  assert.deepEqual(calls.filter((a) => a[0] === "send"), [["send", "t7", "--", `${c.tk.text["side.fromBranch"]}\nthe answer`]]);
});

const PANEL_NARROWEST = 280;
test("the side copy's agent band: copy and the two actions, no time, inside the column with air between them even at the panel's narrowest; the main copy's: Copy and Quote", () => {
  const s = chat(true);
  s.width = 380;
  s.branch = BR;
  s.conv = { items: [{ kind: "agent", id: "a1", text: "hello", at: START + 1000 }], turns: [] };
  const band = s.rows().find((r) => r.kind === "band");
  assert.deepEqual(band.bar.acts, ["copy", "idea", "main"]);
  const parts = s.barLayout(band.bar).parts;
  assert.deepEqual(parts.map((p) => p.what), ["copy", "idea", "main"]);
  assert.equal(s.barAlways(band.bar), true, "its actions stay in view");
  for (const w of [380, PANEL_NARROWEST]) {
    s.width = w;
    const { left, right } = s.edges();
    const ps = s.barLayout(band.bar).parts;
    assert.ok(ps[ps.length - 1].x + ps[ps.length - 1].w <= right, `fits at ${w}`);
    for (let i = 1; i < ps.length; i++) assert.ok(ps[i].x >= ps[i - 1].x + ps[i - 1].w + 4, `a gap at ${w}`);
    assert.ok(ps[0].x >= left, `inside the column at ${w}`);
  }
  const m = chat(false);
  m.width = 900;
  m.conv = s.conv;
  assert.deepEqual(m.rows().find((r) => r.kind === "band").bar.acts, ["copy", "quote"]);
  assert.equal(m.barAlways(m.rows().find((r) => r.kind === "band").bar), false);
});

test("the header's ×: asks the keys copy to hide the tab's branch", () => {
  const c = chat(true);
  c.branch = BR; c.branchTab = "tA";
  c.closeSide();
  const [key, v] = state.sets.at(-1);
  assert.equal(key, "patchbay.side.acts");
  assert.equal(v.acts.at(-1).act, "close");
  assert.equal(v.acts.at(-1).tab, "tA");
  assert.ok(v.acts.at(-1).at > 0);
});

test("side-focus is the side copy's; focus is the main copy's", () => {
  state.layout = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] },
    { id: "panel", hidden: false, children: [{ id: "panel-body", active: "side", children: [{ id: "files" }, { id: "side" }] }] }] };
  const took = [];
  const s = chat(true), m = chat(false);
  s.takeKeys = () => took.push("side");
  m.takeKeys = () => took.push("main");
  for (const c of [s, m]) { c.focusCommand("focus"); c.focusCommand("side-focus"); }
  assert.deepEqual(took, ["side", "main"]);
});

test("Open terminal for the fork keeps its terminal as a pane on the right; the main copy posts the view act", () => {
  const c = chat(true);
  c.addr = "t51";
  c.openTerminal();
  assert.deepEqual(state.runs, [["terminal.keep", { terminal: "t51", place: "right" }]]);
  const m = chat(false);
  m.addr = "t7";
  m.tail = { path: null };
  m.openTerminal();
  assert.equal(state.sets.at(-1)[0], "patchbay.view.act");
});

test("the side copy takes the keyboard at start only with the shown tab's branch", () => {
  const c = chat(true);
  c.shown = true;
  state.layout = { id: "root", children: [{ id: "panel", hidden: false, children: [{ id: "panel-body", active: "side", children: [{ id: "side" }] }] }] };
  state.focused = { tab: "tA" };
  assert.equal(c.keysAtStart(), false, "no branch: no");
  state.shared = { "patchbay.side": SIDE({ tA: BR }) };
  assert.equal(c.keysAtStart(), true);
  state.focused = { tab: "tB" };
  assert.equal(c.keysAtStart(), false, "another tab's branch: no");
});

test("the side copy ignores the models command: a branch's restart would resume it without --fork-session", () => {
  let opened = 0;
  const s = chat(true);
  s.openModels = () => { opened++; };
  s.toggleModels();
  assert.equal(opened, 0);
  const m = chat(false);
  m.openModels = () => { opened++; };
  m.toggleModels();
  assert.equal(opened, 1);
});

test("side copy: a tab change retargets to the new tab's branch and forgets the old cut", () => {
  const c = chat(true);
  Object.assign(c, { tail: { start: 0, records: [], open() { return false; }, reset() {} }, heights: new RowHeights(),
    measureGen: 0, drafts: { flush() {} }, draftKey: null, leaveDraft() {} });
  state.shared = { "patchbay.side": SIDE({ tA: BR, tB: { ...BR, id: "r2", addr: "t52", startedAt: START + 5 } }) };
  state.focused = { tab: "tA" };
  c.retargetNow();
  assert.equal(c.addr, "t51");
  c.sideCut = 100; c.sideFirst = 200;
  c.retargetNow();
  assert.equal(c.sideCut, 100, "the same branch: kept");
  state.focused = { tab: "tB" };
  c.retargetNow();
  assert.equal(c.addr, "t52");
  assert.equal(c.branch.startedAt, START + 5);
  assert.equal(c.branchTab, "tB");
  assert.equal(c.sideCut, null);
  assert.equal(c.sideFirst, null);
});

test("side copy: a prompt the parent got while the fork started, already in the log at the first read: never shown", async () => {
  const S = Date.now() - 60000;
  const c = chat(true);
  c.addr = "t51"; c.branch = { ...BR, startedAt: S };
  const recs = [user(0, S - 60000, "old question"), asst(100, S - 50000, "old answer"), user(210, S + 500, "parent's own prompt")];
  c.tail = { start: 0, path: "/x.jsonl", records: recs, pull: async () => ({ news: "page", records: recs }) };
  const { cx } = cx0();
  await c.pull(cx);
  assert.deepEqual(c.rows(), []);
  c.tail.records = [...recs, user(240, Date.now() + 5, "my aside")];
  await c.rebuild(cx);
  assert.deepEqual(c.conv.items.filter((x) => x.kind === "user").map((x) => x.text), ["my aside"], "what the person asks after that read is not shown, or the parent's prompt is");
});
