import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";

const { default: Tabs } = await import("../main.js");
const visit = (node, predicate) => {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(value => visit(value, predicate));
  return [...(predicate(node) ? [node] : []), ...visit(node.c, predicate)];
};
const has = (method, value) => node => node.c?.some(call => call[0] === method && call[1] === value);
const drawn = () => {
  const view = Object.assign(Object.create(Tabs.prototype), { start: 0, widths: {}, strip: 0, offset: 0, panels: {} });
  return tree(view.render());
};
beforeEach(() => resetHost({
  spaces: [{ id: "sp1", active: true, tabs: [{ id: "t1", name: "Original", active: true, status: "working" }] }],
  panes: [{ pane: "p1", tab: "t1", mod: "patchbay-code", terminal: null }],
  shared: { "patchbay.ui": { color: { unread: "C.unread" } }, "patchbay.code.tabs": { p1: { name: "UserService", icon: "code.svg", tone: "unread" } } },
}));

test("a registered code pane draws its display name and tinted icon with no session signal", () => {
  const tab = visit(drawn(), has("id", "tab-t1"))[0];
  assert.equal(visit(tab, has("child", "UserService")).length, 1);
  const file = visit(tab, node => node.k === "svg" && node.a[0] === "code.svg");
  assert.equal(file.length, 1);
  assert.ok(has("text_color", "C.unread")(file[0]));
  assert.equal(visit(tab, node => node.k === "svg" && node.a[0] === "mods/patchbay/icons/arc.svg").length, 0);
});

test("without a registry entry the mod tab retains its original name and session signal", () => {
  state.shared["patchbay.code.tabs"] = {};
  const tab = visit(drawn(), has("id", "tab-t1"))[0];
  assert.equal(visit(tab, has("child", "Original")).length, 1);
  assert.equal(visit(tab, node => node.k === "svg" && node.a[0] === "code.svg").length, 0);
  assert.equal(visit(tab, node => node.k === "svg" && node.a[0] === "mods/patchbay/icons/arc.svg").length, 1);
});
