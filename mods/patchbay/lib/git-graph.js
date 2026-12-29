import { HUES } from "./config.js";

const freeSlot = (lanes, from = 0) => {
  const i = lanes.indexOf(null, from);
  return i === -1 ? lanes.length : i;
};

function placeParents(lanes, col, parents) {
  lanes[col] = parents[0] ?? null;
  const forks = [];
  for (const p of parents.slice(1)) {
    let at = lanes.indexOf(p);
    if (at === -1) {
      at = freeSlot(lanes, col + 1);
      lanes[at] = p;
    }
    forks.push(at);
  }
  return forks;
}

const trimEnd = (lanes) => {
  while (lanes.length && lanes[lanes.length - 1] == null) lanes.pop();
};

function rowOf(commit, lanes) {
  const before = [...lanes];
  const known = before.indexOf(commit.id);
  const col = known === -1 ? freeSlot(lanes) : known;
  const joins = before.flatMap((id, i) => (id === commit.id && i !== col ? [i] : []));
  joins.forEach((i) => { lanes[i] = null; });
  const forks = placeParents(lanes, col, commit.parents ?? []);
  const through = before.flatMap((id, i) => (id != null && i !== col && !joins.includes(i) ? [i] : []));
  const row = { col, up: known !== -1, down: lanes[col] != null, joins, forks, through };
  trimEnd(lanes);
  return { row, width: Math.max(before.length, lanes.length, col + 1) };
}

export function graphRows(commits) {
  const lanes = [];
  let width = 1;
  const rows = commits.map((c) => {
    const r = rowOf(c, lanes);
    width = Math.max(width, r.width);
    return r.row;
  });
  return { rows, width };
}

const LANE_ORDER = Object.freeze([2, 6, 4, 7, 5, 8]);
export const LANE_HUES = Object.freeze(LANE_ORDER.map((i) => HUES[i]));
export const laneHue = (i) => LANE_HUES[i % LANE_HUES.length];
