const SIGN = { " ": "same", "-": "del", "+": "add" };

function runs(lines) {
  const out = [];
  for (const line of lines) {
    const kind = SIGN[line[0]] ?? "same";
    const text = line.slice(1);
    const last = out[out.length - 1];
    const block = kind === "same" ? "same" : "change";
    if (last?.block === block) last[kind].push(text);
    else out.push({ block, same: kind === "same" ? [text] : [], del: kind === "del" ? [text] : [], add: kind === "add" ? [text] : [] });
  }
  return out;
}

const side = (n, text, kind) => (text == null ? null : { n, text, kind });

export function splitRows(hunk) {
  let left = hunk.oldStart, right = hunk.newStart;
  const rows = [];
  for (const r of runs(hunk.lines)) {
    if (r.block === "same") {
      for (const text of r.same) rows.push({ left: side(left++, text, "same"), right: side(right++, text, "same") });
      continue;
    }
    const height = Math.max(r.del.length, r.add.length);
    for (let i = 0; i < height; i++) {
      rows.push({ left: i < r.del.length ? side(left++, r.del[i], "del") : null,
        right: i < r.add.length ? side(right++, r.add[i], "add") : null });
    }
  }
  return rows;
}

export const changeCount = (hunks) => hunks.reduce((n, h) => n + runs(h.lines).filter((r) => r.block === "change").length, 0);

export function rowKind(r) {
  const changed = r.left?.kind === "del" || r.right?.kind === "add";
  if (!changed) return "same";
  if (r.left && r.right) return "mod";
  return r.right ? "add" : "gone";
}

export function wordSpan(a, b) {
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { left: [head, a.length - tail], right: [head, b.length - tail] };
}
