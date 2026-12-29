const PLACELESS = new Set(["loading", "top", "gap"]);
const SAME_PLACE_PX = 1;

export function topOf(sizes, i) {
  let y = 0;
  for (let k = 0; k < i; k++) y += sizes[k];
  return y;
}

function firstWhole(was, off) {
  let y = 0;
  for (let i = 0; i < was.rows.length; i++) {
    if (y >= off - SAME_PLACE_PX) return { i, y };
    y += was.sizes[i];
  }
  return null;
}

function* candidates(was, off) {
  const start = firstWhole(was, off);
  if (!start) return;
  const across = was.rows[start.i - 1];
  if (across && start.y > off + (was.room ?? Number.POSITIVE_INFINITY)) yield { row: across, y: start.y - was.sizes[start.i - 1] };
  let y = start.y;
  for (let i = start.i; i < was.rows.length; i++) {
    yield { row: was.rows[i], y };
    y += was.sizes[i];
  }
}

export function heldTop(was, off, rows, sizes) {
  if (!was || !Number.isFinite(off)) return null;
  const at = new Map(rows.map((r, i) => [r.id, i]));
  for (const { row, y } of candidates(was, off)) {
    if (PLACELESS.has(row.kind) || !at.has(row.id)) continue;
    const want = Math.max(0, topOf(sizes, at.get(row.id)) - (y - off));
    return Math.abs(want - off) < SAME_PLACE_PX ? null : want;
  }
  return null;
}

export function splitAt(rows, sizes, want) {
  let y = 0;
  for (let i = 0; i < rows.length; i++) {
    const cut = want - y;
    if (cut < SAME_PLACE_PX) return { rows, sizes, index: i };
    if (cut <= sizes[i] - SAME_PLACE_PX) {
      const above = { kind: "gap", id: `${rows[i].id}~above`, h: cut };
      return { index: i + 1, rows: [...rows.slice(0, i), above, { ...rows[i], cut }, ...rows.slice(i + 1)],
        sizes: [...sizes.slice(0, i), cut, sizes[i] - cut, ...sizes.slice(i + 1)] };
    }
    y += sizes[i];
  }
  return { rows, sizes, index: Math.max(0, rows.length - 1) };
}
