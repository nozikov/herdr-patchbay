import { test } from "node:test";
import assert from "node:assert/strict";
import { state, files, nodeOf } from "./helpers.mjs";
import { layoutNode, workViewActive } from "../lib.js";
import { div, h_flex } from "./stubs/ui.mjs";

test("with state.record set, a stand-in element keeps { kind, args, id, calls }, each call as [method, args] with elements unwrapped; without it, only its id", () => {
  state.record = true;
  const inner = h_flex();
  const outer = div().id("box").child(inner).on_click(() => {});
  state.record = false;
  const node = nodeOf(outer);
  assert.deepEqual([node.kind, node.args, node.id], ["div", [], "box"]);
  assert.deepEqual(node.calls.map(([m]) => m), ["id", "child", "on_click"]);
  assert.equal(node.calls[1][1][0], nodeOf(inner), "an element argument is kept as its node");
  const unrecorded = nodeOf(div().id("quiet"));
  assert.deepEqual([unrecorded.id, unrecorded.calls], ["quiet", []]);
});

test("Esc with the keyboard here: back to the pane on the left, the panel closes; other keys pass", () => {
  state.keyDown = []; state.runs = [];
  files(null, null, null).render({});
  assert.equal(state.keyDown.length, 1, "one key handler, on the root");
  let stopped = 0;
  const cx = { stop_propagation: () => { stopped++; } };
  state.keyDown[0]({ keystroke: "enter", key: "enter" }, cx);
  state.keyDown[0]({ keystroke: "cmd-escape", key: "escape" }, cx);
  assert.deepEqual(state.runs, []);
  assert.equal(stopped, 0);
  state.keyDown[0]({ keystroke: "escape", key: "escape" }, cx);
  assert.deepEqual(state.runs, [["pane.go", { direction: "left" }], ["layout.hide", { id: "panel" }]]);
  assert.equal(stopped, 1);
});

const workViewShowing = (active) => ({ id: "root", children: [{ id: "work-view", type: "stack", active, children: [{ id: "main" }, { id: "chat" }] }, { id: "panel" }] });

test("Esc while the chat shows (work-view active: chat): the panel closes and the chat's box gets the keyboard", () => {
  const cx = { stop_propagation() {} };
  state.layout = workViewShowing("chat"); state.keyDown = []; state.runs = [];
  files(null, null, null).render({});
  state.keyDown[0]({ keystroke: "escape", key: "escape" }, cx);
  assert.deepEqual(state.runs, [["layout.hide", { id: "panel" }], ["patchbay-chat.focus", undefined]]);
  state.layout = null;
});

test("Esc while the terminals show (work-view active: main): the panel closes and the pane on the left gets the keyboard", () => {
  const cx = { stop_propagation() {} };
  state.layout = workViewShowing("main"); state.keyDown = []; state.runs = [];
  assert.equal(workViewActive(layoutNode(state.layout, "work-view")), "main", "the layout shows the terminals, not no work-view at all");
  files(null, null, null).render({});
  state.keyDown[0]({ keystroke: "escape", key: "escape" }, cx);
  assert.deepEqual(state.runs, [["pane.go", { direction: "left" }], ["layout.hide", { id: "panel" }]]);
  state.layout = null;
});
