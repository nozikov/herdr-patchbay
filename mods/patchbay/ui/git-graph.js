import { div } from "gpui-kit";
import { laneHue } from "../lib/git-graph.js";

export const LANE = 14;
const DOT = 8;
const STROKE = 2;
const BEND = 6;
const GRAPH_PAD = 6;

const xOf = (i) => i * LANE + LANE / 2;
const laneColor = (i, tk) => tk.channel(laneHue(i));

const stroke = (i, top, height, tk) => div().absolute().left(xOf(i) - STROKE / 2).top(top).w(STROKE).h(height).bg(laneColor(i, tk));

function joinIn(from, col, rowH, tk) {
  const half = rowH / 2;
  const left = from < col;
  const box = div().absolute().top(0).left(Math.min(xOf(from), xOf(col)) - STROKE / 2)
    .w(Math.abs(xOf(from) - xOf(col)) + STROKE).h(half + STROKE / 2).border_b_2().border_color(laneColor(from, tk));
  return left ? box.border_l_2().rounded_bl(BEND) : box.border_r_2().rounded_br(BEND);
}

function forkOut(col, to, rowH, tk) {
  const half = rowH / 2;
  const right = to > col;
  const box = div().absolute().top(half - STROKE / 2).left(Math.min(xOf(to), xOf(col)) - STROKE / 2)
    .w(Math.abs(xOf(to) - xOf(col)) + STROKE).h(half + STROKE / 2).border_t_2().border_color(laneColor(to, tk));
  return right ? box.border_r_2().rounded_tr(BEND) : box.border_l_2().rounded_tl(BEND);
}

function dot(col, rowH, head, tk) {
  const color = laneColor(col, tk);
  const base = div().absolute().left(xOf(col) - DOT / 2).top(rowH / 2 - DOT / 2).size(DOT).rounded(DOT / 2);
  return head ? base.border_2().border_color(color).bg(tk.color.panel) : base.bg(color);
}

export const graphWidth = (lanes) => lanes * LANE + GRAPH_PAD;

export function graphCell(row, lanes, rowH, head, tk) {
  const half = rowH / 2;
  return div().relative().h(rowH).w(graphWidth(lanes)).flex_none()
    .children(row.through.map((i) => stroke(i, 0, rowH, tk)))
    .when(row.up, (x) => x.child(stroke(row.col, 0, half, tk)))
    .when(row.down, (x) => x.child(stroke(row.col, half, half, tk)))
    .children(row.joins.map((i) => joinIn(i, row.col, rowH, tk)))
    .children(row.forks.map((i) => forkOut(row.col, i, rowH, tk)))
    .child(dot(row.col, rowH, head, tk));
}
