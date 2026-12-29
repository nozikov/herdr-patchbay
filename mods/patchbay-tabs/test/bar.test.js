import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";
import { widthToPublish, FALLBACK } from "../lib.js";

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const { default: Tabs } = await import("../main.js");

const NOW = 1_700_000_000_000;
const PLACE = { key: "k", label: "proj" };
const SPACES = () => [
  { id: "s1", active: true, tabs: [{ id: "t1", name: "one", active: true }, { id: "t2", name: "two" }] },
  { id: "s2", tabs: [{ id: "t5", name: "five", active: true }] },
];
const SHARED = { "patchbay.tabs": { boot: NOW, tabs: {}, places: { t1: PLACE, t2: PLACE, t5: PLACE } } };
const MAC = { platform: "macos", titlebar: "none", fullscreen: false };
const layoutWith = (sidebar) => ({ id: "root", traffic_lights: [300, 14], divider: { width: 1 },
  children: [{ id: "sidebar", ...sidebar }, { id: "tabs-row", children: [{ id: "tabs" }] }] });

const view = () => Object.assign(Object.create(Tabs.prototype), { start: NOW, pressed: null, panels: {}, measured: null, sentWidth: null, widths: {}, strip: 0, offset: 0 });

function draw(over = {}) {
  resetHost({ spaces: SPACES(), shared: structuredClone(SHARED), layout: layoutWith({ size: { px: 288 } }), window: MAC, ...over });
  const v = view();
  return { v, drawn: tree(v.render()) };
}

function find(t, id, path = "root") {
  if (Array.isArray(t)) {
    for (let k = 0; k < t.length; k++) { const hit = find(t[k], id, `${path}.${k}`); if (hit) return hit; }
    return null;
  }
  if (!t || typeof t !== "object" || !t.c) return null;
  if (t.c.some(([m, a]) => m === "id" && a === id)) return { node: t, path };
  for (let i = 0; i < t.a.length; i++) { const hit = find(t.a[i], id, `${path}.a${i}`); if (hit) return hit; }
  for (let i = 0; i < t.c.length; i++) {
    const args = t.c[i].slice(1);
    for (let j = 0; j < args.length; j++) { const hit = find(args[j], id, `${path}.${i}.${j}`); if (hit) return hit; }
  }
  return null;
}

function handlerOf(drawn, id, method) {
  const { node, path } = find(drawn, id);
  const i = node.c.findIndex(([m]) => m === method);
  return state.handlers.find(([at, m]) => m === method && at.startsWith(`${path}.${i}.`))[3];
}

const cx = { stop_propagation() {}, notify() {} };
const padOf = (drawn) => find(drawn, "tabs-root").node.c.find(([m]) => m === "pl")[1];

const realNow = Date.now;
beforeEach(() => { Date.now = () => NOW; });
afterEach(() => { Date.now = realNow; });

test("a drag moves a tab after the one it is dropped on only among one space's tabs, as Herdr orders tabs inside a space; a click shows the tab", () => {
  const { v, drawn } = draw();
  const releaseOnT1 = handlerOf(drawn, "tab-t1", "on_mouse_up");
  v.pressed = 2; state.runs = [];
  releaseOnT1({}, cx);
  assert.deepEqual(state.runs, [], "a drag from another space's tab moves nothing");
  v.pressed = 1; state.runs = [];
  releaseOnT1({}, cx);
  assert.deepEqual(state.runs, [["tab.move", { id: "t2", index: 1 }]]);
  v.pressed = 0; state.runs = [];
  releaseOnT1({}, cx);
  assert.deepEqual(state.runs, [["tab.select", { id: "t1" }]]);
});

test("a tab active in another space is drawn as not shown, since a space's active tab is active only in that space", () => {
  const { drawn } = draw();
  assert.ok(find(drawn, "tab-t5"), "the other space's tab is in the bar");
  assert.equal(find(drawn, "close-t5"), null);
  assert.ok(find(drawn, "close-t1"));
});

test("a bare tbN tab is named by its agent's program even when a shell's pane comes first", () => {
  const spaces = [{ id: "s1", active: true, tabs: [{ id: "t1", name: "tb3", active: true }] }];
  const panes = [{ pane: "p1", tab: "t1", program: { name: "zsh" } }, { pane: "p2", tab: "t1", program: { agent: true, key: "claude", name: "Claude" } }];
  const text = JSON.stringify(draw({ spaces, panes }).drawn);
  assert.ok(text.includes('"Claude"'));
  assert.ok(!text.includes('"zsh"'));
});

test("the bar keeps room for macOS's traffic lights past a sidebar narrower than them (an old saved rail, a dragged-narrow one); a wide sidebar, full screen or Herdr's titlebar leaves 4", () => {
  assert.equal(padOf(draw().drawn), 300 + 64 - 288);
  assert.equal(padOf(draw({ layout: layoutWith({ hidden: true, size: { px: 288 } }) }).drawn), 300 + 64);
  assert.equal(padOf(draw({ layout: layoutWith({ size: { px: 400 } }) }).drawn), 4);
  assert.equal(padOf(draw({ window: { ...MAC, fullscreen: true } }).drawn), 4);
  assert.equal(padOf(draw({ window: { ...MAC, titlebar: "native" } }).drawn), 4);
  assert.equal(padOf(draw({ settings: { zoom: 2 } }).drawn), 4, "the lights' place is zoom-scaled");
});

test("a size reported every frame with the same width keeps its first stamp, or a fresh stamp each frame would never let the 300 ms settle pass", () => {
  const { v } = draw();
  v.noteSize(640);
  const first = v.measured;
  for (const at of [NOW + 100, NOW + 200, NOW + 300]) { Date.now = () => at; v.noteSize(640); }
  assert.equal(v.measured, first);
  assert.notEqual(widthToPublish(v.measured, NOW + 300, 1, state.layout, null), null);
  Date.now = () => NOW + 310; v.noteSize(641);
  assert.equal(v.measured.at, NOW + 310, "a real change is stamped anew");
});

test("the bar publishes the window's width once a new measurement has settled, by one timer it sets on that measurement, and polls nothing while the size stays", () => {
  const { v } = draw();
  const set = [];
  v.barCx = { timer: { after: (ms, fn) => set.push([ms, fn]) } };
  Date.now = () => NOW; v.noteSize(640);
  assert.deepEqual(set.map(([ms]) => ms), [300]);
  for (const at of [NOW + 100, NOW + 200]) { Date.now = () => at; v.noteSize(640); }
  assert.equal(set.length, 1, "the same size every frame sets nothing more");
  Date.now = () => NOW + 300; set[0][1]();
  const first = state.shared["patchbay.window.width"];
  assert.equal(typeof first?.width, "number");
  state.settings = { zoom: 2 };
  Date.now = () => NOW + 1000; v.noteSize(640);
  assert.equal(set.length, 2, "a zoom with the same window px is a new measurement");
  Date.now = () => NOW + 1100; set[1][1]();
  assert.deepEqual(set.map(([ms]) => ms), [300, 300, 200], "looked at too early, it waits out the rest of the settle");
  Date.now = () => NOW + 1300; set[2][1]();
  assert.notEqual(state.shared["patchbay.window.width"].width, first.width);
});

const FALLBACK_SEL = FALLBACK.color.sel;
const hasCall = (t, method) => JSON.stringify(t).includes(`["${method}"`);
const drawWith = (fields, over = {}) => {
  resetHost({ spaces: SPACES(), shared: structuredClone(SHARED), layout: layoutWith({ size: { px: 288 } }), window: MAC, ...over });
  const v = Object.assign(view(), fields);
  return { v, drawn: tree(v.render()) };
};

test("the wheel over the strip moves its own offset, never picks a tab; the row slides left by it in design px, and no scrollbar is drawn", () => {
  const { v, drawn } = drawWith({ widths: { t1: 200, t2: 200, t5: 200 }, strip: 500 }, { settings: { zoom: 2 } });
  assert.equal(hasCall(find(drawn, "tabs-root").node.c.filter(([m]) => m !== "child"), "on_scroll_wheel"), false);
  const strip = find(drawn, "tab-scroll").node.c.map(([m]) => m);
  assert.ok(strip.includes("overflow_hidden") && !strip.includes("overflow_x_scrollbar"));
  handlerOf(drawn, "tab-scroll", "on_scroll_wheel")({ delta: { x: 0, y: -60 } }, cx);
  assert.equal(v.offset, 60);
  handlerOf(drawn, "tab-scroll", "on_scroll_wheel")({ delta: { x: 0, y: -900 } }, cx);
  assert.equal(v.offset, 100, "not past the last tab's end");
  assert.deepEqual(state.runs, []);
  const row = find(tree(v.render()), "tab-row").node.c;
  assert.deepEqual(row.find(([m]) => m === "left"), ["left", -50], "the measured 100 at zoom 2 is 50 design px");
});

test("the chevron shows only while the bar's tabs are wider than the strip, and opens this mod's list beside the pointer", () => {
  assert.equal(find(draw().drawn, "tab-list"), null, "nothing measured yet");
  assert.equal(find(drawWith({ widths: { t1: 200, t2: 200, t5: 200 }, strip: 600 }).drawn, "tab-list"), null, "they fit");
  const { drawn } = drawWith({ widths: { t1: 200, t2: 200, t5: 200 }, strip: 500 });
  handlerOf(drawn, "tab-list", "on_click")({}, cx);
  assert.deepEqual(state.overlays.map((o) => [o.mod, o.kind, o.at, o.props]), [["patchbay-tabs", "popup", "pointer", { list: true, hidden: ["t5"] }]]);
});

test("a tab's or the strip's new width is kept and redraws the bar; the same width again does not", () => {
  const { v } = draw();
  let notes = 0;
  const counting = { notify() { notes++; } };
  v.noteTab("t1", 120, counting); v.noteTab("t1", 120, counting);
  v.noteStrip(300, counting); v.noteStrip(300, counting);
  assert.deepEqual([v.widths, v.strip, notes], [{ t1: 120 }, 300, 2]);
});

test("showing a tab past the strip's edge slides it into view once it is measured, then the wheel is free again", () => {
  const widths = { t1: 200, t2: 200, t5: 200 };
  const { v } = drawWith({ widths: {}, strip: 300 });
  assert.equal(v.offset, 0, "not measured yet: waits");
  v.widths = widths; v.render();
  assert.equal(v.offset, 0, "the shown t1 is in view");
  resetHost({ spaces: [{ id: "s1", active: true, tabs: [{ id: "t1", name: "one" }, { id: "t2", name: "two", active: true }] },
    { id: "s2", tabs: [{ id: "t5", name: "five", active: true }] }], shared: structuredClone(SHARED), layout: layoutWith({ size: { px: 288 } }), window: MAC });
  v.render();
  assert.equal(v.offset, 100);
  v.offset = 0; v.render();
  assert.equal(v.offset, 0, "the wheel's offset is not pulled back on the next draw");
});

test("the list holds only the tabs not wholly in view, as in IDEA; a row shows its tab and closes the list, its cross closes the tab", () => {
  const { drawn: bar } = drawWith({ widths: { t1: 200, t2: 200, t5: 200 }, strip: 450, offset: 0 });
  handlerOf(bar, "tab-list", "on_click")({}, cx);
  assert.deepEqual(state.overlays[0].props, { list: true, hidden: ["t5"] });
  const { v, drawn } = drawWith({}, { props: { list: true, overlay: "o1", hidden: ["t1", "t5"] } });
  assert.ok(find(drawn, "tab-list-t1") && find(drawn, "tab-list-t5"));
  assert.equal(find(drawn, "tab-list-t2"), null);
  assert.equal(find(drawn, "tabs-root"), null);
  assert.ok(JSON.stringify(find(drawn, "tab-list-t1").node).includes("check.svg"));
  handlerOf(drawn, "tab-list-t5", "on_click")({}, cx);
  assert.deepEqual([state.runs, state.closed], [[["tab.select", { id: "t5" }]], ["o1"]]);
  v.at = "t5"; state.runs = []; state.closed = [];
  handlerOf(tree(v.render()), "tab-list-close-t5", "on_click")({}, cx);
  assert.deepEqual([state.runs, state.closed], [[["tab.settle", { id: "t5" }]], []]);
});

const PANELS_ROOT = (active, hidden) => ({ id: "root", traffic_lights: [300, 14], divider: { width: 1 }, children: [
  { id: "sidebar", size: { px: 288 } }, { id: "tabs-row", children: [{ id: "tabs" }] }, { id: "stripe", size: { px: 36 } },
  { id: "panel", hidden, children: [{ id: "panel-body", active, children: [{ id: "files" }, { id: "changes" }] }] }] });

test("the panel column draws a button for each panel the layout has, the open one on sel; a click opens a closed panel and closes the open one", () => {
  const { drawn } = drawWith({}, { props: { stripe: true }, layout: PANELS_ROOT("files", false) });
  assert.equal(find(drawn, "tabs-root"), null);
  for (const id of ["files", "changes"]) assert.ok(find(drawn, `stripe-${id}`), id);
  assert.ok(JSON.stringify(find(drawn, "stripe-files").node).includes(`["bg","${FALLBACK_SEL}"]`));
  assert.ok(!JSON.stringify(find(drawn, "stripe-changes").node).includes(`["bg","${FALLBACK_SEL}"]`));
  handlerOf(drawn, "stripe-changes", "on_click")({}, cx);
  assert.deepEqual(state.runs, [["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]);
  state.runs = [];
  handlerOf(drawn, "stripe-files", "on_click")({}, cx);
  assert.deepEqual(state.runs, [["layout.hide", { id: "panel" }]]);
});

test("the panel column draws only the panels the layout has; a button carries no host tooltip, its own label opens on hover", () => {
  const root = PANELS_ROOT("files", true);
  root.children[3].children[0].children = [{ id: "files" }];
  const { drawn } = drawWith({}, { props: { stripe: true }, layout: root });
  assert.ok(find(drawn, "stripe-files"));
  assert.equal(find(drawn, "stripe-changes"), null);
  const calls = find(drawn, "stripe-files").node.c.map(([m]) => m);
  assert.ok(!calls.includes("tooltip"));
  assert.ok(calls.includes("on_hover") && calls.includes("on_mouse_move"));
});

test("with the panel column in the layout the tab bar draws no panel buttons; without it, as before", () => {
  assert.equal(find(drawWith({}, { layout: PANELS_ROOT("files", true) }).drawn, "panel-files"), null);
  assert.ok(find(draw().drawn, "panel-files"));
});

test("the hover label: after the delay a frameless window of this mod opens left of the button at its height; leaving the button closes it", async () => {
  const { stripeTips, tipOrigin, TIP_DELAY } = await import("../stripe-tip.js");
  const { TIP, STRIPE } = await import("../stripe.js");
  resetHost({ settings: { zoom: 2 } });
  const holder = {};
  const timers = [];
  const tcx = { timer: { after: (ms, fn) => timers.push([ms, () => fn({ timer: tcx.timer })]) } };
  const item = { id: "changes", label: "Changes" };
  const tips = stripeTips(holder, 30);
  tips.place(item, { position: { x: 1010, y: 210 }, local_position: { x: 10, y: 10 } });
  tips.hover(item, true, tcx);
  assert.equal(timers[0][0], TIP_DELAY);
  assert.deepEqual(state.overlays, [], "nothing before the delay");
  timers[0][1]();
  assert.deepEqual(state.overlays.map((o) => [o.mod, o.kind, o.frame, o.width, o.height, o.at, o.props]),
    [["patchbay-tabs", "window", "none", TIP.width, 30, tipOrigin({ x: 1000, y: 200 }, 30, 2), { tip: "Changes", key: null }]]);
  assert.deepEqual(tipOrigin({ x: 1000, y: 200 }, 30, 2), { x: 1000 - (TIP.width + TIP.gap) * 2, y: 200 + (STRIPE.button - 30) });
  holder.tipOverlay = "o9";
  tips.hover(item, false, tcx);
  assert.deepEqual(state.closed, ["o9"]);
  tips.hover(item, true, tcx); tips.hover(item, false, tcx);
  timers.at(-1)[1]();
  assert.equal(state.overlays.length, 1, "left before the delay: no label");
});

async function tipRig() {
  const { stripeTips, TIP_DELAY, TIP_LIFE } = await import("../stripe-tip.js");
  resetHost({ settings: { zoom: 1 } });
  const holder = {};
  const timers = [];
  let firing = false;
  const acx = { timer: { after: (ms, fn) => timers.push([ms, () => fn(acx)]) } };
  const tcx = { timer: { after: (ms, fn) => {
    if (firing) throw new Error("stale context");
    timers.push([ms, () => { firing = true; try { fn(acx); } finally { firing = false; } }]);
  } } };
  const item = { id: "changes", label: "Changes" };
  const tips = stripeTips(holder, 30);
  tips.place(item, { position: { x: 1010, y: 210 }, local_position: { x: 10, y: 10 } });
  return { tips, holder, timers, tcx, item, TIP_DELAY, TIP_LIFE };
}

test("the hover label: a press on the button closes a shown label", async () => {
  const { tips, holder, timers, tcx, item } = await tipRig();
  tips.hover(item, true, tcx);
  timers[0][1]();
  assert.equal(state.overlays.length, 1);
  const opened = holder.tipOverlay;
  tips.press(item);
  assert.deepEqual(state.closed, [opened]);
  assert.equal(holder.tipOverlay, null);
});

test("the hover label: a press before the delay leaves the timer nothing to open", async () => {
  const { tips, timers, tcx, item } = await tipRig();
  tips.hover(item, true, tcx);
  tips.press(item);
  timers[0][1]();
  assert.deepEqual(state.overlays, []);
});

test("the hover label: a timer of an ended hover opens nothing when the hover has restarted", async () => {
  const { tips, timers, tcx, item } = await tipRig();
  tips.hover(item, true, tcx);
  tips.hover(item, false, tcx);
  tips.hover(item, true, tcx);
  timers[0][1]();
  assert.deepEqual(state.overlays, [], "the first timer belongs to the ended hover");
  timers[1][1]();
  assert.equal(state.overlays.length, 1);
  timers[1][1]();
  assert.equal(state.overlays.length, 1, "no double open");
});

test("the hover label closes by itself after its lifetime and a new hover shows it again", async () => {
  const { tips, holder, timers, tcx, item, TIP_LIFE } = await tipRig();
  tips.hover(item, true, tcx);
  timers[0][1]();
  const life = timers.find(([ms]) => ms === TIP_LIFE);
  assert.ok(life, "a lifetime timer starts when the label opens");
  const opened = holder.tipOverlay;
  life[1]();
  assert.deepEqual(state.closed, [opened]);
  assert.equal(holder.tipOverlay, null);
  tips.hover(item, true, tcx);
  timers.at(-1)[1]();
  assert.equal(state.overlays.length, 2, "shown again");
});

test("the hover label: the lifetime timer of a closed label does not close the next one", async () => {
  const { tips, holder, timers, tcx, item, TIP_LIFE } = await tipRig();
  tips.hover(item, true, tcx);
  timers[0][1]();
  const life = timers.find(([ms]) => ms === TIP_LIFE);
  tips.hover(item, false, tcx);
  tips.hover(item, true, tcx);
  timers.at(-1)[1]();
  const second = holder.tipOverlay;
  life[1]();
  assert.equal(holder.tipOverlay, second);
});

test("the hover label: a left press on a stripe button reports the press and still stops the event", async () => {
  const { stripeView } = await import("../stripe.js");
  const pressed = [];
  const stopped = [];
  const v = { tk: { size: { head: 40, r: 4 } }, c: {}, hover() {}, place() {}, toggle() {},
    press: (item) => pressed.push(item.id), stop: (_e, cx) => stopped.push(cx) };
  const item = { id: "files", icon: "files.svg", label: "Files" };
  state.handlers = [];
  const root = tree(stripeView(v, [item]));
  const at = find(root, "stripe-files").path;
  const down = state.handlers.find(([where, m, args]) => where.startsWith(`${at}.`) && m === "on_mouse_down" && args[0] === "left");
  down[3]({}, "cx");
  assert.deepEqual(pressed, ["files"]);
  assert.deepEqual(stopped, ["cx"]);
});

test("the hover label window closes itself after its lifetime, whatever happened to the stripe", async () => {
  const { TIP_LIFE } = await import("../stripe-tip.js");
  resetHost();
  const timers = [];
  const v = view();
  v.init(null, { timer: { after: (ms, fn) => timers.push([ms, fn]), every: () => {} } });
  assert.equal(timers.length, 0);
  resetHost({ props: { tip: "Changes", key: null, overlay: "o9" } });
  const tipView = view();
  tipView.init(null, { timer: { after: (ms, fn) => timers.push([ms, fn]), every: () => {} } });
  assert.equal(timers[0][0], TIP_LIFE);
  timers[0][1]();
  assert.deepEqual(state.closed, ["o9"]);
});

test("the hover label window draws only the label, right-aligned against the button", () => {
  const { drawn } = drawWith({}, { props: { tip: "Changes", overlay: "o9" } });
  assert.ok(find(drawn, "stripe-tip"));
  assert.equal(find(drawn, "tabs-root"), null);
  assert.ok(JSON.stringify(drawn).includes('"Changes"'));
  assert.ok(find(drawn, "stripe-tip").node.c.some(([m]) => m === "justify_end"));
});

test("the panel column's bottom group opens the tasks, ideas, history and settings windows by their requests; tasks carries the count of new tasks in acc, ideas the count of ideas in fg2", () => {
  const STATE = (pub, badge, ideas) => ({ ...structuredClone(SHARED), "patchbay.tasks.state": { pub, badge }, "patchbay.ideas": { count: ideas } });
  const at = (shared) => drawWith({}, { props: { stripe: true }, layout: PANELS_ROOT("files", true), shared });
  const { drawn } = at(STATE(NOW + 1, 3, 5));
  for (const id of ["tasks", "ideas", "git", "history", "settings"]) assert.ok(find(drawn, `stripe-${id}`), id);
  const pill = (d, id) => find(d, `stripe-${id}-count`);
  const said = (d, id) => JSON.stringify(pill(d, id)?.node ?? null);
  assert.ok(said(drawn, "tasks").includes('"3"') && said(drawn, "tasks").includes(JSON.stringify(FALLBACK.color.acc)));
  assert.ok(said(drawn, "ideas").includes('"5"') && said(drawn, "ideas").includes(JSON.stringify(FALLBACK.color.fg2)));
  assert.equal(pill(drawn, "history"), null);
  const none = at(STATE(NOW + 1, 0, 0)).drawn;
  assert.equal(pill(none, "tasks"), null, "nothing new");
  assert.equal(pill(none, "ideas"), null, "no ideas");
  assert.equal(pill(at(STATE(NOW - 1, 3, 5)).drawn, "tasks"), null, "a state from before this column said hello is not trusted");
  assert.ok(said(at(STATE(NOW + 1, 120, 5)).drawn, "tasks").includes('"99+"'));
  handlerOf(drawn, "stripe-ideas", "on_click")({}, cx);
  assert.equal(state.shared["patchbay.ideas.request"].at, NOW);
  handlerOf(drawn, "stripe-git", "on_click")({}, cx);
  assert.equal(state.shared["patchbay.git.request"].at, NOW);
  assert.deepEqual(state.runs, []);
});

test("the panel column says hello to the tasks board on start, so the board publishes its badge for it", () => {
  resetHost({ props: { stripe: true }, shared: {} });
  const v = Object.create(Tabs.prototype);
  v.init({}, { timer: { every() {} } });
  assert.deepEqual(state.shared["patchbay.tasks.hello"], { at: NOW });
});

test("the status line: machine or this computer and the branch; the agents count lives in the sidebar, not here; no palette hint", () => {
  const space = { id: "s1", active: true, branch: "main", tabs: [{ id: "t1", name: "one", active: true }] };
  const { drawn } = drawWith({}, { props: { status: true }, spaces: [space], agents: [{ status: "blocked" }, { status: "working" }],
 });
  const text = JSON.stringify(drawn);
  for (const word of ["This computer", "main"]) assert.ok(text.includes(`"${word}"`), word);
  assert.ok(!text.includes("agents"));
  assert.equal(find(drawn, "tabs-root"), null);
  assert.equal(find(drawn, "pb-status-palette"), null);
  assert.ok(!text.includes("commands"));
});

test("the patchbay layout's status row has no line: our status line, and usage-limits asked to drop its own (props.border false)", async () => {
  const { readFileSync } = await import("node:fs");
  const layout = JSON.parse(readFileSync(new URL("../../../layouts/patchbay.json", import.meta.url), "utf8"));
  const node = (id) => (function walk(n) { return n?.id === id ? n : (n?.children ?? []).map(walk).find(Boolean); })(layout);
  assert.deepEqual(node("status").content, { mod: "patchbay-tabs", props: { status: true } });
  assert.deepEqual(node("usage-limits").content, { mod: "usage-limits", props: { border: false } });
  assert.equal(layout.divider.width, 0);
});

test("the patchbay layout's status row carries the ports block after usage-limits, 50 wide, then the disk block, 28 wide, and no bell", async () => {
  const { readFileSync } = await import("node:fs");
  const layout = JSON.parse(readFileSync(new URL("../../../layouts/patchbay.json", import.meta.url), "utf8"));
  const node = (id) => (function walk(n) { return n?.id === id ? n : (n?.children ?? []).map(walk).find(Boolean); })(layout);
  assert.deepEqual(node("status-row").children.map((c) => c.id), ["status", "usage-limits", "ports", "disk"]);
  assert.equal(layout.toast, "patchbay-notices");
  assert.deepEqual(node("ports"), { id: "ports", type: "block", content: { mod: "patchbay-ports" }, size: { px: 50 } });
  assert.deepEqual(node("disk"), { id: "disk", type: "block", content: { mod: "patchbay-disk" }, size: { px: 28 } });
});

test("a click on the machine opens Herdr's own machines menu, the one its sidebar opens, so switching, adding and managing machines stay Herdr's", () => {
  const space = { id: "s1", active: true, machine: "vps", tabs: [{ id: "t1", name: "one", active: true }] };
  const { drawn } = drawWith({}, { props: { status: true }, spaces: [space] });
  assert.ok(JSON.stringify(drawn).includes('"vps"'));
  handlerOf(drawn, "pb-status-machine", "on_click")({}, {});
  assert.deepEqual(state.overlays, [{ mod: "patchbay-tabs", kind: "popup", at: "pointer", width: 260, height: 6 + 2 * 30 + 1 + 6 + 2 * 30 + 6, props: { machines: true } }]);
});

test("the machines popup stands over the status line, its left edge on the machine button's plate, in zoomed px", () => {
  const { drawn } = drawWith({}, { props: { status: true }, settings: { zoom: 2 } });
  handlerOf(drawn, "pb-status", "on_mouse_move")({ bounds: { x: 300, y: 900, width: 700, height: 56 } }, {});
  handlerOf(drawn, "pb-status-machine", "on_click")({}, {});
  const [spec] = state.overlays;
  assert.deepEqual(spec.at, { x: 300 + 8 * 2, y: 900 - 6 - spec.height * 2 });
});

test("a click on the machine right after its popup closed is the click that closed it: it opens nothing; a later click opens", () => {
  const press = (closed) => {
    const { drawn } = drawWith({}, { props: { status: true }, shared: { "patchbay.machines.closed": closed } });
    handlerOf(drawn, "pb-status-machine", "on_click")({}, {});
  };
  press(Date.now());
  assert.deepEqual(state.overlays, []);
  press(Date.now() - 5000);
  assert.equal(state.overlays.length, 1);
});

test("the machines popup lists this computer, the spaces' machines and Herdr's known ones, ticks the current one and says when it closed", async () => {
  resetHost({ props: { machines: true, overlay: "o9" }, spaces: [{ id: "s1", active: true, machine: "vps" }, { id: "s2", machine: null }],
    machines: [{ name: "vps" }], hcReply: { code: 0, stdout: JSON.stringify({ machines: [{ name: "gpu" }, { name: "tmp", temporary: true }] }) } });
  const spawns = [];
  const v = view();
  v.init({}, { timer: { every() {}, after() {} }, spawn: (body) => spawns.push(body) });
  await spawns[0]({ notify() {} });
  const drawn = tree(v.render());
  const text = JSON.stringify(drawn);
  assert.ok(text.includes("This computer") && text.includes('"vps"') && text.includes('"gpu"') && !text.includes('"tmp"'));
  assert.deepEqual(state.hcCalls, [["machine", "ls", "--json"]]);
  handlerOf(drawn, "pb-machine-2", "on_click")({}, {});
  handlerOf(drawn, "pb-machine-0", "on_click")({}, {});
  handlerOf(drawn, "pb-machine-manage", "on_click")({}, {});
  assert.deepEqual(state.runs, [["space.new", { machine: "gpu" }], ["space.select", { id: "s2" }], ["app.settings", { section: "machines" }]]);
  assert.deepEqual(state.closed, ["o9", "o9", "o9"]);
  v.close();
  assert.ok(state.shared["patchbay.machines.closed"] > 0);
  resetHost({ props: { status: true } });
  view().close();
  assert.equal(state.shared["patchbay.machines.closed"], undefined);
});

