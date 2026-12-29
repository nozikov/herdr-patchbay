import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { narrowNext, narrowDue, railPx, findNode, NARROW_BELOW, WIDE_ABOVE, RAIL_BELOW } from "../lib/narrow.js";

const S = (over = {}) => ({ hidden: false, sidebarPx: 263, wide: null, rail: 76, ...over });

test("thresholds: shrink below 1100, restore above 1140, a rail is narrower than 160", () => {
  assert.equal(NARROW_BELOW, 1100);
  assert.equal(WIDE_ABOVE, 1140);
  assert.equal(RAIL_BELOW, 160);
});

test("wide window, not narrow: nothing", () => {
  assert.equal(narrowNext(1400, S()), null);
  assert.equal(narrowNext(1100, S()), null, "1100 is not below 1100");
});

test("below 1100: the sidebar shrinks to the rail", () => {
  assert.deepEqual(narrowNext(1099, S()), { sidebarPx: 76, wide: 263 });
  assert.deepEqual(narrowNext(900, S({ rail: 44, sidebarPx: 300 })), { sidebarPx: 44, wide: 300 });
});

test("hysteresis: between 1100 and 1140 nothing changes either way", () => {
  assert.equal(narrowNext(1120, S()), null, "not narrow");
  assert.equal(narrowNext(1120, S({ sidebarPx: 76, wide: 263 })), null, "narrow");
  assert.equal(narrowNext(1140, S({ sidebarPx: 76, wide: 263 })), null, "1140 is not above 1140");
});

test("above 1140 while narrow: the owner's width comes back and is forgotten; a sidebar within 1 px of the rail is still at it (Herdr's .state keeps floats)", () => {
  assert.deepEqual(narrowNext(1141, S({ sidebarPx: 76, wide: 263 })), { sidebarPx: 263, wide: null });
  assert.deepEqual(narrowNext(1728, S({ sidebarPx: 76.4, wide: 263 })), { sidebarPx: 263, wide: null }, "a float from .state");
  assert.deepEqual(narrowNext(1728, S({ sidebarPx: 77, wide: 263 })), { sidebarPx: 263, wide: null });
  assert.deepEqual(narrowNext(1728, S({ sidebarPx: 77.5, wide: 263 })), { sidebarPx: null, wide: null });
});

test("the owner dragged the sidebar while narrow: not restored, the remembered width is forgotten (a sidebar moved while narrow is theirs)", () => {
  assert.deepEqual(narrowNext(1400, S({ sidebarPx: 200, wide: 263 })), { sidebarPx: null, wide: null });
  assert.deepEqual(narrowNext(1400, S({ sidebarPx: 60, wide: 263 })), { sidebarPx: null, wide: null });
});

test("narrow already and still narrow: nothing (no second shrink)", () => {
  assert.equal(narrowNext(900, S({ sidebarPx: 76, wide: 263 })), null);
});

test("a sidebar the owner keeps as a rail already is not shrunk (and never remembered)", () => {
  assert.equal(narrowNext(900, S({ sidebarPx: 120 })), null);
  assert.equal(narrowNext(900, S({ sidebarPx: 76 })), null);
});

test("a hidden sidebar: no action, narrow or not; the remembered width is kept (null: no change)", () => {
  assert.equal(narrowNext(900, S({ hidden: true })), null);
  assert.equal(narrowNext(1400, S({ hidden: true, sidebarPx: 76, wide: 263 })), null);
});

test("no width or no sidebar size known: nothing", () => {
  assert.equal(narrowNext(null, S()), null);
  assert.equal(narrowNext(NaN, S()), null);
  assert.equal(narrowNext(900, S({ sidebarPx: null })), null);
});

test("rail px: room for the traffic lights on macOS without a title bar, not fullscreen (their x + 64, x 12 when unknown), else Herdr's own 44", () => {
  assert.equal(railPx({ platform: "macos", titlebar: "none", fullscreen: false }, [12, 16]), 76);
  assert.equal(railPx({ platform: "macos", titlebar: "none", fullscreen: true }, [12, 16]), 44);
  assert.equal(railPx({ platform: "linux", titlebar: "none" }, [12, 16]), 44);
  assert.equal(railPx({ platform: "macos", titlebar: "none" }, undefined), 76);
  assert.equal(railPx(null, null), 44);
});

test("findNode: a node of a layout() tree by id, else null", () => {
  const tree = { id: "root", children: [{ id: "sidebar", size: { px: 263 } }, { id: "work", children: [{ id: "tabs-row" }] }] };
  assert.equal(findNode(tree, "sidebar").size.px, 263);
  assert.equal(findNode(tree, "tabs-row").id, "tabs-row");
  assert.equal(findNode(tree, "panel"), null);
  assert.equal(findNode(null, "x"), null);
});

const P = (at, fake = false) => ({ width: 900, at, ...(fake ? { fake: true } : {}) });

test("due: a new publication or the sidebar shown / hidden (⌘B) since the last tick", () => {
  const last = { at: 1, hidden: false };
  assert.deepEqual(narrowDue(P(1), false, last, null), { run: false, last });
  assert.deepEqual(narrowDue(P(2), false, last, null), { run: true, last: { at: 2, hidden: false } });
  assert.deepEqual(narrowDue(P(1), true, last, null), { run: true, last: { at: 1, hidden: true } });
  assert.deepEqual(narrowDue(P(1), false, { at: 1, hidden: true }, null), { run: true, last: { at: 1, hidden: false } });
});

test("due: ⌘B in an already narrow window shrinks once the sidebar shows again", () => {
  let d = narrowDue(P(5), true, { at: 4, hidden: false }, null);
  assert.equal(d.run, true);
  assert.equal(narrowNext(900, S({ hidden: true })), null, "hidden: nothing shrinks");
  d = narrowDue(P(5), false, d.last, null);
  assert.equal(d.run, true, "shown: due");
  assert.deepEqual(narrowNext(900, S()), { sidebarPx: 76, wide: 263 }, "shown: shrunk");
});

test("due: a fake width counts only when this run's narrow-test posted it", () => {
  const last = { at: 1, hidden: false };
  assert.deepEqual(narrowDue(P(9, true), false, last, null), { run: false, last: { at: 9, hidden: false } });
  assert.deepEqual(narrowDue(P(9, true), false, last, 9), { run: true, last: { at: 9, hidden: false } });
  assert.deepEqual(narrowDue(null, false, last, null), { run: false, last });
});

test("the rail leaves the traffic lights the same room as patchbay-tabs pads for them (their x + TRAFFIC_LIGHTS_PAD)", () => {
  const tabs = readFileSync(new URL("../../patchbay-tabs/main.js", import.meta.url), "utf8");
  const pad = Number(/const TRAFFIC_LIGHTS_PAD = (\d+);/.exec(tabs)?.[1]);
  assert.ok(pad > 0, "patchbay-tabs declares the traffic lights' pad");
  assert.ok(tabs.includes("traffic_lights[0] + TRAFFIC_LIGHTS_PAD"), "patchbay-tabs pads by the traffic lights' x plus that pad");
  assert.equal(railPx({ platform: "macos", titlebar: "none", fullscreen: false }, [20, 16]), 20 + pad);
});
