import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { sideBranch } = await import("../showing.js");
const { branchKey, SIDE_ACTS } = await import("../chat/shared.js");
const { sideAct } = await import("../chat/side-list.js");
const { screenOf } = await import("../ui/frame.js");
const { restarting } = await import("../chat/shared.js");

const START = Date.parse("2026-11-11T18:00:00Z");
const ROWS = [{ id: "r1", title: "One", usedAt: START + 9, busy: false }, { id: "r2", title: "Two", usedAt: START, busy: true }];
const BR = { id: "r1", addr: "t51", conv: null, parent: "p-1", parentAddr: "t7", name: "Board", agent: "claude",
  title: "One", quote: "", startedAt: START, saved: true, resumed: false, rows: ROWS };
const LIST = { ...BR, id: null, addr: null, startedAt: 0, saved: false, title: "" };
const SIDE = (branches, at = 1) => ({ at, branches });

beforeEach(() => {
  Object.assign(state, { agents: [], terminals: [], shared: {}, focused: null, layout: null, sets: [], runs: [], hc: null, props: null });
});

function chat() {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), side: true, addr: null, queues: new Map(), sentAt: new Map(), goneAt: new Map(), note: null,
    phase: "ready", kind: "claude", machine: null, conv: null, tail: { start: 0, records: [], open() { return false; }, reset() {} },
    wakeUp() {}, width: 380, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map(), heights: new RowHeights(), measureGen: 0, drafts: { flush() {} }, draftKey: null, leaveDraft() {} });
  return c;
}
const cx0 = () => {
  const tasks = [];
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() { cx.notified = (cx.notified ?? 0) + 1; }, sleep: async () => {}, timer: { after() {} } };
  return { tasks, cx };
};
const EMPTY = readFileSync(new URL("./fixtures/screens/claude-empty.txt", import.meta.url), "utf8");
const liveHc = (sendCode = () => 0) => async (args) => {
  if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["claude"] } }) };
  if (args[0] === "read") return { code: 0, stdout: EMPTY };
  return { code: args[0] === "send" ? sendCode() : 0, stdout: "", stderr: "boom" };
};
const acts = () => state.shared[SIDE_ACTS]?.acts ?? [];
const SIDE_LAYOUT = { id: "root", children: [{ id: "panel", hidden: false, children: [{ id: "panel-body", active: "side", children: [{ id: "side" }] }] }] };

test("branchKey: one record id is one branch, whatever its address", () => {
  assert.equal(branchKey({ ...BR, addr: "t51" }), branchKey({ ...BR, addr: "t99", startedAt: START + 5 }));
  assert.notEqual(branchKey(BR), branchKey({ ...BR, id: "r2" }));
  assert.equal(branchKey(LIST), "list");
  assert.equal(branchKey(null), "");
});

test("sideBranch returns a list-only entry", () => {
  assert.deepEqual(sideBranch(SIDE({ tA: LIST }), "tA"), LIST);
  assert.equal(sideBranch(SIDE({ tA: { ...BR, addr: null } }), "tA"), null, "an id without an address is not list-only");
});

test("a reopened branch shows what was said in it before", () => {
  const c = chat();
  c.branch = { ...BR, resumed: true };
  state.shared = { "patchbay.chat.side.sent": { r1: START + 60000 } };
  assert.equal(c.sideAt(), START);
  c.addr = "t51";
  c.sideSending("t51", null);
  assert.deepEqual(state.sets, [], "SIDE_SENT is not written for a resumed branch");
  assert.equal(c.sideAt(), START);
});

test("a new branch's tighter cut is kept under its record id", () => {
  const c = chat();
  c.branch = BR; c.addr = "t51";
  state.shared = { "patchbay.side": SIDE({ tA: BR }), "patchbay.chat.side.sent": { gone: 5 } };
  c.sideSending("t51", null);
  const sent = state.shared["patchbay.chat.side.sent"];
  assert.deepEqual(Object.keys(sent), ["r1"]);
  assert.ok(c.sideAt() > START);
});

test("sideAct twice in one millisecond gives two acts with rising at", () => {
  sideAct({ act: "close", tab: "tA" }, 1000);
  sideAct({ act: "new", tab: "tB" }, 1000);
  assert.deepEqual(acts().map((a) => [a.act, a.at]), [["close", 1000], ["new", 1001]]);
});

test("sideAct drops acts older than 10 s, and still rises above them", () => {
  state.shared[SIDE_ACTS] = { acts: [{ at: 5000, tab: "tA", act: "close" }, { at: 30000, tab: "tA", act: "new" }] };
  sideAct({ act: "open", tab: "tA", id: "r2" }, 25000);
  assert.deepEqual(acts().map((a) => a.at), [30000, 30001]);
  sideAct({ act: "close", tab: "tA" }, 50000);
  assert.deepEqual(acts().map((a) => a.at), [50000]);
});

test("sideAct writes the queue the keys copy's appendAct gives for the same vectors", () => {
  state.shared[SIDE_ACTS] = { acts: [{ at: 39999, act: "close", tab: "t0" }, { at: 40000, act: "new", tab: "t1" }, { at: "x", act: "bad" }, null] };
  sideAct({ act: "open", tab: "t1", id: "r1" }, 50000);
  assert.deepEqual(state.shared[SIDE_ACTS], { acts: [{ at: 40000, act: "new", tab: "t1" }, { act: "open", tab: "t1", id: "r1", at: 50000 }] });
  state.shared[SIDE_ACTS] = { acts: [{ at: 70000, act: "new" }] };
  sideAct({ act: "close" }, 60000);
  assert.deepEqual(state.shared[SIDE_ACTS], { acts: [{ at: 70000, act: "new" }, { act: "close", at: 70001 }] });
});

test("openBranch appends open for the tab and closes the list", () => {
  const c = chat();
  c.branch = BR; c.branchTab = "tA"; c.branchListOpen = true;
  c.openBranch("r2", cx0().cx);
  const a = acts().at(-1);
  assert.deepEqual({ act: a.act, id: a.id, tab: a.tab }, { act: "open", id: "r2", tab: "tA" });
  assert.equal(c.branchListOpen, false);
});

test("newBranch, removeBranch and closeSide append their acts for the tab", () => {
  const c = chat();
  c.branch = BR; c.branchTab = "tA";
  const { cx } = cx0();
  c.newBranch(cx);
  c.removeBranch("r2", cx);
  c.closeSide();
  assert.deepEqual(acts().map(({ act, id, tab }) => ({ act, id, tab })),
    [{ act: "new", id: undefined, tab: "tA" }, { act: "remove", id: "r2", tab: "tA" }, { act: "close", id: undefined, tab: "tA" }]);
});

test("the list toggles, but a list-only entry keeps it open", () => {
  const c = chat();
  c.branch = BR;
  c.toggleBranchList(cx0().cx);
  assert.equal(c.branchListOpen, true);
  c.toggleBranchList(cx0().cx);
  assert.equal(c.branchListOpen, false);
  c.branch = LIST; c.branchListOpen = true;
  c.toggleBranchList(cx0().cx);
  assert.equal(c.branchListOpen, true);
});

test("a send into the branch appends said with the text", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  state.hc = liveHc();
  const c = chat();
  c.addr = "t51"; c.branch = BR; c.branchTab = "tA";
  c.tail = { ...c.tail, path: "/p/0b0b0b0b-1111-2222-3333-444444444444.jsonl" };
  state.shared = { "patchbay.side": SIDE({ tA: BR }) };
  const { cx, tasks } = cx0();
  c.send({ text: "my aside", files: [] }, cx);
  await Promise.all(tasks);
  const said = acts().filter((a) => a.act === "said");
  assert.equal(said.length, 1);
  assert.deepEqual({ id: said[0].id, text: said[0].text, tab: said[0].tab, conv: said[0].conv },
    { id: "r1", text: "my aside", tab: "tA", conv: "0b0b0b0b-1111-2222-3333-444444444444" });
  assert.equal(said[0].cut, c.sideAt());
});

test("the side copy's own actions say nothing to the records", async () => {
  state.terminals = [{ address: "t51", status: "idle" }];
  state.agents = [{ address: "t7", tab: "tA", status: "idle" }];
  state.hc = liveHc();
  const c = chat();
  c.addr = "t51"; c.branch = BR; c.branchTab = "tA";
  const { cx, tasks } = cx0();
  c.act("idea", { id: "b:a1", text: "an answer" }, cx);
  c.act("main", { id: "b:a1", text: "an answer" }, cx);
  await Promise.all(tasks);
  assert.deepEqual(acts().filter((a) => a.act === "said"), []);
});

test("screenOf gives side-list for a list-only entry", () => {
  const c = chat();
  state.shared = { "patchbay.side": SIDE({ tA: LIST }) };
  state.focused = { tab: "tA" };
  c.retargetNow();
  assert.equal(c.addr, null);
  assert.equal(c.phase, "finding");
  assert.equal(c.branchListOpen, true);
  assert.equal(screenOf(c), "side-list");
  assert.deepEqual(c.branchRows, ROWS);
});

test("a list-only entry takes no keyboard: there is no box", () => {
  const c = chat();
  c.shown = true;
  state.layout = SIDE_LAYOUT;
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: LIST }) };
  assert.equal(c.keysAtStart(), false);
  let took = 0;
  c.branch = LIST;
  c.takeKeys = () => { took++; };
  c.focusCommand("side-focus");
  assert.equal(took, 0);
  state.shared = { "patchbay.side": SIDE({ tA: BR }) };
  assert.equal(c.keysAtStart(), true);
});

test("a branch with a process closes the list the entry forced open", () => {
  const c = chat();
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: LIST }) };
  c.retargetNow();
  state.shared = { "patchbay.side": SIDE({ tA: BR }, 2) };
  c.retargetNow();
  assert.equal(c.addr, "t51");
  assert.equal(c.branchListOpen, false);
});

test("rows, title and saved changing without a new branch reach the screen without a new follow", () => {
  const c = chat();
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: { ...BR, saved: false, title: "", rows: [] } }) };
  c.retargetNow();
  c.sideCut = 100;
  let follows = 0;
  c.follow_to = () => { follows++; };
  const { cx } = cx0();
  c.watchBranch(cx);
  assert.equal(cx.notified ?? 0, 0, "nothing changed: no redraw");
  state.shared = { "patchbay.side": SIDE({ tA: BR }, 2) };
  c.watchBranch(cx);
  assert.equal(cx.notified, 1);
  assert.equal(follows, 0);
  assert.equal(c.sideCut, 100);
  assert.equal(c.branch.title, "One");
  assert.equal(c.branch.saved, true);
  assert.deepEqual(c.branchRows, ROWS);
});

test("the same record shown again at a new address is followed there", () => {
  const c = chat();
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: BR }) };
  c.retargetNow();
  state.shared = { "patchbay.side": SIDE({ tA: { ...BR, addr: "t60" } }, 2) };
  c.retargetNow();
  assert.equal(c.addr, "t60");
});

const IDLE = [{ address: "t51", status: "idle" }, { address: "t52", status: "idle" }];
const BR2 = { ...BR, id: "r9", addr: "t52", startedAt: START + 50, saved: false, title: "", rows: [] };

test("a message queued in one tab's branch is recorded when it goes after a switch to another tab", async () => {
  state.terminals = [{ address: "t51", status: "working" }, { address: "t52", status: "idle" }];
  state.hc = liveHc();
  const c = chat();
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: { ...BR, saved: false }, tB: BR2 }) };
  c.retargetNow();
  c.phase = "ready";
  const { cx, tasks } = cx0();
  c.send({ text: "typed in A", files: [] }, cx);
  assert.equal(c.queueOf("t51").length, 1, "the fork works: it waits");
  state.focused = { tab: "tB" };
  c.retargetNow();
  assert.equal(c.branch.id, "r9");
  state.terminals = IDLE;
  c.deliver(c.queueOf("t51")[0], cx);
  await Promise.all(tasks);
  const said = acts().filter((a) => a.act === "said");
  assert.deepEqual(said.map(({ id, tab, text }) => ({ id, tab, text })), [{ id: "r1", tab: "tA", text: "typed in A" }]);
  assert.ok(said[0].cut > START, "the cut of its own branch, made tight when it went");
  assert.ok(Number(state.shared["patchbay.chat.side.sent"]?.r1) > START);
  assert.equal(state.shared["patchbay.chat.side.sent"]?.r9, undefined);
});

test("said goes only once the message went, and once", async () => {
  state.terminals = IDLE;
  let fail = true;
  state.hc = liveHc(() => (fail ? 1 : 0));
  const c = chat();
  c.addr = "t51"; c.branch = BR; c.branchTab = "tA";
  const { cx, tasks } = cx0();
  c.send({ text: "hello", files: [] }, cx);
  await Promise.all(tasks);
  assert.deepEqual(acts().filter((a) => a.act === "said"), [], "a failed send says nothing");
  fail = false;
  const failed = c.queueOf("t51")[0];
  assert.ok(failed?.failed);
  c.deliver(failed, cx);
  await Promise.all(tasks);
  assert.equal(acts().filter((a) => a.act === "said").length, 1);
  assert.deepEqual(c.queueOf("t51"), []);
});

test("a change seen mid-restart is taken on the next look", () => {
  const c = chat();
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: { ...BR, rows: [] } }) };
  c.retargetNow();
  state.shared = { "patchbay.side": SIDE({ tA: BR }, 2) };
  const { cx } = cx0();
  restarting.add("t51");
  try { c.watchBranch(cx); } finally { restarting.delete("t51"); }
  assert.deepEqual(c.branchRows, []);
  c.watchBranch(cx);
  assert.deepEqual(c.branchRows, ROWS);
  assert.equal(cx.notified, 1);
});

test("the row under the mouse is forgotten on a move to another branch", () => {
  const c = chat();
  state.focused = { tab: "tA" };
  state.shared = { "patchbay.side": SIDE({ tA: BR, tB: BR2 }) };
  c.retargetNow();
  c.branchOver = "r2";
  c.retargetNow();
  assert.equal(c.branchOver, "r2", "the same branch: kept");
  state.focused = { tab: "tB" };
  c.retargetNow();
  assert.equal(c.branchOver, null);
});
