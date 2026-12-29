import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, state, reset } from "./stubs/ui.mjs";
import { isHeld } from "../lib/hold.js";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

const cx = { notify() {}, spawn: (f) => f(cx), sleep: () => new Promise(() => {}), timer: { every: () => ({ cancel() { cx.cancelled++; } }), after() {} }, cancelled: 0 };
const kills = () => H.runs.filter(([n]) => n === "terminal.kill");
const sessionS1InT1OfTabTb1 = () => ({ address: "t1", state: "live", parent: null, labels: { "revive.session": "s1", "herdr.tab": "tb1", "herdr.space": "sp1" }, program: { key: "claude", agent: true }, foreground: { argv: ["claude"], pid: 1, cwd: "/w" } });
const tablessT9StartedByS1 = () => ({ address: "t9", state: "live", parent: "t1", name: "probe-oc", program: { name: "OpenCode" }, labels: {} });
const t5OfAnotherSession = () => ({ address: "t5", state: "live", parent: "t2", labels: {} });
const TERMS = () => [sessionS1InT1OfTabTb1(), tablessT9StartedByS1(), t5OfAnotherSession()];

function sidebar() {
  const s = Object.create(Patchbay.prototype);
  Object.assign(s, { role: "sidebar", config: parseConfig("{}", "/h"), store: { version: 1, records: {} }, logs: new Map(), pids: {}, published: {} });
  s.live = s.snapshot();
  return s;
}

function windowCopy(child, session = { id: "s1", name: "Читальные залы: API", tab: "tb1", address: "t1" }) {
  H.props = { role: "child", overlay: "ov-child", lang: "ru", session, child };
  const w = Object.create(Patchbay.prototype);
  w.role = "child";
  w.initChild(cx);
  return w;
}

beforeEach(() => {
  reset();
  cx.cancelled = 0;
  resetHost({ terminals: TERMS(), spaces: [{ id: "sp1", name: "x", active: true, tabs: [{ id: "tb1", active: true }] }] });
});

test("the mark folds and unfolds a session's children without opening it; folded at start", () => {
  const s = sidebar();
  s.openChildren = new Set();
  s.toggleChildren("s1", cx);
  assert.deepEqual([...s.openChildren], ["s1"]);
  s.toggleChildren("s1", cx);
  assert.deepEqual([...s.openChildren], []);
  assert.equal(H.runs.length, 0);
});

test("a terminal child's menu: Show and Close terminal, with the session's id going through the menu copy", () => {
  const s = sidebar();
  s.menu({ kind: "child", id: "t9", sessionId: "s1" });
  const spec = H.opened.at(-1);
  assert.deepEqual(spec.props.items, ["showChild", "-", "closeChild"]);
  assert.equal(spec.props.kind, "child"); assert.equal(spec.props.id, "t9"); assert.equal(spec.props.sessionId, "s1");
  H.props = { ...spec.props, overlay: "ov-menu" };
  const m = Object.create(Patchbay.prototype);
  m.initMenu({ ...cx, focus_handle: () => ({ focus() {} }) });
  m.menuChoose("closeChild");
  const act = H.shared["patchbay.menu.act"];
  assert.equal(act.name, "closeChild"); assert.equal(act.id, "t9"); assert.equal(act.sessionId, "s1");
});

test("Close terminal in the menu kills only that live child of the session's terminal", () => {
  const s = sidebar();
  s.menuAct({ name: "closeChild", id: "t9", sessionId: "s1" }, cx);
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t9" }]]);
  for (const [id, which] of [["t1", "the session's own terminal"], ["t5", "another session's child"], ["t4", "a terminal gone"]]) {
    s.menuAct({ name: "closeChild", id, sessionId: "s1" }, cx);
    assert.equal(kills().length, 1, which);
  }
  s.menuAct({ name: "closeChild", id: "t9", sessionId: "nope" }, cx);
  assert.equal(kills().length, 1);
  assert.equal(H.runs.some(([n]) => n === "tab.close"), false);
});

test("a shell row's menu: Close terminal; it closes the shell's tab, and nothing once an agent runs there or it is gone", () => {
  H.terminals = [...TERMS(), { address: "t7", state: "live", parent: null, labels: { "herdr.tab": "tb7", "herdr.space": "sp1" }, program: { key: "zsh", shell: true }, foreground: { argv: ["-zsh"], pid: 7, cwd: "/w" } }];
  const s = sidebar();
  s.menu({ kind: "shell", id: "t7" });
  const spec = H.opened.at(-1);
  assert.deepEqual(spec.props.items, ["closeShell"]);
  assert.equal(spec.props.kind, "shell"); assert.equal(spec.props.id, "t7");
  H.props = { ...spec.props, lang: "ru", overlay: "ov-menu" };
  const m = Object.create(Patchbay.prototype);
  m.initMenu({ ...cx, focus_handle: () => ({ focus() {} }) });
  m.renderMenu();
  assert.ok(state.texts.includes("Закрыть терминал"));
  m.menuChoose("closeShell");
  const act = H.shared["patchbay.menu.act"];
  assert.deepEqual([act.name, act.kind, act.id], ["closeShell", "shell", "t7"]);
  s.menuAct(act, cx);
  assert.deepEqual(H.runs, [["tab.close", { id: "tb7", confirmed: true }]]);
  for (const [id, which] of [["t1", "a session's terminal"], ["t9", "a session's child"], ["gone", "no terminal"]]) {
    s.menuAct({ name: "closeShell", id }, cx);
    assert.equal(H.runs.length, 1, which);
  }
  H.terminals = H.terminals.map((x) => (x.address === "t7" ? { ...x, program: { key: "claude", agent: true }, foreground: { argv: ["claude"], pid: 8 } } : x));
  s.menuAct({ name: "closeShell", id: "t7" }, cx);
  assert.equal(H.runs.length, 1, "an agent started there since the menu opened");
});

test("a click on a terminal child shows it through Herdr itself (its tab or a peek, live and typed into), with no window of ours; only a task, which has no terminal, gets the look, with its own log next to the session's", () => {
  const s = sidebar();
  const before = H.opened.length, ran = H.runs.length;
  s.openChild("s1", "t9");
  assert.equal(H.opened.length, before, "a terminal: Herdr's own look, no window of ours");
  assert.ok(H.runs.length > ran && H.runs.slice(ran).every(([n]) => ["tab.select", "pane.focus", "agent.focus", "terminal.peek"].includes(n)));
  const logWhoseFactsHoldATaskChild = { agent: "claude", path: "/h/.claude/projects/p/s1.jsonl", facts: { id: "s1", agent: "claude", cwd: "/w", title: "T", turns: 1,
    tasks: [{ id: "toolu_1", name: "Check", type: "", task: "Read the spec", agentId: "a77", startedAt: 1 }] } };
  s.logs.set("s1", logWhoseFactsHoldATaskChild);
  s.openChild("s1", "toolu_1");
  const q = H.opened.at(-1).props;
  assert.equal(q.role, "child");
  assert.deepEqual(q.session, { id: "s1", name: q.session.name, tab: "tb1", address: "t1" });
  assert.deepEqual([q.child.kind, q.child.task, q.child.log, q.child.address], ["task", "Read the spec", "/h/.claude/projects/p/s1/subagents/agent-a77.jsonl", null]);
  s.openChild("s1", "nothing");
  assert.equal(H.opened.length, before + 1);
});

test("the look at a terminal: its last screen lines; Close terminal kills it alone; Go shows it; the timer stops on close", async () => {
  H.hcResult = { code: 0, stdout: "line one\n  ┃\n\nline two   \n\n", stderr: "" };
  const w = windowCopy({ id: "t9", kind: "terminal", name: "probe-oc", state: "idle", what: "OpenCode", address: "t9", task: null, log: null });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(H.hcs[0], ["read", "t9"]);
  assert.deepEqual(w.cw.steps.map((s) => s.text), ["line one", "line two"]);
  w.renderChild();
  assert.ok(state.texts.includes("Закрыть терминал")); assert.ok(state.texts.includes("Перейти в терминал"));
  assert.ok(!state.texts.includes("Задание"), "no task known: no task block");
  w.childStop();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t9" }]]);
  assert.deepEqual(H.closed, ["ov-child"]);
  w.childOpen();
  assert.deepEqual(H.runs.at(-1), ["terminal.peek", { terminal: "t9" }], "no tab, no agent: a peek");
  H.agents = [{ address: "t9", tab: "tb1", status: "working" }];
  w.childOpen();
  assert.deepEqual(H.runs.at(-1), ["agent.focus", { terminal: "t9" }], "an agent without a tab of its own: its focus");
  w.close();
  assert.equal(cx.cancelled, 1); assert.equal(w.cw.closed, true);
});

test("the look's Close terminal never ends the session's own terminal or a terminal that is no longer its child, and never a tab", () => {
  const own = windowCopy({ id: "t1", kind: "terminal", name: "x", state: "idle", address: "t1" });
  own.childStop();
  const other = windowCopy({ id: "t5", kind: "terminal", name: "x", state: "idle", address: "t5" });
  other.childStop();
  assert.equal(kills().length, 0);
  assert.deepEqual(H.runs, []);
  other.renderChild();
  assert.ok(!state.texts.includes("Закрыть терминал"));
});

function lookWith(child, c, before = () => {}) {
  H.props = { role: "child", overlay: "ov-child", lang: "ru", session: { id: "s1", name: "S", tab: "tb1", address: "t1" }, child };
  const w = Object.create(Patchbay.prototype);
  w.role = "child";
  before(w);
  w.initChild(c);
  return w;
}
const PROBE = { id: "t9", kind: "terminal", name: "probe-oc", state: "idle", address: "t9" };

test("a terminal that is gone closes its look, marked closed first, since the close ends this copy: no read and no redraw follow", async () => {
  H.terminals = TERMS().filter((x) => x.address !== "t9");
  let closedAtClose = null, notified = 0;
  const c = { ...cx, notify() { notified++; }, spawn: (f) => f(c) };
  const w = lookWith(PROBE, c, (v) => {
    H.closed.push = function (id) { closedAtClose = v.cw.closed; return Array.prototype.push.call(this, id); };
  });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([...H.closed], ["ov-child"]); assert.equal(H.hcs.length, 0);
  assert.equal(closedAtClose, true);
  assert.equal(notified, 0);
  await w.childRead(c);
  assert.deepEqual([H.closed.length, notified], [1, 0]);
});

test("the look reads one at a time: a tick while a read is in flight reads nothing", { timeout: 5000 }, async () => {
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  const w = lookWith(PROBE, cx);
  await w.childRead(cx);
  await w.childRead(cx);
  assert.equal(H.hcs.length, 1);
  answer({ code: 0, stdout: "x\n", stderr: "" });
  await new Promise((r) => setImmediate(r));
  assert.equal(isHeld(w.cw, "read"), false);
  H.hcResult = { code: 0, stdout: "y\n", stderr: "" };
  await w.childRead(cx);
  assert.equal(H.hcs.length, 2);
});

test("a read that outlasts CHILD_READ_TIMEOUT_MS is given up, so the next tick reads again", async () => {
  H.hcResult = () => new Promise(() => {});
  const asked = [];
  const quick = { ...cx, sleep: (ms) => { asked.push(ms); return Promise.resolve(); }, spawn: (f) => f(quick) };
  const w = lookWith(PROBE, quick);
  await new Promise((r) => setImmediate(r));
  assert.equal(isHeld(w.cw, "read"), false);
  await w.childRead(quick);
  assert.equal(H.hcs.length, 2);
  assert.deepEqual(asked, [5000, 5000]);
});

test("the look at a task: its task and last steps from its own log; Open the session shows its tab and hands over the seen mark", async () => {
  const log = '{"type":"assistant","isSidechain":true,"timestamp":"2026-11-12T10:00:01Z","message":{"content":[{"type":"tool_use","id":"u1","name":"Read","input":{"file_path":"/x/spec.md"}}]}}\n';
  const answer = (command) => {
    if (command === "stat") return { code: 0, stdout: `${log.length}\n`, stderr: "" };
    if (command === "sh") return { code: 0, stdout: log, stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
  H.exec = async (command) => answer(command);
  const w = windowCopy({ id: "toolu_1", kind: "task", name: "Check", state: "working", what: null, address: null, task: "Read the spec", log: "/l/agent-a77.jsonl" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.cw.steps.map((s) => s.text), ["Читает spec.md"]);
  assert.ok(H.execs.some(([c, a]) => c === "sh" && a.includes("/l/agent-a77.jsonl")));
  w.renderChild();
  assert.ok(state.texts.includes("Задание")); assert.ok(state.texts.includes("Открыть сессию"));
  assert.ok(!state.texts.includes("Закрыть терминал"));
  w.childOpen();
  assert.deepEqual(H.runs, [["tab.select", { id: "tb1" }]]);
  assert.deepEqual(kills(), []);
});
