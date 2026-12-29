import { test } from "node:test";
import assert from "node:assert/strict";
import { unfoldBeside, childState, terminalChild, taskChildren, shownChildren, screenTail, killTarget, goTarget, taskText, CHILD_ROWS, SCREEN_LINES } from "../lib/children.js";

const T = (address, parent, extra = {}) => ({ address, parent, state: "live", labels: {}, ...extra });

test("childState: Herdr's words as the signal's, error as blocked (stopped on an error, it waits for a person); any other word draws none", () => {
  assert.deepEqual(["working", "blocked", "done", "idle", "error", null].map(childState), ["working", "waiting", "done", "idle", "waiting", "idle"]);
});

test("terminalChild: name, program and state from the terminal, else its agent entry; its tab by its herdr.tab label only (as a session's: one without a pane has none)", () => {
  assert.deepEqual(terminalChild(T("t5s", "t5p", { name: "probe-oc", status: "idle", program: { name: "OpenCode" } }), { status: "working", tab: "tb" }),
    { id: "t5s", address: "t5s", kind: "terminal", name: "probe-oc", state: "working", what: "OpenCode", tab: null, program: null });
  const bare = terminalChild(T("t7", "t1", { status: { app: "pi", state: "done" }, agent: "pi", labels: { "herdr.tab": "tb7" } }), undefined);
  assert.deepEqual([bare.name, bare.state, bare.what, bare.tab], ["t7", "done", "pi", "tb7"]);
});

test("taskChildren: running tasks as rows, their prompt clipped to 400 code points; junk left out", () => {
  assert.deepEqual(taskChildren([{ id: "toolu_1", name: "", type: "general", task: "Read", agentId: "a1", startedAt: 3 }, null, { name: "no id" }]),
    [{ id: "toolu_1", kind: "task", name: "general", state: "working", what: null, agentId: "a1", task: "Read", startedAt: 3 }]);
  assert.equal([...taskChildren([{ id: "x", task: "y".repeat(5000) }])[0].task].length, 400);
  assert.deepEqual(taskChildren(undefined), []);
});

test("shownChildren: at most CHILD_ROWS rows, the rest counted", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  assert.equal(CHILD_ROWS, 8);
  const { rows, more } = shownChildren(ten);
  assert.equal(rows.length, 8); assert.equal(more, 2);
  assert.deepEqual(shownChildren(ten.slice(0, 8)).more, 0);
  assert.deepEqual(shownChildren(null), { rows: [], more: 0 });
});

test("screenTail: the last SCREEN_LINES lines worth reading, without blank and frame-only lines", () => {
  const screen = "first\n  ┃  Build · RoboAI\n  ┃\n\n  ╹▀▀▀▀▀▀\n   \nlast line   \n\n\n";
  assert.deepEqual(screenTail(screen, 5), ["first", "     Build · RoboAI", "last line"]);
  assert.deepEqual(screenTail(screen, 1), ["last line"]);
  assert.deepEqual(screenTail(null), []);
  assert.deepEqual(screenTail(Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n")), Array.from({ length: SCREEN_LINES }, (_, i) => `l${i + 20 - SCREEN_LINES}`));
});

test("taskText: one paragraph, cut long", () => {
  assert.equal(taskText("Read\n\nthe spec"), "Read the spec");
  assert.equal([...taskText("x".repeat(1000))].length, 400);
  assert.equal(taskText(""), null);
});

test("killTarget: only a live child of the session's own terminal, never the session itself, a grandchild, a side branch or a terminal gone or reused", () => {
  const terms = [T("t1", null), T("t9", "t1"), T("t8", "t9"), T("t7", "t1", { state: "finished" }), T("t6", "t1", { labels: { "patchbay.side": "s1" } }), T("t5", "t2")];
  assert.equal(killTarget(terms, "t1", "t9"), "t9");
  assert.equal(killTarget(terms, "t1", "t1"), null, "the session's own terminal");
  assert.equal(killTarget(terms, "t1", "t8"), null, "a grandchild");
  assert.equal(killTarget(terms, "t1", "t7"), null, "a finished child");
  assert.equal(killTarget(terms, "t1", "t6"), null, "a side branch");
  assert.equal(killTarget(terms, "t1", "t5"), null, "another session's child");
  assert.equal(killTarget(terms, "t1", "t4"), null, "a terminal gone");
  assert.equal(killTarget(terms, null, "t9"), null);
  assert.equal(killTarget(terms, "t1", null), null);
});

test("goTarget: its own tab and pane by its label; else an agent's focus (it reaches a terminal without a pane); else a peek over the tab", () => {
  assert.deepEqual(goTarget([T("t9", "t1", { labels: { "herdr.tab": "tb" } })], [], "t9"), [["tab.select", { id: "tb" }], ["pane.focus", { terminal: "t9" }]]);
  assert.deepEqual(goTarget([T("t9", "t1")], [{ address: "t9", tab: "tb2" }], "t9"), [["agent.focus", { terminal: "t9" }]]);
  assert.deepEqual(goTarget([T("t9", "t1")], [], "t9"), [["terminal.peek", { terminal: "t9" }]]);
});

test("screenTail: a TUI's side bar (its column kept as a space) and the indent all the lines share are cut", () => {
  const screen = ["   Active", "   - (none)", " ┃ Build · X", "  /…/tmp/a"].join("\n");
  assert.deepEqual(screenTail(screen, 12), [" Active", " - (none)", " Build · X", "/…/tmp/a"]);
  assert.deepEqual(screenTail("    a\n      b", 12), ["a", "  b"]);
});

test("terminalChild: the program (key, name, icon) it runs; null without a key", () => {
  const p = { key: "codex", name: "Codex", icon: "icons/codex.svg" };
  assert.deepEqual(terminalChild(T("t5", "t1", { program: p, labels: { "herdr.tab": "tb1" } })).program, p);
  assert.deepEqual(terminalChild(T("t5", "t1", { program: { key: "pi" } })).program, { key: "pi", name: "pi", icon: null });
  assert.equal(terminalChild(T("t5", "t1")).program, null);
  assert.equal(terminalChild(T("t5", "t1", { program: { name: "X" } })).program, null);
});

test("unfoldBeside: a beside child unfolds its session once; folded by hand it stays folded; a new one opens again", () => {
  const kid = (id, beside = true) => ({ id, address: id, kind: "terminal", beside });
  const s = (id, children) => ({ id, children });
  const seen = new Set(), open = new Set();
  unfoldBeside([s("a", [kid("t1")]), s("b", [kid("t2", false)]), s("c", undefined)], seen, open);
  assert.deepEqual([...open], ["a"]); assert.deepEqual([...seen], ["t1"]);
  open.delete("a");
  unfoldBeside([s("a", [kid("t1")])], seen, open);
  assert.equal(open.has("a"), false, "the person's fold is kept");
  unfoldBeside([s("a", [kid("t1"), kid("t3")])], seen, open);
  assert.equal(open.has("a"), true, "a new address opens it again");
  assert.ok(seen.has("t3"));
});

test("terminalChild: each fallback of name, state, what and tab, captured before the split", () => {
  const plain = terminalChild(T("t8", "t1", { name: "", title: "", status: { app: "x" }, labels: { "herdr.tab": "" } }), { title: "Agent", program: { name: "Claude" } });
  assert.deepEqual(plain, { id: "t8", address: "t8", kind: "terminal", name: "Agent", state: "idle", what: "Claude", tab: null, program: null });
  const titled = terminalChild(T("t9", "t1", { title: "Ttl", status: 7, agent: "pi", program: { key: "", name: "X" } }), null);
  assert.deepEqual([titled.name, titled.state, titled.what, titled.program], ["Ttl", "idle", "X", null]);
  const nothing = terminalChild({ address: "t0" }, {});
  assert.deepEqual([nothing.name, nothing.state, nothing.what, nothing.tab], ["t0", "idle", null, null]);
});
