import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";

const { sessionMenuView, moveMenuView } = await import("../ui/menu.js");
const tk = tokens(true);

test("a menu row has no hover style of its own: the pointer coming onto it moves the one lit row there, so pointer and keyboard never light two rows at once", () => {
  const over = [];
  reset();
  sessionMenuView({ handle: null, at: "rename", items: ["rename", "move"] }, tk, "en", { over: (name) => over.push(name), pick() {}, press() {}, move() {}, keys() {} });
  assert.ok(!state.calls.some(([m]) => m === "hover"), "no hover style");
  assert.equal(state.calls.filter(([m, v]) => m === "bg" && v === tk.color.sel).length, 1, "one lit row");
  state.on["pb-menu-move"].on_hover(true, {});
  state.on["pb-menu-move"].on_hover(false, {});
  assert.deepEqual(over, ["move"], "only coming onto a row moves the light");
  reset();
  const rows = [{ kind: "world", key: "w", hue: 1, name: "W" }, { kind: "project", id: "p", name: "P", checked: false }];
  const moved = [];
  moveMenuView(rows, { handle: null, at: "back" }, tk, "en", { over: (i) => moved.push(i), back() {}, pick() {}, keys() {} });
  assert.ok(!state.calls.some(([m]) => m === "hover"), "the move list has none either");
  state.on["pb-move-p-p"].on_hover(true, {});
  assert.deepEqual(moved, [1]);
});
