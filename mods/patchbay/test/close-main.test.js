import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, InputState } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { SECTIONS } = await import("../ui/settings.js");

const NOW = Date.UTC(2026, 10, 15, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
beforeEach(() => {
  resetHost();
  H.props = { overlay: "ov7" };
});

const made = (role, fields = {}) => Object.assign(Object.create(Patchbay.prototype), { role }, fields);
const releasing = () => ({ released: 0, release() { this.released++; } });
const nothing = () => { assert.deepEqual(H.shared, {}); assert.deepEqual(H.closed, []); assert.deepEqual(H.runs, []); };

test("new: NEW_CLOSED {id}, every input released", () => {
  const inputs = Object.fromEntries(["name", "task", "branch", "from", "first"].map((k) => [k, InputState.new()]));
  made("new", { ns: { inputs } }).close();
  assert.deepEqual(H.shared["patchbay.new.closed"], { id: "ov7" });
  assert.equal(Object.keys(inputs).length, 5);
  for (const s of Object.values(inputs)) assert.equal(s.released, 1);
});

test("ideas: IDEAS_CLOSED, input, note and scroll released", () => {
  const iw = { input: InputState.new(), note: releasing(), scroll: releasing() };
  made("ideas", { iw }).close();
  assert.deepEqual(H.shared["patchbay.ideas.closed"], { id: "ov7" });
  assert.equal(iw.input.released, 1);
  assert.equal(iw.note.released, 1);
  assert.equal(iw.scroll.released, 1);
});

test("settings: SETTINGS_CLOSED, so the keys copy knows it is gone; each section's leave({closing: true}); states released two levels down (state.x and state.inputs.x)", () => {
  const left = [];
  const withLeave = SECTIONS.filter((s) => typeof s.leave === "function");
  assert.ok(withLeave.length > 0);
  const originals = withLeave.map((s) => s.leave);
  withLeave.forEach((s) => { s.leave = (ctx, opts) => { left.push([s.id, ctx.state, opts]); }; });
  try {
    const input = InputState.new(), inner = InputState.new();
    const states = Object.fromEntries(SECTIONS.map((s) => [s.id, {}]));
    states[withLeave[0].id] = { x: input, inputs: { y: inner } };
    made("settings", { st: { states } }).close();
    assert.deepEqual(H.shared["patchbay.settings.closed"], { id: "ov7" });
    assert.equal(left.length, withLeave.length);
    assert.deepEqual(left.find(([id]) => id === withLeave[0].id), [withLeave[0].id, states[withLeave[0].id], { closing: true }]);
    assert.ok(left.every(([, , opts]) => opts.closing === true));
    assert.equal(input.released, 1);
    assert.equal(inner.released, 1);
  } finally { withLeave.forEach((s, i) => { s.leave = originals[i]; }); }
});

test("tasks: TASKS_SEEN {at, id}, so the keys copy marks the board seen (tasksTick) and knows the window is gone", () => {
  made("tasks").close();
  assert.deepEqual(H.shared["patchbay.tasks.seen"], { at: NOW, id: "ov7" });
});

test("finish: opened from the worktree list, its close asks for the list again (WT_REQ, opened by the sidebar), so the list comes back; from a session, nothing", () => {
  made("finish", { fw: { from: "p1" } }).close();
  assert.deepEqual(H.shared["patchbay.worktrees.request"], { projectId: "p1", at: NOW });
  resetHost();
  made("finish", { fw: { from: null } }).close();
  nothing();
});

test("child: its reads stop with it: closed set, the timer cancelled", () => {
  let cancelled = 0;
  const cw = { closed: false };
  made("child", { cw, cwTimer: { cancel() { cancelled++; } } }).close();
  assert.equal(cw.closed, true);
  assert.equal(cancelled, 1);
  nothing();
});

test("sidebar: the rename field released", () => {
  const state = InputState.new();
  made("sidebar", { editing: { state } }).close();
  assert.equal(state.released, 1);
  nothing();
});

test("brand, worktrees, menu, keys: nothing shared, nothing closed", () => {
  for (const role of ["brand", "worktrees", "menu", "keys"]) {
    resetHost();
    H.props = { overlay: "ov7" };
    made(role, { fw: { from: "p" }, mn: {}, iw: { input: releasing() } }).close();
    nothing();
  }
});
