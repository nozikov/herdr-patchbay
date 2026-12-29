import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";
import { say } from "../phrases.js";
import { SHELL_WAIT, BACK_WAIT } from "../restart.js";
import { Conversation } from "../conversation.js";

const screen = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const RESTARTING = "patchbay.chat.restarting";
const PICK = { model: "opus[1m]", effort: "low" };
const SESSION = "0a1b2c3d-0000-4000-8000-000000000001";

beforeEach(() => {
  Object.assign(state, { shared: {}, sets: [], hc: null, agents: [{ address: "t1", status: "idle", tab: "tab1", app: "claude" }] });
  mock.timers.enable({ apis: ["Date"], now: 1.8e12 });
});
afterEach(() => mock.timers.reset());

const agentT = () => ({ state: "live", argv: ["/bin/zsh", "-l"], status: { app: "claude-code", state: "idle" }, foreground: { argv: ["claude"], cwd: "/repo", pid: 10 } });
const shellT = () => ({ state: "live", argv: ["/bin/zsh", "-l"], status: null, foreground: { argv: ["/bin/zsh", "-l"], cwd: "/repo", pid: 9 } });
const backT = () => ({ state: "live", argv: ["/bin/zsh", "-l"], status: { app: "claude-code", state: "idle" }, foreground: { argv: ["claude", "--model", "opus[1m]", "--resume", SESSION], cwd: "/repo", pid: 11 } });
function hcScriptedByGets(states) {
  let i = 0, last = null;
  state.hc = async (args) => {
    if (args[0] === "get") { last = states[Math.min(i++, states.length - 1)]; return { code: 0, stdout: JSON.stringify(last) }; }
    if (args[0] === "read") return { code: 0, stdout: screen(last?.status ? "claude-empty" : "shell-empty") };
    return { code: 0, stdout: "" };
  };
}
function shownReadyToRestart(over = {}) {
  const c = chat({ addr: "t1", machine: null, phase: "ready", kind: "claude", t: agentT(), dflts: {}, noSwitch: new Set(), tail: { start: 0, path: `/logs/${SESSION}.jsonl` },
    box: { v: "hello", value() { return this.v; }, set_value(x) { this.v = x; }, set_rows() {}, focus() {} },
    files: [], sentAt: new Map(), goneAt: new Map(), subOpen: new Set(), subAct: new Map(), note: null, rs: null, fgSince: 0, restartSeen: 0,
    reqAt: 0, prunedAt: Date.now(), draftKey: null, drafts: { flush() {}, set() {}, clear() {} }, wakeUp() {}, ...over });
  c.status = () => "idle";
  return c;
}
function runner() {
  const tasks = [];
  return { tasks, notify() {}, spawn: (f) => { tasks.push(f); }, sleep: async (ms) => { mock.timers.tick(ms); }, timer: { after() {}, every() {} } };
}
const finish = (cx) => Promise.all(cx.tasks.map((f) => f(cx)));

test("a resumed OpenCode session shows its persisted model and effort despite an old last reply", () => {
  const c = shownReadyToRestart({ kind: "opencode", fgSince: Date.now() - 1000, conv: new Conversation("opencode"),
    t: { foreground: { argv: ["opencode"], pid: 10 } },
    dflts: { "|opencode": { models: [{ id: "p/qwen", name: "Qwen4 Max", efforts: ["low", "high"] }] } } });
  c.conv.feedOne({ kind: "line", off: 0, data: JSON.stringify({ type: "message", timestamp: "2026-01-01T00:00:00Z",
    message: { role: "model", model: "p/qwen", effort: "low" } }) });
  const run = c.running();
  assert.equal(run.row, "p/qwen");
  assert.equal(run.c.effort, "low");
  assert.match(c.pickWords(run.menu, run.row, run.c.effort), /Qwen4 Max/);
});

test("OpenCode changes model through its daemon without quitting the terminal", async () => {
  const c = shownReadyToRestart({ kind: "opencode", tail: { path: "/logs/ses_test1.jsonl" },
    t: { ...agentT(), foreground: { argv: ["opencode"], pid: 10 } },
    dflts: { "|opencode": { models: [{ id: "p/new", name: "new", efforts: ["high"] }] } }, conv: { meta: {} } });
  const calls = [], keys = [];
  c.daemonCall = async (_dm, action, params) => { calls.push([action, params]); return { ok: true }; };
  state.hc = async (args) => { keys.push(args); return { code: 0 }; };
  const cx = runner();
  c.restartWith({ model: "p/new", effort: "high" }, cx);
  await finish(cx);
  assert.deepEqual(calls, [["model", { thread: "ses_test1", model: "p/new", effort: "high" }]]);
  assert.deepEqual(keys, []);
  assert.equal(c.conv.meta.model, "p/new");
  assert.equal(c.conv.meta.effort, "high");
});

test("restartWith: not ready: a warning line, nothing restarted", () => {
  const c = shownReadyToRestart({ phase: "finding" });
  c.restartWith(PICK, runner());
  assert.equal(c.rs.warn, true);
  assert.equal(c.rs.text, say(c.tk.text, "restart.notReady"));
  assert.ok(!state.sets.some(([k]) => k === RESTARTING));
});

test("restartWith: refused while working: its reason, nothing restarted", () => {
  const c = shownReadyToRestart();
  c.status = () => "working";
  c.restartWith(PICK, runner());
  assert.equal(c.rs.text, say(c.tk.text, "restart.working"));
  assert.ok(!state.sets.some(([k]) => k === RESTARTING));
});

test("restartWith: a good pick holds the view, restarts, then lets go; mid-restart nothing is typed: the box keeps its words, a message typed once it began stays in the queue", async () => {
  hcScriptedByGets([agentT(), agentT(), shellT(), backT(), backT()]);
  const c = shownReadyToRestart();
  const delivered = [];
  c.deliver = (m) => delivered.push(m.id);
  const cx = runner();
  const t0 = Date.now();
  c.restartWith(PICK, cx);
  const typedOnceItBegan = { id: "q1", text: "wait", files: [], addr: "t1" };
  c.queues.set("t1", [typedOnceItBegan]);
  assert.equal(state.shared[RESTARTING].until - Date.now(), 40000);
  assert.ok(state.shared[RESTARTING].until - Date.now() > SHELL_WAIT + BACK_WAIT, "the hold outlasts the restart's own limits");
  assert.equal(c.rs.busy, true);
  c.sendBox(cx);
  assert.equal(c.box.value(), "hello", "the box's words were sent mid-restart");
  c.sendTick(cx);
  assert.deepEqual(delivered, [], "the queue's message was delivered mid-restart");
  await finish(cx);
  assert.equal(state.shared[RESTARTING].until, 0);
  assert.equal(c.rs.text, say(c.tk.text, "restart.done", { what: c.pickWords(c.running().menu, PICK.model, PICK.effort) }));
  assert.equal(state.shared["patchbay.chat.restart.debug"].ok, true);
  assert.ok(c.fgSince > t0, "a new process: the log's old model and effort no longer count");
});

test("restartWith: the agent never comes back: Open terminal stays", async () => {
  hcScriptedByGets([agentT(), shellT()]);
  const c = shownReadyToRestart();
  const cx = runner();
  c.restartWith(PICK, cx);
  await finish(cx);
  assert.equal(c.rs.text, say(c.tk.text, "restart.noStart", { why: "" }));
  assert.equal(c.rs.open, true);
  assert.equal(c.rs.until, 0);
});

test("running: the log's model without a time counts as older than the process, as a resume's log starts with the old model; until it writes, the arguments say", () => {
  const c = shownReadyToRestart({ fgSince: 5, t: { ...agentT(), foreground: { argv: ["claude", "--model", "opus"], pid: 10 } } });
  c.conv.meta = { model: "claude-haiku-5-5" };
  const run = c.running();
  assert.ok(run);
  assert.notEqual(run.c.model, "claude-haiku-5-5");
  assert.match(String(run.c.model), /opus/);
  c.conv.meta = { model: "claude-haiku-5-5", at: 5 };
  assert.equal(c.running().c.model, "claude-haiku-5-5", "written by the process in front now: it counts");
});

test("restartWith: another agent's restart hold posted meanwhile is left alone when this one ends", async () => {
  hcScriptedByGets([agentT(), agentT(), shellT(), backT(), backT()]);
  const c = shownReadyToRestart();
  const cx = runner();
  c.restartWith(PICK, cx);
  const other = { addr: "t9", tab: "tab9", until: Date.now() + 40000 };
  state.shared[RESTARTING] = other;
  await finish(cx);
  assert.deepEqual(state.shared[RESTARTING], other);
});

test("restartWith: the menu posts only a change, so only that the menu offers the pick is checked: what runs may have changed since", async () => {
  const c = shownReadyToRestart();
  c.restartWith({ model: "no-such-model", effort: null }, runner());
  assert.equal(c.rs, null);
  assert.ok(!state.sets.some(([k]) => k === RESTARTING));
  hcScriptedByGets([agentT(), agentT(), shellT(), backT(), backT()]);
  c.t.foreground.argv = ["claude", "--model", "opus[1m]"];
  const run = c.running();
  const cx = runner();
  c.restartWith({ model: run.row, effort: run.c.effort ?? null }, cx);
  assert.ok(state.sets.some(([k]) => k === RESTARTING), "the pick of what runs now still restarts");
  await finish(cx);
});

test("loadDefaults: an agent's own settings are read once per machine and kind", () => {
  const c = shownReadyToRestart();
  const cx = runner();
  c.loadDefaults("claude", cx);
  c.loadDefaults("claude", cx);
  assert.equal(cx.tasks.length, 1);
  c.dfltsAt["|claude"] = 0;
  c.loadDefaults("claude", cx);
  assert.equal(cx.tasks.length, 2);
  c.machine = "vps";
  c.loadDefaults("claude", cx);
  assert.equal(cx.tasks.length, 3);
  assert.deepEqual(Object.keys(c.dflts).sort(), ["vps|claude", "|claude"].sort());
});

function switchableChat(result, over = {}) {
  const seen = { picks: [] };
  const c = shownReadyToRestart({ conv: { meta: { model: "claude-opus-5-6", effort: "high", at: 1 } }, ...over });
  state.hc = async (args) => {
    if (args[0] === "read") return { code: 0, stdout: result.screens?.shift() ?? result.screen };
    seen.picks.push(args);
    return { code: 0, stdout: "" };
  };
  return { c, seen };
}
const claudeSays = (words) => screen("claude-model-saved").replace("and saved as your default for new sessions", words);

test("restartWith: Claude switches in place: the queue is held meanwhile, no restart hold is posted, and the shown model follows", async () => {
  const { c, seen } = switchableChat({ screens: [screen("claude-empty"), screen("claude-model-list"), screen("claude-model-list"), screen("claude-model-list"),
    screen("claude-model-list"), screen("claude-model-list"), screen("claude-model-list")], screen: claudeSays("for this session only").replace("Sonnet 5.6", "Opus 5.6") });
  const cx = runner();
  c.restartWith({ model: "opus", effort: "low" }, cx);
  assert.equal(c.rs.busy, true);
  c.sendBox(cx);
  assert.equal(c.box.value(), "hello", "nothing is typed while the list is open");
  await finish(cx);
  assert.equal(c.rs.text, say(c.tk.text, "restart.switched", { what: c.pickWords(c.running().menu, "opus", "low") }));
  assert.deepEqual([c.running().row, c.running().c.effort], ["opus", "low"]);
  assert.ok(!state.sets.some(([k]) => k === RESTARTING));
  assert.deepEqual(seen.picks.at(-1), ["keys", "t1", "s"]);
});

test("restartWith: a switch that did not work says so and the menu offers a restart from then on", async () => {
  const { c } = switchableChat({ screen: screen("claude-empty") });
  assert.equal(c.switchesLive(), true);
  const cx = runner();
  c.restartWith({ model: "sonnet", effort: "low" }, cx);
  await finish(cx);
  assert.equal(c.rs.text, say(c.tk.text, "restart.notSwitched"));
  assert.equal(c.rs.open, true);
  assert.equal(c.switchesLive(), false);
  assert.equal(c.conv.meta.model, "claude-opus-5-6");
});

test("a failed key or a gone terminal is told, and the next change is not refused as busy", async () => {
  const { c } = switchableChat({ screen: screen("claude-empty") });
  state.hc = async (args) => (args[0] === "read" ? { code: 0, stdout: screen("claude-empty") } : { code: 1, stderr: "no terminal" });
  for (let i = 0; i < 2; i++) {
    const cx = runner();
    c.restartWith({ model: "sonnet", effort: "low" }, cx);
    await finish(cx);
    assert.equal(c.rs.text, say(c.tk.text, "restart.failed", { why: c.tk.text["restart.notTaken"] }));
  }
  c.restartSay("t1", "failed", { why: "`herdr.hc`: hc took longer than 30 s and was stopped" });
  assert.equal(c.rs.text, say(c.tk.text, "restart.failed", { why: c.tk.text.tooBusy }));
});
