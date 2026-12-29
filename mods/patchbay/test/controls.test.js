import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, div, clickCx, v_virtual_list } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";

const { segmented, toggle, select, chips, textInput, staticField, swatches, settingRow, sectionHeading, button, iconButton } = await import("../ui/controls.js");
const tk = tokens(true);
const cx = { stop_propagation() {}, notify() {} };

test("segmented: one id per option; a click on another option picks it, on the chosen one nothing", () => {
  reset();
  const picked = [];
  segmented("seg", [["system", "System"], ["light", "Light"], ["dark", "Dark"]], "dark", (v) => picked.push(v), tk);
  assert.deepEqual(state.ids, ["seg", "seg-system", "seg-light", "seg-dark"]);
  assert.deepEqual(state.texts, ["System", "Light", "Dark"]);
  state.clicks["seg-light"]({}, cx);
  assert.deepEqual(picked, ["light"]);
  assert.equal(state.clicks["seg-dark"], undefined, "the chosen one takes no click");
});

test("segmented: loose chips, gap 4, each 26 high, px 9, radius 7; each chip its own fill so the row's edges show: the chosen one sel / 600 / fg, the others raise", () => {
  reset();
  segmented("seg", [["a", "A"], ["b", "B"]], "a", () => {}, tk);
  const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
  assert.ok(has("gap", 4) && has("h", 26) && has("px", 9) && has("rounded", 7));
  assert.ok(has("bg", tk.color.sel) && has("font_weight", 600) && has("text_color", tk.color.fg) && has("text_color", tk.color.fg2));
  assert.equal(state.calls.filter((x) => x[0] === "bg" && x[1] === tk.color.raise).length, 1, "a raise fill per chip that is not chosen, no shared backdrop");
});

test("filled controls: textInput, select box, button are raise on panel, 28 high, no border unless focused / open", () => {
  const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
  const bordered = () => state.calls.some((x) => x[0] === "border_1");
  reset();
  textInput("ti", {}, {}, tk);
  assert.ok(has("h", 28) && has("rounded", tk.size.r) && has("bg", tk.color.raise) && !bordered());
  reset();
  textInput("ti", {}, { focused: true }, tk);
  assert.ok(bordered() && has("border_color", tk.color.acc));
  reset();
  staticField("sf", "github.com", { mono: true, width: 200 }, tk);
  assert.ok(has("h", 28) && has("w", 200) && has("rounded", tk.size.r) && has("bg", tk.color.raise) && !bordered(), "a field's box");
  assert.ok(state.texts.includes("github.com") && has("font_family", tk.font.mono) && !state.clicks.sf, "its text, mono, nothing to click");
  reset();
  select("s", { value: "a", options: [{ value: "a", label: "A" }], open: false, onToggle() {}, onPick() {} }, tk);
  assert.ok(has("h", 28) && has("bg", tk.color.raise) && !bordered());
  reset();
  select("s", { value: "a", options: [{ value: "a", label: "A" }], open: true, onToggle() {}, onPick() {} }, tk);
  assert.ok(has("border_color", tk.color.acc));
  reset();
  button("b", "Go", {}, tk);
  assert.ok(has("h", 28) && has("bg", tk.color.raise) && !bordered());
  reset();
  button("b", "Go", { primary: true }, tk);
  assert.ok(has("bg", tk.color.btn) && has("text_color", tk.color.accFg) && has("font_weight", 600));
});

test("toggle: a click gives the other value; disabled takes none", () => {
  reset();
  const got = [];
  toggle("sw", true, (v) => got.push(v), tk);
  state.clicks.sw({}, cx);
  assert.deepEqual(got, [false]);
  reset();
  toggle("sw", false, (v) => got.push(v), tk, { disabled: true });
  assert.equal(state.clicks.sw, undefined);
});

test("select: closed shows the chosen label; open lists every option, a click picks it", () => {
  reset();
  const ev = [];
  const opts = [{ value: "claude", label: "Claude" }, { value: "codex", label: "Codex" }];
  select("ag", { value: "codex", options: opts, open: false, onToggle: () => ev.push("toggle"), onPick: (v) => ev.push(v) }, tk);
  assert.deepEqual(state.texts, ["Codex"]);
  assert.ok(!state.ids.includes("ag-claude"));
  state.clicks.ag({}, cx);
  reset();
  select("ag", { value: "codex", options: opts, open: true, onToggle: () => ev.push("toggle"), onPick: (v) => ev.push(v) }, tk);
  assert.ok(state.ids.includes("ag-claude") && state.ids.includes("ag-codex"));
  state.clicks["ag-claude"]({}, cx);
  assert.deepEqual(ev, ["toggle", "claude"]);
  assert.ok(state.svgs.some((p) => p.endsWith("chevron-down.svg")), "open: the chevron points down");
});

test("select: the open list floats in a popup under the box, so the row keeps its height", () => {
  reset();
  const opts = [{ value: "claude", label: "Claude" }, { value: "codex", label: "Codex" }];
  select("ag", { value: "codex", options: opts, open: true, width: 176, onToggle() {}, onPick() {} }, tk);
  assert.ok(state.ids.includes("ag-pop"), "wrapped in a Popup");
  assert.ok(state.ids.includes("ag-list"), "the floating list has its own id");
  assert.ok(state.attached.includes("ag"), "the box is the popup trigger");
  assert.ok(!state.attached.includes("ag-list"), "the list is not attached as a column child next to the box");
  assert.ok(state.calls.some((x) => x[0] === "anchor" && x[1] === "top_left"));
  assert.ok(state.calls.some((x) => x[0] === "content"), "the list goes into Popup.content");
  assert.ok(state.calls.some((x) => x[0] === "mt" && x[1] === 4), "4 px gap under the box");
  assert.ok(state.attached.includes("ag-claude") && state.attached.includes("ag-codex"));
});

test("select: a press outside the open list closes it through onToggle", () => {
  reset();
  let toggles = 0;
  const opts = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
  select("out", { value: "a", options: opts, open: true, onToggle: () => toggles++, onPick() {} }, tk);
  state.on["out-list"].on_mouse_down_out({ position: { x: 5, y: 5 } }, cx);
  assert.equal(toggles, 1);
});

test("select: the press that closed the list from outside does not reopen it when it lands on the box", () => {
  let toggles = 0;
  const opts = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
  const draw = (open) => {
    reset();
    select("guard", { value: "a", options: opts, open, onToggle: () => toggles++, onPick() {} }, tk);
  };
  draw(true);
  state.on["guard-list"].on_mouse_down_out({ position: { x: 5, y: 5 } }, cx);
  assert.equal(toggles, 1);
  draw(false);
  state.mouse.guard.left({ position: { x: 5, y: 5 } }, cx);
  state.clicks.guard({}, cx);
  assert.equal(toggles, 1, "the same press on the box does not reopen it");
  state.mouse.guard.left({ position: { x: 12, y: 8 } }, cx);
  state.clicks.guard({}, cx);
  assert.equal(toggles, 2, "a later press at another point opens it");
});

test("chips: a remove per chip and an add button, each with its key", () => {
  reset();
  const ev = [];
  chips("rp", [{ key: "a", label: "repo-a" }, { key: "b", label: "repo-b" }], { onRemove: (k) => ev.push(`-${k}`), onAdd: () => ev.push("+") }, tk);
  assert.deepEqual(state.texts, ["repo-a", "repo-b"]);
  state.clicks["rp-x-b"]({}, cx);
  state.clicks["rp-add"]({}, cx);
  assert.deepEqual(ev, ["-b", "+"]);
  reset();
  chips("rp", [{ key: "a", label: "only" }], {}, tk);
  assert.deepEqual(Object.keys(state.clicks), [], "no handlers: plain chips");
});

test("text input and swatches: the input builds; a swatch click gives its hue", () => {
  reset();
  textInput("nm", { value: () => "x" }, { focused: true, mono: true }, tk);
  assert.ok(state.ids.includes("nm"));
  reset();
  const got = [];
  swatches("hue", [305, 250], 250, (h) => got.push(h), tk);
  assert.deepEqual(state.ids, ["hue", "hue-305", "hue-250"]);
  state.clicks["hue-305"]({}, cx);
  assert.deepEqual(got, [305]);
});

test("a setting row, a heading and a button", () => {
  reset();
  let n = 0;
  settingRow("Language", "Interface language", div(), tk);
  sectionHeading("Appearance", tk);
  button("b", "Reset section", { ghost: true, onClick: () => n++ }, tk);
  assert.deepEqual(state.texts, ["Language", "Interface language", "Appearance", "Reset section"]);
  state.clicks.b({}, cx);
  assert.equal(n, 1);
  reset();
  button("b", "Off", { enabled: false, onClick: () => n++ }, tk);
  assert.equal(state.clicks.b, undefined);
});

test("a click on any control stops at the control, so the row or the dialog under it takes no press", () => {
  const stops = (id) => { const c = clickCx(); state.clicks[id]({}, c); return c.stopped; };
  reset();
  segmented("seg", [["a", "A"], ["b", "B"]], "a", () => {}, tk);
  toggle("sw", true, () => {}, tk);
  select("sel", { value: "a", options: [{ value: "a", label: "A" }], open: true, onToggle() {}, onPick() {} }, tk);
  chips("ch", [{ key: "k", label: "K" }], { onRemove() {}, onAdd() {} }, tk);
  swatches("hue", [305, 250], 250, () => {}, tk);
  button("b", "Go", { onClick() {} }, tk);
  const ids = ["seg-b", "sw", "sel", "sel-a", "ch-x-k", "ch-add", "hue-305", "b"];
  assert.deepEqual(ids.map(stops), ids.map(() => 1));
});

test("chips with a width: a block that wide which wraps and hugs the right edge, so long chips never squeeze a setting row's label away; a longer chip is cut", () => {
  const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
  reset();
  chips("rp", [{ key: "a", label: "a-very-long-repository-name" }], { width: 240 }, tk);
  assert.ok(has("flex_wrap") && has("w", 240) && has("flex_none") && has("justify_end"));
  assert.ok(has("max_w_full") && has("truncate"));
  reset();
  chips("rp", [{ key: "a", label: "a" }], {}, tk);
  assert.ok(!has("w", 240) && !has("justify_end"), "without a width the block is as wide as its chips");
});

test("the stand-in knows gpui-kit's methods only", () => {
  assert.throws(() => div().no_such_method(1), /no element method no_such_method/);
  div().w(1).when(true, (x) => x.h(2));
});

test("the stand-in draws every row of a virtual list at once and refuses a handler from its item renderer, as Herdr does", () => {
  const drawn = [];
  v_virtual_list("list", 3, [], (i) => `k${i}`, ({ start, end }) => { for (let i = start; i < end; i++) drawn.push(i); return []; });
  assert.deepEqual(drawn, [0, 1, 2]);
  assert.throws(() => v_virtual_list("list", 1, [], () => "k", () => [div().on_click(() => {})]), /item renderer/);
  assert.doesNotThrow(() => div().on_click(() => {}), "a handler outside the item renderer is refused after a refused one");
});

test("iconButton: a square as high as a filled control, radius r, the icon fg2, a tooltip; hover raise and a click only when enabled", () => {
  reset();
  const clicked = [];
  iconButton("ib", "eye", { tip: "Show", onClick: () => clicked.push(1) }, tk);
  const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
  assert.ok(has("size", 28) && has("rounded", tk.size.r) && has("tooltip", "Show") && has("text_color", tk.color.fg2));
  assert.ok(state.svgs.includes("mods/patchbay/icons/eye.svg"));
  assert.equal(state.hovers.length, 1);
  state.clicks.ib({}, clickCx());
  assert.deepEqual(clicked, [1]);
  reset();
  iconButton("ib", "eye", { tip: "Show", onClick: () => clicked.push(2), enabled: false }, tk);
  assert.equal(state.clicks.ib, undefined);
  assert.equal(state.hovers.length, 0);
  assert.ok(has("opacity", 0.5));
});

test("chips: a chip with a tip has its own id and the tooltip; one without draws as before", () => {
  reset();
  chips("c", [{ key: "a", label: "A", tip: "/full/path/a" }, { key: "b", label: "B" }], {}, tk);
  assert.ok(state.ids.includes("c-chip-a") && !state.ids.includes("c-chip-b"));
  assert.deepEqual(state.calls.filter((x) => x[0] === "tooltip"), [["tooltip", "/full/path/a"]]);
});
