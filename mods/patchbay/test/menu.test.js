import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { moveRows, rowsHeight, menuHeight, menuOrigin, canMove, MENU } from "../lib/menu.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "root", name: "Eastley", type: "code-product", folder: "~/IdeaProjects/Eastley" },
    { id: "backend", type: "code-product", folder: "~/IdeaProjects/Eastley/Eastley-backend" } ] },
  { id: "empty", name: "Empty", hue: 210, projects: [] },
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC" } ] } ] }), "/Users/a");

test("moveRows: config projects under their world's header, the current one checked; no Other", () => {
  assert.deepEqual(moveRows(CFG, "backend"), [
    { kind: "world", key: "fw", name: "Eastley", hue: 250 },
    { kind: "project", id: "root", name: "Eastley", checked: false },
    { kind: "project", id: "backend", name: "backend", checked: true },
    { kind: "world", key: "sh", name: "Ashdown", hue: 305 },
    { kind: "project", id: "patrons", name: "patrons", checked: false },
  ]);
  assert.ok(moveRows(CFG, null).every((r) => !r.checked));
  assert.deepEqual(moveRows(null, null), []);
});

test("heights: 28 rows, 24 world headers, 4 padding top and bottom; the Move to project list adds its back row and the line under it, capped at maxHeight (it scrolls past that)", () => {
  assert.equal(menuHeight(2), 2 * 28 + 2 * MENU.pad);
  assert.equal(rowsHeight(moveRows(CFG, null)), 2 * 24 + 4 * 28 + MENU.sep + 2 * MENU.pad);
  const many = Array.from({ length: 40 }, (_, i) => ({ kind: "project", id: `p${i}`, name: "x", checked: false }));
  assert.equal(rowsHeight(many), MENU.maxHeight);
});

test("menuOrigin: Move to project opens in the menu's own place, its top left corner found from a press on one of its rows; chosen by a key (no row): at the pointer", () => {
  assert.deepEqual(menuOrigin({ x: 104, y: 232 }, ["rename", "move"], "move"), { x: 100, y: 232 - 4 - 28 });
  assert.deepEqual(menuOrigin({ x: 104, y: 232 }, ["pin", "-", "rename", "move"], "move", 24), { x: 100, y: 232 - 4 - 2 * 24 - MENU.sep });
  assert.deepEqual(menuOrigin({ x: 104, y: 232 }, ["move"], "move"), { x: 100, y: 228 });
  assert.equal(menuOrigin(null, ["move"], "move"), "pointer");
});

test("canMove: only when there is a project to move to", () => {
  assert.equal(canMove(moveRows(CFG, null)), true);
  assert.equal(canMove([{ kind: "world", key: "x", name: "X", hue: 1 }]), false);
  assert.equal(canMove([]), false); assert.equal(canMove(null), false);
});

test("compact density: menu rows are 24 (the world headers stay 24)", () => {
  assert.equal(menuHeight(2, 24), 2 * 24 + 2 * MENU.pad);
  assert.equal(rowsHeight(moveRows(CFG, null), 24), 6 * 24 + MENU.sep + 2 * MENU.pad);
});

test("menuItems: groups with a line between them (1 px with 4 above and below); an empty group leaves no line; keys skip the lines and go round the menu", async () => {
  const { menuItems, stepItem, SEP } = await import("../lib/menu.js");
  assert.deepEqual(menuItems([["pin"], ["rename", false], [false], ["finish"]]), ["pin", SEP, "rename", SEP, "finish"]);
  assert.deepEqual(menuItems([[false], ["rename", "move"]]), ["rename", "move"]);
  assert.deepEqual(menuItems([]), []);
  assert.equal(MENU.sep, 1 + 2 * MENU.pad);
  const items = ["pin", SEP, "rename", SEP, "finish"];
  assert.equal(menuHeight(items), 3 * 28 + 2 * MENU.sep + 2 * MENU.pad);
  assert.equal(stepItem(items, 0, 1), 2);
  assert.equal(stepItem(items, 4, 1), 0);
  assert.equal(stepItem(items, 0, -1), 4);
  assert.equal(stepItem([SEP], 0, 1), -1);
});
