import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { ALL_WORLDS } from "../lib/world-filter.js";
import { icon } from "./icons.js";
import { worldMark, allWorldsMark } from "./kit.js";
import { floatingList } from "./controls.js";
import { waitDot } from "./unread.js";

const CELL = 24;
const LIST_WIDTH = 200;
const LIST_PAD = 4;
const LIST_GAP = 4;
const DOT_ON_PICTURE = -3;
const DOT_BESIDE_SQUARE = -6;
const DOT_RING = 2;
const RAIL_GAP = 8;

const nameOf = (w, tr) => w.name ?? tr("sidebar.other");
const pickedWorld = (world) => world.worlds.find((w) => w.id === world.picked) ?? null;

function markCell(w, world, tk) {
  return h_flex().size(tk.size.icon).flex_none().items_center().justify_center()
    .child(w ? worldMark(w.hue, tk, w.pic) : allWorldsMark(world.worlds.map((x) => x.hue), tk));
}

function pickedMark(world, tk) {
  const w = pickedWorld(world), edge = w?.pic ? DOT_ON_PICTURE : DOT_BESIDE_SQUARE;
  const dot = () => div().absolute().top(edge).right(edge).rounded(tk.size.led / 2 + DOT_RING).border_2().border_color(tk.color.side).child(waitDot(tk));
  return div().relative().flex_none().child(markCell(w, world, tk)).when(world.elsewhere > 0, (x) => x.child(dot()));
}

function pickedTip(world, tr) {
  const w = pickedWorld(world);
  const name = w ? nameOf(w, tr) : tr("tasks.world.all");
  return world.elsewhere > 0 ? `${name}${tr("sep")}${tr("status.world.elsewhere", { n: world.elsewhere })}` : name;
}

const cell = (id, tk) => h_flex().id(id).size(CELL).flex_none().items_center().justify_center().rounded(tk.size.r)
  .cursor_pointer().hover((h) => h.bg(tk.color.raise));

function listRow(v, id, on, act) {
  const { tk, c } = v;
  return h_flex().id(id).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
    .when(on, (x) => x.bg(c.sel)).when(!on, (x) => x.hover((h) => h.bg(c.raise)))
    .on_click((_e, cx) => { cx.stop_propagation(); act(cx); });
}
const words = (text, on = false) => div().flex_1().min_w(0).truncate().font_weight(on ? 600 : 500).child(text);
const waitsCount = (n, tk) => div().flex_none().font_family(tk.font.mono).text_size(11).font_weight(600).text_color(tk.color.wait).child(String(n));

function worldRow(v, w) {
  const { world } = v.model, id = w?.id ?? ALL_WORLDS, on = id === world.picked;
  return listRow(v, `pb-world-${id}`, on, (cx) => v.handlers.pickWorld(id, cx))
    .child(markCell(w, world, v.tk)).child(words(w ? nameOf(w, v.tr) : v.tr("tasks.world.all"), on))
    .when(w?.waits > 0, (x) => x.child(waitsCount(w.waits, v.tk)));
}

function projectsRow(v) {
  const { tk, c, tr, handlers, model } = v, on = model.by === "project";
  return listRow(v, "pb-view-project", false, (cx) => handlers.statusView(on ? "state" : "project", cx))
    .child(icon("folder", c.fg2, tk)).child(words(tr("status.byProject"))).when(on, (x) => x.child(icon("check", c.acc, tk)));
}

function worldList(v, out) {
  const { tk, c } = v;
  return v_flex().id("pb-worlds").mt(LIST_GAP).w(LIST_WIDTH).p(LIST_PAD).rounded(tk.size.r).border_1().border_color(c.line).bg(c.panel)
    .font_family(tk.font.ui).text_size(13).text_color(c.fg).on_mouse_down_out(out)
    .children([null, ...v.model.world.worlds].map((w) => worldRow(v, w)))
    .child(div().h(1).flex_none().my(LIST_PAD).mx(LIST_PAD).bg(c.lineSoft)).child(projectsRow(v));
}

export function worldPick(v) {
  const { tk, tr, ui, handlers, model } = v, open = ui.worldsOpen === true;
  const button = cell("pb-world-pick", tk).tooltip(pickedTip(model.world, tr)).when(open, (x) => x.bg(tk.color.raise)).child(pickedMark(model.world, tk));
  return floatingList("pb-world-pick", button, { open, anchor: "top_right", onToggle: (_e, cx) => handlers.worldList(cx), list: (out) => worldList(v, out) });
}

export function railWorld(world, tk, tr, handlers) {
  if (!world || world.picked === ALL_WORLDS) return [];
  return [h_flex().flex_none().mb(RAIL_GAP).justify_center().child(cell("pb-rail-world", tk).tooltip(tr("rail.world", { name: pickedTip(world, tr) }))
    .on_click((_e, cx) => handlers.pickWorld(ALL_WORLDS, cx)).child(pickedMark(world, tk)))];
}
