import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";

const { default: Notices, receive } = await import("../main.js");

const LIVE = "patchbay.notices.live";
const AGENTS = [{ address: "t1", tab: "tab1", tab_name: "Tab", status: "blocked" }];
const TOAST = { title: "Claude needs you", level: "warning", action: { name: "agent.focus", args: { terminal: "t1" } } };

function host(over = {}) {
  resetHost({ agents: AGENTS, settings: { zoom: 1 }, ...over });
  globalThis.window = { viewport_size: () => ({ width: 1728, height: 1000 }) };
}

function copy(p) {
  state.props = p;
  const v = Object.create(Notices.prototype);
  const timers = [];
  v.init(p, { timer: { every: (ms, fn) => timers.push([ms, fn]) } });
  return { v, timers };
}

const ids = (t, out = []) => {
  if (Array.isArray(t)) { t.forEach((x) => ids(x, out)); return out; }
  if (!t || typeof t !== "object" || !t.c) return out;
  for (const [m, ...args] of t.c) { if (m === "id") out.push(args[0]); args.forEach((a) => ids(a, out)); }
  t.a?.forEach((a) => ids(a, out));
  return out;
};

test("a toast Herdr hands over closes at once and goes to the stack window at the top right", () => {
  host();
  const { v } = copy({ ...TOAST, overlay: "o7" });
  assert.deepEqual(state.closed, ["o7"]);
  assert.equal(state.overlays.length, 1);
  assert.deepEqual(state.overlays[0].at, { x: 1728 - 380 - 56, y: 88 });
  assert.equal(state.overlays[0].kind, "window");
  assert.equal(state.overlays[0].frame, "none");
  assert.equal(state.shared[LIVE].list.length, 1);
  assert.equal(state.shared[LIVE].list[0].kind, "waiting");
  assert.deepEqual(ids(tree(v.render())), []);
});

test("a second toast joins the open stack window instead of opening another", () => {
  host();
  copy({ ...TOAST, overlay: "o1" });
  copy({ title: "Theme failed", level: "error", overlay: "o2" });
  assert.equal(state.overlays.length, 1);
  assert.equal(state.shared[LIVE].list.length, 2);
});

test("a toast whose filing throws is still closed, never left at the bottom", () => {
  host();
  state.shared["patchbay.tabs"] = { get tabs() { throw new Error("broken"); } };
  assert.throws(() => copy({ ...TOAST, overlay: "o9" }));
  assert.deepEqual(state.closed, ["o9"]);
});

test("the stack window drops cards past their clock, waits while the pointer is on it, and closes when empty", () => {
  host();
  receive({ title: "Build finished", level: "info", timeout: 1000 }, Date.now() - 5000);
  const stack = state.shared[LIVE].stack;
  const { v, timers } = copy({ view: "stack", overlay: stack });
  v.hovered = true;
  timers[0][1]();
  assert.equal(state.shared[LIVE].list.length, 1);
  v.hovered = false;
  timers[0][1]();
  assert.equal(state.shared[LIVE].list.length, 0);
  assert.equal(state.shared[LIVE].stack, null);
  assert.ok(state.closed.includes(stack));
});

test("the cross closes one card without going to the agent; a click on the card goes there and closes it", () => {
  host();
  receive(TOAST);
  receive({ title: "Other", level: "info" });
  const { v } = copy({ view: "stack", overlay: state.shared[LIVE].stack });
  const h = v.stackHandlers();
  const [first, second] = state.shared[LIVE].list;
  h.close(first, { stop_propagation() {} });
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.shared[LIVE].list.map((n) => n.id), [second.id]);
  receive(TOAST);
  const waiting = state.shared[LIVE].list.find((n) => n.kind === "waiting");
  v.stackHandlers().go(waiting);
  assert.deepEqual(state.runs, [["agent.focus", { terminal: "t1" }]]);
  assert.ok(!state.shared[LIVE].list.some((n) => n.id === waiting.id));
});

test("the stack draws a card per notice and «close all» under two or more", () => {
  host();
  receive(TOAST);
  receive({ title: "Other", level: "info" });
  const { v } = copy({ view: "stack", overlay: "s" });
  const found = ids(tree(v.render()));
  assert.ok(found.includes("pb-notices"));
  assert.ok(found.includes("pb-notice-close-all"));
  assert.equal(found.filter((id) => /^pb-notice-x-/.test(id)).length, 2);
});

test("a card going away opens the stack window again at its new size, so no empty frame is left over the terminal", () => {
  host();
  receive(TOAST);
  receive({ title: "Other", level: "info" });
  const before = state.shared[LIVE].stack;
  const { v } = copy({ view: "stack", overlay: before });
  v.stackHandlers().close(state.shared[LIVE].list[0], { stop_propagation() {} });
  assert.ok(state.closed.includes(before));
  assert.notEqual(state.shared[LIVE].stack, before);
  assert.equal(state.overlays.at(-1).props.view, "stack");
});

test("a stack window Herdr closes by itself (a layout switch) is forgotten, so the next notice opens a new one", async () => {
  host();
  receive(TOAST);
  const stack = state.shared[LIVE].stack;
  const { v } = copy({ view: "stack", overlay: stack });
  await v.close();
  assert.equal(state.shared[LIVE].stack, null);
  assert.equal(state.shared[LIVE].list.length, 1);
  receive({ title: "Other", level: "info" });
  assert.equal(state.overlays.filter((o) => o.props?.view === "stack").length, 2);
});

test("an old stack window closing after its replacement opened leaves the replacement alone", async () => {
  host();
  receive(TOAST);
  const { v } = copy({ view: "stack", overlay: "old" });
  await v.close();
  assert.notEqual(state.shared[LIVE].stack, null);
});


test("one question of a session is told once, however many turns end while it is open, also after its card was closed", () => {
  host({ agents: [{ ...AGENTS[0], status: "done" }] });
  const ended = () => copy({ ...TOAST, title: "Claude finished", overlay: "o1" });
  const asks = (key) => { state.shared["patchbay.tabs"] = { tabs: { tab1: { name: "Topic", asked: { key, text: "CSV?" } } } }; };
  const list = () => state.shared[LIVE].list.map((n) => [n.kind, n.count]);
  asks("fw/q1/5"); ended(); ended();
  assert.deepEqual(list(), [["waiting", 1]]);
  state.shared[LIVE] = { ...state.shared[LIVE], list: [] };
  ended();
  assert.deepEqual(list(), []);
  asks("fw/q2/9"); ended();
  assert.deepEqual(list(), [["waiting", 1]]);
});

test("a session that did not open offers Try again under the words; a press runs its command", () => {
  host({ agents: [] });
  copy({ title: "Coordinator did not open", body: "The conversation is safe", level: "error", action: { name: "patchbay.update-retry" } });
  state.props = { view: "stack", overlay: state.shared[LIVE].stack };
  const v = Object.create(Notices.prototype);
  v.init(null, { timer: { every() {} } });
  assert.match(JSON.stringify(tree(v.render()), (_key, part) => (typeof part === "function" ? undefined : part)), /Try again/);
  v.stackHandlers().go(state.shared[LIVE].list[0]);
  assert.equal(state.runs.at(-1)[0], "patchbay.update-retry");
});
