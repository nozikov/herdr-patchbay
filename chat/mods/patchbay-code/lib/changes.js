const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const FILE_HEAD = "diff --git ";
const NO_LINES_TO_RETURN = /^(?:(?:new|deleted) file mode |index \S+ 120000$)/;

const countOf = (s) => (s === undefined ? 1 : Number(s));

function kindOf(oldCount, newCount) {
  if (oldCount === 0) return "added";
  return newCount === 0 ? "deleted" : "modified";
}

export function parseChanges(diff) {
  const out = [];
  let cur = null, whole = false;
  for (const raw of String(diff ?? "").split("\n")) {
    const m = HUNK.exec(raw);
    if (raw.startsWith(FILE_HEAD)) cur = null;
    else if (m) {
      const oldCount = countOf(m[2]), newCount = countOf(m[4]), start = Number(m[3]);
      cur = { kind: kindOf(oldCount, newCount), line: newCount === 0 ? start + 1 : start, count: newCount, old: [] };
      out.push(cur);
    } else if (cur && raw.startsWith("-")) cur.old.push(raw.slice(1));
    else if (!cur && NO_LINES_TO_RETURN.test(raw)) whole = true;
  }
  return whole ? out.map((change) => ({ ...change, whole })) : out;
}

export const wholeFileAdded = (text) => [{ kind: "added", line: 1, count: String(text ?? "").split("\n").length, old: [], whole: true }];

export function rollbackText(text, change) {
  const lines = String(text).split("\n");
  const at = change.line - 1;
  lines.splice(at, change.count, ...change.old);
  return lines.join("\n");
}

export const cancelledLines = (text, change) => String(text).split("\n").slice(change.line - 1, change.line - 1 + change.count).join("\n");

export function changeAfter(changes, line, dir) {
  const list = changes ?? [];
  if (dir > 0) { const i = list.findIndex((c) => c.line > line); return i < 0 ? null : i; }
  for (let i = list.length - 1; i >= 0; i--) if (list[i].line < line) return i;
  return null;
}

export function targetRow(line, total, visible) {
  const half = Math.floor(visible / 2);
  return Math.max(0, Math.min(line - 1, visible - 1 - Math.min(half, Math.max(0, total - line))));
}
