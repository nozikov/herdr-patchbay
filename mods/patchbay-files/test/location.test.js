import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./helpers.mjs";

const { location, key } = await import("../io.js");

beforeEach(reset);

const REGISTRY = "patchbay.code.tabs";
const inSpace = (folder) => { state.spaces = [{ active: true, id: "sp", folder }]; };

test("a focused patchbay-code pane matched by its pane key returns the entry's root and file, not the space's folder", () => {
  inSpace("/main");
  state.focused = { pane: "p1", tab: "t1", terminal: null, cwd: null };
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code", terminal: null, cwd: null }];
  state.shared[REGISTRY] = { p1: { path: "/wt/feat/src/A.java", root: "/wt/feat", on: null, space: "sp", tab: "t1" } };
  assert.deepEqual(location(), { cwd: "/wt/feat", on: null, space: "sp", file: "/wt/feat/src/A.java" });
});

test("a code pane still keyed by its props token is matched by its tab in the focused space", () => {
  inSpace("/main");
  state.focused = { pane: "p1", tab: "t1", terminal: null, cwd: null };
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code", terminal: null, cwd: null }];
  state.shared[REGISTRY] = { token: { path: "/wt/feat/B.java", root: "/wt/feat", on: "box", space: "sp", tab: "t1" } };
  assert.deepEqual(location(), { cwd: "/wt/feat", on: "box", space: "sp", file: "/wt/feat/B.java" });
});

test("focusing an agent pane returns the agent's cwd without a file", () => {
  inSpace("/main");
  state.focused = { pane: "p2", tab: "t2", terminal: "a", cwd: "/agent" };
  state.panes = [{ pane: "p2", tab: "t2", terminal: "a", cwd: "/agent" }];
  state.shared[REGISTRY] = { p1: { path: "/wt/feat/A.java", root: "/wt/feat", on: null, space: "sp", tab: "t1" } };
  assert.deepEqual(location(), { cwd: "/agent", on: null, space: "sp" });
});

test("the context key follows the code tab's root, not its file: two files in one worktree share a key", () => {
  inSpace("/main");
  const registry = { p1: { path: "/wt/feat/src/A.java", root: "/wt/feat", on: null, space: "sp", tab: "t1" },
    p2: { path: "/wt/feat/src/B.java", root: "/wt/feat", on: null, space: "sp", tab: "t2" } };
  state.shared[REGISTRY] = registry;
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code", terminal: null }];
  state.focused = { pane: "p1", tab: "t1", terminal: null };
  const a = key();
  state.panes = [{ pane: "p2", tab: "t2", mod: "patchbay-code", terminal: null }];
  state.focused = { pane: "p2", tab: "t2", terminal: null };
  assert.equal(key(), a);
  assert.equal(a, '{"cwd":"/wt/feat","on":null,"space":"sp"}');
});
