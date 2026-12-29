import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, mount } from "./helpers.mjs";

const DEBUG = "patchbay.files.debug";
beforeEach(reset);

test("publishDebug keeps only tree visibility and writes only when it changes", async () => {
  const { f } = mount();
  f.publishDebug();
  assert.deepEqual(state.shared[DEBUG], { boot: f.boot, panelHidden: null, panelActive: null });
  f.publishDebug();
  assert.equal(state.sets.length, 1);
  const body = (b) => ({ id: "root", children: [{ id: "panel", hidden: true }, { id: "panel-body", ...b }] });
  state.layout = body({ active: "changes", children: [{ id: "files" }] });
  f.publishDebug();
  assert.equal(state.sets.length, 2);
  assert.deepEqual(state.shared[DEBUG], { boot: f.boot, panelHidden: true, panelActive: "changes" });
  state.layout = body({ children: [{ id: "files" }, { id: "changes" }] });
  f.publishDebug();
  assert.equal(state.shared[DEBUG].panelActive, "files");
  state.layout = body({});
  f.publishDebug();
  assert.equal(state.shared[DEBUG].panelActive, null);
  state.layout = { id: "root", children: [{ id: "panel", hidden: false }] };
  f.publishDebug();
  assert.deepEqual([state.shared[DEBUG].panelHidden, state.shared[DEBUG].panelActive], [false, null]);
});

test("Esc publishes the debug key", () => {
  const { f, cx } = mount();
  f.render(cx);
  const before = state.sets.length;
  state.keyDown[0]({ keystroke: "escape", key: "escape" }, cx);
  assert.equal(state.sets.length, before + 1);
  assert.equal(state.shared[DEBUG].panelHidden, null);
});
