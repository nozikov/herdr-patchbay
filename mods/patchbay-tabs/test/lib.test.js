import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stateOfTab, shownTabs, uiOf, FALLBACK, tabName, tabEntries, staleBoot, STALE_MS, windowDesign, widthToPublish, sidebarKey, findNode } from "../lib.js";
import { tokens } from "../../patchbay/lib/tokens.js";

const src = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const fn = (text, name) => text.match(new RegExp(`export function ${name}\\b[\\s\\S]*?\\n}`))?.[0];

test("a tab with no Patchbay entry: Herdr's status as a signal state", () => {
  assert.equal(stateOfTab({ status: "blocked" }), "waiting");
  assert.equal(stateOfTab({ status: "working" }), "working");
  assert.equal(stateOfTab({ status: "done" }), "done");
  assert.equal(stateOfTab({ status: "idle" }), "idle");
  assert.equal(stateOfTab({ status: null }), "idle");
  assert.equal(stateOfTab({ status: "blocked" }, { state: "seen" }), "seen");
});

test("shown tabs: the space's tabs not settled, in order", () => {
  const space = { tabs: [{ id: "1", settled: false }, { id: "2", settled: true }, { id: "3" }] };
  assert.deepEqual(shownTabs(space).map((x) => x.id), ["1", "3"]);
  assert.deepEqual(shownTabs(undefined), []);
});

test("ui: what Patchbay published, else the built-in dark palette and English labels", () => {
  const own = uiOf(null);
  assert.equal(own.dark, true); assert.equal(own.color.side, "#2b2d30"); assert.equal(own.text.files, "Files");
  assert.equal(own.size.icon, 16);
  const pub = { dark: false, lang: "ru", color: { side: "#f7f8fa" }, size: { icon: 16, r: 4 }, text: { files: "F" } };
  const ui = uiOf(pub);
  assert.equal(ui.color.side, "#f7f8fa"); assert.equal(ui.text.files, "F");
  assert.equal(ui.text.changes, "Changes", "a label Patchbay did not send keeps the English one");
  assert.equal(ui.color.fg, own.color.fg, "a colour Patchbay did not send keeps the dark palette's");
});

test("tab name: the session's, else Herdr's, a bare tbN by its program, else Terminal", () => {
  const text = uiOf(null).text;
  assert.equal(tabName({ name: "build", zoomed: false }, { name: "Fix CSV" }, null, text), "Fix CSV");
  assert.equal(tabName({ name: "build" }, null, null, text), "build");
  assert.equal(tabName({ name: "tb3" }, null, { name: "claude" }, text), "claude");
  assert.equal(tabName({ name: "tb3" }, null, null, text), "Terminal");
  assert.equal(tabName({ name: "build", zoomed: true }, null, null, text), "build Z");
});

test("the fallback palette and sizes are Patchbay's dark tokens", () => {
  const tk = tokens(true);
  assert.deepEqual(uiOf(null).color, { ...tk.color });
  assert.deepEqual(uiOf(null).size, { ...tk.size });
});

test("signal.js keeps Patchbay's signal and icon, line for line", () => {
  const copy = src("../signal.js");
  const signal = fn(src("../../patchbay/ui/signal.js"), "signal");
  const icon = fn(src("../../patchbay/ui/icons.js"), "icon");
  assert.ok(signal && icon);
  assert.equal(fn(copy, "signal"), signal);
  assert.equal(fn(copy, "icon"), icon);
  assert.match(copy, /const DOT = 8;/);
  assert.match(src("../../patchbay/ui/signal.js"), /const DOT = 8;/);
  assert.equal(copy.match(/const DIR = .*;/)?.[0], src("../../patchbay/ui/icons.js").match(/const DIR = .*;/)?.[0]);
});

test("tab entries: the sidebar's { boot, tabs } of this run; missing, old-format or older than start − 10 s (kept from an earlier run while the sidebar has not started): none", () => {
  const start = 1_000_000;
  const tabs = { t1: { name: "Fix CSV", state: "waiting" } };
  assert.equal(STALE_MS, 10000);
  assert.deepEqual(tabEntries({ boot: start - 10000, tabs }, start), tabs);
  assert.deepEqual(tabEntries({ boot: start + 5000, tabs }, start), tabs);
  assert.deepEqual(tabEntries({ boot: start - 10001, tabs }, start), {}, "kept from an earlier run");
  assert.deepEqual(tabEntries(tabs, start), {}, "the old format: a bare map, no boot");
  assert.deepEqual(tabEntries({ tabs }, start), {});
  assert.deepEqual(tabEntries({ boot: start, tabs: [1] }, start), {});
  assert.deepEqual(tabEntries({ boot: start, tabs: null }, start), {});
  assert.deepEqual(tabEntries(null, start), {});
  assert.deepEqual(tabEntries(undefined, start), {});
});

test("staleBoot and STALE_MS are Patchbay's (lib/jump.js), line for line", () => {
  const own = src("../lib.js"), jump = src("../../patchbay/lib/jump.js");
  assert.ok(fn(jump, "staleBoot"));
  assert.equal(fn(own, "staleBoot"), fn(jump, "staleBoot"));
  const ms = (text) => text.match(/export const STALE_MS = .*;/)?.[0];
  assert.ok(ms(jump));
  assert.equal(ms(own), ms(jump));
  assert.equal(typeof staleBoot, "function");
});

const PATCHBAY_ROOT = (sidebar = {}, extra = {}) => ({ id: "root", type: "row", divider: { width: 1 }, children: [
  { id: "sidebar", type: "column", size: { px: 263 }, ...sidebar, children: [] },
  { id: "work", type: "column", children: [{ id: "tabs-row", type: "row", children: [
    { id: "tabs", type: "block", size: { weight: 1 } },
    { id: "artifacts-toggle", type: "block", size: { px: 92 } },
    { id: "issues-toggle", type: "block", size: { px: 80 }, ...extra },
    { id: "patchbay-keys", type: "block", size: { px: 0 } },
  ] }] },
] });

test("window width in design px: the tabs block, its fixed siblings, the sidebar and the divider", () => {
  assert.equal(windowDesign(1000, 1, PATCHBAY_ROOT()), 1000 + 92 + 80 + 263 + 1);
});

test("window width: zoom divides the measured (logical) tabs width; layout px are design px already", () => {
  assert.equal(windowDesign(2000, 2, PATCHBAY_ROOT()), 1000 + 92 + 80 + 263 + 1);
  assert.equal(windowDesign(750, 1.5, PATCHBAY_ROOT()), 500 + 92 + 80 + 263 + 1);
});

test("window width: resizing the sidebar does not change the sum, as the tabs block takes up the difference", () => {
  const LAYOUT_363 = PATCHBAY_ROOT({ size: { px: 363 } });
  assert.equal(windowDesign(900, 1, LAYOUT_363), windowDesign(1000, 1, PATCHBAY_ROOT()));
});

test("window width: a hidden sidebar or sibling counts 0 (no divider beside a hidden sidebar)", () => {
  assert.equal(windowDesign(1000, 1, PATCHBAY_ROOT({ hidden: true })), 1000 + 92 + 80);
  assert.equal(windowDesign(1000, 1, PATCHBAY_ROOT({}, { hidden: true })), 1000 + 92 + 263 + 1);
});

test("window width: the panel column on the window's right edge counts with its divider, as the sidebar does; hidden, it counts 0", () => {
  const withStripe = (stripe) => { const root = PATCHBAY_ROOT(); root.children.push({ id: "stripe", type: "block", size: { px: 36 }, ...stripe }); return root; };
  assert.equal(windowDesign(1000, 1, withStripe({})), 1000 + 92 + 80 + 263 + 1 + 36 + 1);
  assert.equal(windowDesign(1000, 1, withStripe({ hidden: true })), 1000 + 92 + 80 + 263 + 1);
});

test("window width: unknown without a measure or a layout with a tabs-row", () => {
  assert.equal(windowDesign(0, 1, PATCHBAY_ROOT()), null);
  assert.equal(windowDesign(1000, 1, { id: "root", children: [] }), null);
  assert.equal(windowDesign(1000, 0, PATCHBAY_ROOT()), windowDesign(1000, 1, PATCHBAY_ROOT()), "an unknown zoom (0) counts as 1");
});

test("window width: a measure that is not above 0 (negative, missing, NaN, null) is none; such a zoom is 1", () => {
  for (const w of [-1, undefined, NaN, null]) assert.equal(windowDesign(w, 1, PATCHBAY_ROOT()), null, String(w));
  for (const z of [-1, undefined, NaN, null]) assert.equal(windowDesign(1000, z, PATCHBAY_ROOT()), 1000 + 92 + 80 + 263 + 1, String(z));
  assert.equal(windowDesign(1, 1, { id: "root", children: [{ id: "tabs-row" }] }), 1, "a row without children, no sidebar");
});

test("findNode: a layout() node by id, else null", () => {
  assert.equal(findNode(PATCHBAY_ROOT(), "issues-toggle").size.px, 80);
  assert.equal(findNode(PATCHBAY_ROOT(), "nope"), null);
});

test("sidebar key: its px, or hidden", () => {
  assert.equal(sidebarKey(PATCHBAY_ROOT()), "263");
  assert.equal(sidebarKey(PATCHBAY_ROOT({ hidden: true })), "hidden");
  assert.equal(sidebarKey({ id: "root" }), "none");
});

test("width to publish: after 300 ms still, changed, and only while layout() shows the sidebar the measure was taken with, since the sum is right only then", () => {
  const m = (at, side = "263") => ({ w: 1000, at, side });
  const sum = 1000 + 92 + 80 + 263 + 1;
  assert.equal(widthToPublish(null, 1000, 1, PATCHBAY_ROOT(), null), null);
  assert.equal(widthToPublish(m(800), 1000, 1, PATCHBAY_ROOT(), null), null, "a measure 200 ms still is not settled yet");
  assert.equal(widthToPublish(m(700), 1000, 1, PATCHBAY_ROOT(), null), sum);
  assert.equal(widthToPublish(m(700), 1000, 1, PATCHBAY_ROOT(), sum), null, "a width already posted is not posted again");
  assert.equal(widthToPublish(m(700, "200"), 1000, 1, PATCHBAY_ROOT(), null), null, "a sidebar moved since the measure waits for the tabs' new width");
  assert.equal(widthToPublish(m(700, "263"), 1000, 1, PATCHBAY_ROOT({ hidden: true }), null), null);
});

test("uiOf: the fallback palette has the button colour and the new sizes", () => {
  const ui = uiOf(null);
  assert.equal(ui.color.btn, "#316dea");
  assert.equal(ui.size.r, 8);
  assert.equal(ui.size.led, 8);
});

test("uiOf: btn comes from the published palette (its acc when it has no btn), never the dark fallback's", () => {
  const light = { dark: false, color: { acc: "#1f5fd6", fg: "#111111" } };
  assert.equal(uiOf(light).color.btn, "#1f5fd6", "a published palette without btn: its own acc");
  assert.equal(uiOf({ dark: false, color: { acc: "#1f5fd6", btn: "#0a4fc4" } }).color.btn, "#0a4fc4");
  assert.equal(uiOf(null).color.btn, tokens(true).color.btn, "nothing published: the fallback's btn");
  assert.equal(uiOf({}).color.btn, tokens(true).color.btn);
});

test("barTabs: the shown tab's folder from every space, the shown space's folderless tabs with it; no folder: the space", async () => {
  const { barTabs, tabPlaces } = await import("../lib.js");
  const T = (id, extra = {}) => ({ id, active: false, settled: false, ...extra });
  const list = [
    { id: "s1", active: false, tabs: [T("a", { active: true }), T("b"), T("gone", { settled: true })] },
    { id: "s2", active: true, tabs: [T("mod"), T("c", { active: true }), T("d"), T("e")] }];
  const be = { key: "p:be", label: "backend", wt: false }, wt = { key: "w:/wt/x", label: "x", wt: true };
  const places = { a: be, b: wt, gone: be, c: be, d: wt, e: be };
  const bar = barTabs(list, places);
  assert.deepEqual([bar.place, bar.current], [be, "c"]);
  assert.deepEqual(bar.tabs.map((x) => `${x.space}:${x.tab.id}`), ["s2:mod", "s2:c", "s2:e", "s1:a"]);
  const showFolderlessModTab = () => { list[1].tabs[0].active = true; list[1].tabs[1].active = false; };
  showFolderlessModTab();
  assert.deepEqual(barTabs(list, places).tabs.map((x) => x.tab.id), ["mod", "c", "d", "e"], "a shown tab with no folder (a mod's tab) shows its space's own tabs");
  assert.equal(barTabs(list, places).place, null);
  assert.deepEqual(barTabs(list, {}).tabs.map((x) => x.tab.id), ["mod", "c", "d", "e"], "nothing published: the space's own tabs");
  assert.deepEqual(barTabs([], {}), { place: null, current: null, tabs: [] });
  const start = 1e6;
  assert.deepEqual(tabPlaces({ boot: start, places }, start), places);
  assert.deepEqual(tabPlaces({ boot: start - 10001, places }, start), {});
  assert.deepEqual(tabPlaces({ boot: start, tabs: {} }, start), {});
});

test("a code tab with its worktree's place is hidden in another worktree's strip and, when current, shows only its own worktree", async () => {
  const { barTabs } = await import("../lib.js");
  const main = { key: "w:/main", label: "main", wt: true }, feat = { key: "w:/wt/feat", label: "feat", wt: true };
  const places = { a: main, code: feat, b: feat };
  const T = (id, extra = {}) => ({ id, active: false, settled: false, ...extra });
  const list = [
    { id: "s1", active: true, tabs: [T("a", { active: true }), T("code")] },
    { id: "s2", active: false, tabs: [T("b", { active: true })] },
  ];
  const onMain = barTabs(list, places);
  assert.deepEqual(onMain.tabs.map((x) => x.tab.id), ["a"]);
  list[0].tabs[0].active = false; list[0].tabs[1].active = true;
  const onFeat = barTabs(list, places);
  assert.deepEqual([onFeat.place, onFeat.current], [feat, "code"]);
  assert.deepEqual(onFeat.tabs.map((x) => `${x.space}:${x.tab.id}`), ["s1:code", "s2:b"]);
});

test("the FALLBACK palette is the dark one, block included", () => {
  assert.deepEqual(FALLBACK.color, tokens(true).color);
});

test("uiOf carries the published tints, so the tab's glyph pad follows the theme; without them tint is an empty object", () => {
  assert.equal(uiOf({ tint: { pad: "x" } }).tint.pad, "x");
  assert.deepEqual(uiOf(undefined).tint, {});
});

test("tabsOverflow: the tabs shown now are wider than the strip; a closed tab's old width does not count", async () => {
  const { tabsOverflow } = await import("../lib.js");
  const widths = { a: 200, b: 300, gone: 900 };
  assert.equal(tabsOverflow(["a", "b"], widths, 600), false);
  assert.equal(tabsOverflow(["a", "b"], widths, 499), true);
  assert.equal(tabsOverflow(["a", "b"], widths, 500), false, "exactly fits");
  assert.equal(tabsOverflow(["a", "b"], widths, 499.6), false, "under a pixel of rounding is not overflow");
  assert.equal(tabsOverflow(["a", "new"], widths, 150), true, "an unmeasured tab counts as zero");
  assert.equal(tabsOverflow(["a"], widths, 0), false, "the strip not measured yet: no chevron");
});

test("the strip's own scroll: the offset stays between the start and the last tab's end; showing a tab moves the least that puts it all in view", async () => {
  const { clampOffset, revealOffset } = await import("../lib.js");
  const ids = ["a", "b", "c", "d"], widths = { a: 100, b: 100, c: 100, d: 100 };
  assert.deepEqual([-50, 50, 500].map((o) => clampOffset(ids, widths, 250, o)), [0, 50, 150]);
  assert.equal(clampOffset(ids, widths, 500, 80), 0, "all fit: no scroll");
  assert.equal(revealOffset(ids, widths, 250, 0, "d"), 150, "past the right edge: its right edge to the strip's");
  assert.equal(revealOffset(ids, widths, 250, 150, "a"), 0, "past the left edge: its left edge to the strip's");
  assert.equal(revealOffset(ids, widths, 250, 50, "b"), 50, "in view: stays");
  assert.equal(revealOffset(ids, widths, 250, 50, "gone"), 50);
});

test("hiddenTabs: as in IDEA, the list holds the tabs not wholly in view, a half-cut one too; nothing when all fit", async () => {
  const { hiddenTabs } = await import("../lib.js");
  const ids = ["a", "b", "c", "d"], widths = { a: 100, b: 100, c: 100, d: 100 };
  assert.deepEqual(hiddenTabs(ids, widths, 250, 0), ["c", "d"]);
  assert.deepEqual(hiddenTabs(ids, widths, 250, 50), ["a", "d"]);
  assert.deepEqual(hiddenTabs(ids, widths, 250, 150), ["a", "b"]);
  assert.deepEqual(hiddenTabs(ids, widths, 400, 0), []);
});

test("wheelStep: a sideways swipe moves the strip by its own delta, a plain wheel by the vertical one; down or left goes on to later tabs", async () => {
  const { wheelStep } = await import("../lib.js");
  assert.equal(wheelStep({ x: 0, y: -30 }), 30);
  assert.equal(wheelStep({ x: -20, y: 3 }), 20);
  assert.equal(wheelStep({ x: 0, y: 40 }), -40);
});

test("newTasks: the board's count only when it was published for this column's hello and is a number above 0", async () => {
  const { newTasks } = await import("../lib.js");
  assert.equal(newTasks(null, 10), 0, "no state at all");
  assert.equal(newTasks({ pub: 10, badge: 3 }, undefined), 0, "no hello yet");
  assert.equal(newTasks({ pub: 9, badge: 3 }, 10), 0, "answered before the hello");
  assert.equal(newTasks({ badge: 3 }, 10), 0, "no pub");
  assert.equal(newTasks({ pub: "10", badge: 3 }, 10), 0, "pub is no number");
  assert.equal(newTasks({ pub: 10, badge: 3 }, 10), 3);
  assert.equal(newTasks({ pub: 11, badge: 0 }, 10), 0, "nothing new");
  assert.equal(newTasks({ pub: 11, badge: "3" }, 10), 0, "badge is no number");
  assert.equal(newTasks({ pub: NaN, badge: 3 }, 10), 0, "pub is not a time");
  assert.equal(newTasks({ pub: 11, badge: 3 }, NaN), 0, "the hello is not a time");
});

test("ideasCount: a whole number above 0, else 0 (no count drawn)", async () => {
  const { ideasCount } = await import("../lib.js");
  assert.equal(ideasCount({ count: 5 }), 5);
  for (const v of [null, {}, { count: 0 }, { count: -1 }, { count: "5" }, { count: 1.5 }]) assert.equal(ideasCount(v), 0, JSON.stringify(v));
});

test("closing or putting away the shown tab keeps you in its folder: the next tab of that folder, else the one before", async () => {
  const { placeAfterClose } = await import("../lib.js");
  const wt = { key: "w:/r/wt", label: "wt", wt: true }, other = { key: "p:shared", label: "shared", wt: false };
  const prev = { current: "code", place: wt, ids: ["agent", "code", "file2"] };
  const after = (tabs) => [{ id: "s1", active: true, tabs }];
  const jumped = { current: "mem", place: other };
  assert.equal(placeAfterClose(prev, jumped, after([{ id: "agent" }, { id: "file2" }, { id: "mem", active: true }])), "file2");
  assert.equal(placeAfterClose(prev, jumped, after([{ id: "agent" }, { id: "file2", settled: true }, { id: "code", settled: true }, { id: "mem" }])), "agent");
  assert.equal(placeAfterClose(prev, jumped, after([{ id: "mem" }])), null);
});

test("a deliberate switch to another folder, or a close that stays in the folder, is left alone", async () => {
  const { placeAfterClose } = await import("../lib.js");
  const wt = { key: "w:/r/wt" }, other = { key: "p:shared" };
  const prev = { current: "code", place: wt, ids: ["agent", "code"] };
  const spacesNow = [{ id: "s1", tabs: [{ id: "agent" }, { id: "code" }, { id: "mem" }] }];
  assert.equal(placeAfterClose(prev, { current: "mem", place: other }, spacesNow), null);
  assert.equal(placeAfterClose(prev, { current: "agent", place: wt }, [{ id: "s1", tabs: [{ id: "agent" }] }]), null);
  assert.equal(placeAfterClose(null, { current: "mem", place: other }, spacesNow), null);
});
