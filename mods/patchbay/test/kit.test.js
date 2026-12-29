import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, div } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";

const { viewTabs, groupHead, worldMark, listBlock } = await import("../ui/kit.js");
const { signal } = await import("../ui/signal.js");
const tk = tokens(true);
const c = tk.color;
const cx = { stop_propagation() {}, notify() {} };
const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
const loops = () => state.calls.filter((x) => x[0] === "loop").map((x) => x.slice(1));
const count = (m) => state.calls.filter((x) => x[0] === m).length;
const stepsDrawn = () => state.calls.filter((x) => x[0] === "frames").map((x) => x[2]);
let keys = 0;
const fresh = () => `light-${keys++}`;

test("signal waiting: 8 px dot over a 14 px halo, opacity loop, no spin", () => {
  reset();
  signal("waiting", tk, null, fresh());
  assert.ok(has("bg", c.wait) && has("bg", tk.tint.halo(c.wait)));
  assert.ok(has("size", 8) && has("size", 14) && has("size", 16));
  assert.equal(count("loop"), 1);
  assert.equal(count("spin"), 0);
});

test("signal working: a 6 px dot in run hops in steps inside a standing ring, no spin, no pulse", () => {
  reset();
  signal("working", tk, null, fresh());
  assert.ok(has("bg", c.run) && has("size", 6) && has("size", 14) && has("size", 16));
  assert.ok(has("text_color", c.run));
  assert.deepEqual(stepsDrawn(), [175]);
  assert.equal(count("spin"), 0);
  assert.equal(count("loop"), 0);
  assert.deepEqual(state.svgs, ["mods/patchbay/icons/arc.svg"]);
});

test("signal done: an 8 px ring, 2 px border in done, transparent inside", () => {
  reset();
  signal("done", tk);
  assert.ok(has("size", 8) && has("border_2") && has("border_color", c.done));
  assert.equal(count("bg"), 0);
});

test("signal: any other state is an empty 16x16 box", () => {
  for (const s of ["sleeping", "lost", "seen", "idle"]) {
    reset();
    signal(s, tk);
    assert.ok(has("size", 16), s);
    assert.equal(count("child"), 0, s);
  }
});

test("viewTabs: the active one is fg / 600 with an acc line, the others fg3 / 500; a click picks the id", () => {
  reset();
  const picked = [];
  viewTabs("vt", [{ id: "a", label: "All" }, { id: "b", label: "Waiting", count: 3, countColor: c.wait }], "a", (id) => picked.push(id), tk);
  assert.deepEqual(state.ids, ["vt", "vt-a", "vt-b"]);
  assert.deepEqual(state.texts, ["All", "Waiting", "3"]);
  assert.ok(has("text_color", c.fg) && has("font_weight", 600) && has("border_color", c.acc));
  assert.ok(has("text_color", c.fg3) && has("font_weight", 500) && has("border_color", "#00000000"));
  assert.ok(has("font_family", "JetBrains Mono") && has("text_color", c.wait));
  state.clicks["vt-b"]({}, cx);
  state.clicks["vt-a"]({}, cx);
  assert.deepEqual(picked, ["b", "a"]);
});

const shape = () => state.calls.map((x) => x.map((v) => (typeof v === "object" ? "el" : v)).join(" ")).join(" | ");

test("viewTabs: a tab without onClose draws exactly what it drew before the close mark existed", () => {
  reset();
  viewTabs("vt", [{ id: "a", label: "All" }, { id: "b", label: "Waiting", count: 3, countColor: c.wait }], "a", () => {}, tk);
  const tab = (id, label, weight, color, line) => `id vt-${id} | h 26 | flex_none | gap 5 | items_center | whitespace_nowrap | cursor_pointer | ` +
    `text_size 13 | font_weight ${weight} | text_color ${color} | border_b_2 | border_color ${line} | child ${label}`;
  assert.equal(shape(), ["id vt | gap 14 | items_center", `${tab("a", "All", 600, c.fg, c.acc)} | when false | on_click`,
    `${tab("b", "Waiting", 500, c.fg3, "#00000000")} | when true | font_family JetBrains Mono | text_size 11 | font_weight 600 | text_color ${c.wait} | child 3 | child | on_click`,
    "children el"].join(" | "));
});

test("viewTabs: a closable tab keeps an icon cell after the count; under the pointer the cell holds an fg3 x whose click closes and does not pick", () => {
  const ev = [];
  const items = (over) => [{ id: "board", label: "Board" }, { id: "e", label: "Epic", count: "1/4", onClose: (_e, cx) => ev.push(["close", cx.tag]),
    closeTip: "Remove", over, onOver: (on) => ev.push(["over", on]) }];
  reset();
  viewTabs("vt", items(false), "board", (id) => ev.push(["pick", id]), tk);
  assert.ok(has("size", tk.size.icon), "the cell is there before the pointer comes");
  assert.ok(!state.ids.includes("vt-e-close"));
  assert.ok(!state.svgs.some((p) => p.endsWith("/x.svg")));
  state.on["vt-e"].on_hover(true, cx);
  assert.equal(state.on["vt-board"], undefined, "a plain tab does not follow the pointer");
  reset();
  viewTabs("vt", items(true), "board", (id) => ev.push(["pick", id]), tk);
  assert.ok(state.ids.includes("vt-e-close") && state.svgs.some((p) => p.endsWith("/x.svg")) && has("text_color", c.fg3));
  assert.ok(has("tooltip", "Remove"));
  let stopped = 0;
  state.clicks["vt-e-close"]({}, { tag: 1, stop_propagation() { stopped++; } });
  state.clicks["vt-e"]({}, cx);
  assert.equal(stopped, 1);
  assert.deepEqual(ev, [["over", true], ["close", 1], ["pick", "e"]]);
});

test("viewTabs: a tab being renamed holds the in-row name field (dense, acc border, panel) of a fixed width in place of its name, count and close mark, and takes no clicks or pointer", () => {
  const ev = [];
  reset();
  viewTabs("vt", [{ id: "board", label: "Board" }, { id: "e", label: "Epic", count: "1/4", edit: { value: () => "Epic" }, onClose: () => ev.push("close"),
    over: true, onOver: () => ev.push("over") }], "e", (id) => ev.push(["pick", id]), tk);
  assert.ok(has("h", tk.size.dense) && has("border_color", c.acc) && has("bg", c.panel) && has("w", tk.board.tabField));
  assert.ok(has("h", 26), "the tab line keeps its height");
  assert.deepEqual(state.texts, ["Board"], "no name, no count while editing");
  assert.ok(!state.ids.includes("vt-e-close"));
  assert.equal(state.clicks["vt-e"], undefined);
  assert.equal(state.on["vt-e"], undefined);
  assert.ok(state.ids.includes("vt-e"));
});

test("viewTabs: the active tab being renamed draws no acc underline under its field, only a clear line that keeps the height", () => {
  reset();
  viewTabs("vt", [{ id: "e", label: "Epic", edit: { value: () => "Epic" } }], "e", () => {}, tk);
  assert.ok(has("border_b_2") && has("border_color", "#00000000"));
  assert.equal(state.calls.filter((x) => x[0] === "border_color" && x[1] === c.acc).length, 1, "the acc is the field's ring only");
});

test("groupHead: 14/600 title, optional mono count and right meta; dim title is fg3", () => {
  reset();
  groupHead("Today", { count: 4, countColor: c.run, meta: "2 h" }, tk);
  assert.deepEqual(state.texts, ["Today", "4", "2 h"]);
  assert.ok(has("text_size", 14) && has("font_weight", 600) && has("text_color", c.fg) && has("text_color", c.run));
  assert.ok(has("text_size", 11) && has("text_color", c.fg3));
  reset();
  groupHead("Old", { dim: true }, tk);
  assert.deepEqual(state.texts, ["Old"]);
  assert.ok(has("text_color", c.fg3) && !has("text_color", c.fg));
});

test("worldMark: an 8 px square, radius 2, the channel colour (fg3 for null)", () => {
  reset();
  worldMark(200, tk);
  assert.ok(has("size", 8) && has("rounded", 2) && has("bg", tk.channel(200)));
  reset();
  worldMark(null, tk);
  assert.ok(has("bg", c.fg3));
});

test("signal: published tokens carry no halo function; the halo is the colour + 33", () => {
  reset();
  signal("waiting", { color: c, size: tk.size, tint: { wait: tk.tint.wait } });
  assert.ok(has("bg", `${c.wait}33`));
});

test("worldMark: published sizes older than size.led still draw an 8 px square", () => {
  reset();
  const { led: _led, ...old } = tk.size;
  worldMark(200, { ...tk, size: old });
  assert.ok(has("size", 8));
});

test('glyph Signal uses tokens, agent paths and state colours; the tabs copy matches', async () => {
 const original = await import('../ui/signal.js');const copy=await import('../../patchbay-tabs/signal.js');
 const custom={...tk,size:{...tk.size,glyph:13,pad:24}};
 for(const api of [original,copy]){
  assert.equal(api.glyphOf({key:'codex',icon:'icons/codex.svg'}),'mods/patchbay/icons/agent-codex.svg');
  assert.equal(api.glyphOf({key:'pi',icon:'icons/pi.svg'}),'icons/pi.svg');assert.equal(api.glyphOf(null),null);assert.equal(api.glyphOf({key:'x'}),null);
  for(const [s,color] of [['working',c.run],['waiting',c.wait],['done',c.done],['idle',c.fg3],['seen',c.fg3]]){
   reset();api.signal(s,custom,'icons/pi.svg',fresh());assert.ok(state.svgs.includes('icons/pi.svg'));assert.ok(has('text_color',color));assert.ok(has('size',13));
   if(s==='working'){assert.ok(has('size',24)&&has('top',-4)&&has('left',-4)&&has('rounded',tk.size.r)&&has('bg',tk.tint.pad));assert.ok(!state.svgs.some((x)=>x.includes('arc')));assert.equal(count('spin'),0);assert.deepEqual(loops(),[]);assert.deepEqual(stepsDrawn(),[175]);assert.ok(has('top',-2));reset();api.signal(s,tk,'icons/pi.svg',fresh());assert.ok(has('size',20)&&has('top',-2)&&has('left',-2)&&has('top',-2.5)&&has('size',14));assert.deepEqual(stepsDrawn(),[175]);reset();api.signal(s,{...tk,tint:undefined},'icons/pi.svg');assert.ok(has('bg',`${c.run}24`));}
   else assert.ok(!has('size',24)&&!has('size',20)&&!has('rounded',tk.size.r));
  }
 }
 for(const s of ['working','waiting','done','idle','seen']){
  reset();original.signal(s,tk);const calls=JSON.stringify(state.calls);reset();copy.signal(s,tk);assert.equal(JSON.stringify(state.calls),calls);
 }
 for(const density of ['normal','compact'])assert.deepEqual([tokens(true,density).size.glyph,tokens(true,density).size.pad,tokens(true,density).size.arc],[14,20,undefined]);
});
test('pane glyph light uses published sizes and the same state colours', async()=>{
 const {default:Pane}=await import('../../patchbay-pane/main.js');const pane=new Pane();
 for(const [s,col] of [['working',c.run],['blocked',c.wait],['done',c.done],['idle',c.fg3]]){
  reset();pane.glyphLight({...tk,size:{...tk.size,glyph:13,pad:24}},'icons/pi.svg',s,fresh());
  assert.ok(has('size',13));assert.ok(has('text_color',col));assert.ok(state.svgs.includes('icons/pi.svg'));if(s==='working'){assert.ok(!state.svgs.some((x)=>x.includes('arc')));assert.ok(has('size',24)&&has('top',-4)&&has('bg',tk.tint.run)&&has('rounded',tk.size.r));assert.deepEqual(loops(),[]);assert.deepEqual(stepsDrawn(),[175]);assert.ok(has('top',-2));}
 }
});

test("listBlock: a clipped rounded v_flex with margins, the fill or block, a 1 px line divider between neighbours from lineFrom", () => {
  reset();
  listBlock([div(), div(), div()], { fill: "#123456", lineFrom: 34 }, tk);
  assert.ok(has("mx", 6) && has("mb", 6) && has("rounded", tk.size.rBox) && has("overflow_hidden") && has("bg", "#123456"));
  assert.equal(state.calls.filter((x) => x[0] === "ml" && x[1] === 34).length, 2);
  assert.ok(has("h", 1) && has("bg", c.line));
  reset();
  listBlock([div()], { lineFrom: 34 }, tk);
  assert.ok(has("bg", c.block) && !has("ml", 34));
});

test("listBlock rounds its own first row at the top, its last at the bottom, a single row both, a middle one neither", () => {
  const corners = (n) => {
    reset();
    const rows = Array.from({ length: n }, () => div());
    listBlock(rows, { lineFrom: 34 }, tk);
    return state.calls.filter((x) => x[0] === "rounded_t" || x[0] === "rounded_b").map((x) => `${x[0]}:${x[1]}`);
  };
  assert.deepEqual(corners(3), [`rounded_t:${tk.size.rBox}`, `rounded_b:${tk.size.rBox}`]);
  assert.deepEqual(corners(1), [`rounded_t:${tk.size.rBox}`, `rounded_b:${tk.size.rBox}`]);
  assert.deepEqual(corners(2), [`rounded_t:${tk.size.rBox}`, `rounded_b:${tk.size.rBox}`]);
});
