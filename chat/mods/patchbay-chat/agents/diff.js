import { changedPart } from "../edges.js";

const DIFF_KEPT = 200;
const LINE_CHARS = 400;

const linesOf = (s) => {
  const text = String(s ?? "");
  return text ? text.replace(/\n$/, "").split("\n") : [];
};

export function diffOf(oldText, newText, cap = DIFF_KEPT) {
  const a = linesOf(oldText), b = linesOf(newText);
  const { start, wasTo, nowTo } = changedPart(a, b);
  return capped(a.slice(start, wasTo), b.slice(start, nowTo), cap);
}

const clipLine = (x) => (x.length > LINE_CHARS ? `${x.slice(0, LINE_CHARS - 1)}…` : x);

function capped(del, add, cap, more = 0) {
  const keepDel = Math.min(del.length, Math.max(Math.floor(cap / 2), cap - add.length));
  const keepAdd = Math.min(add.length, cap - keepDel);
  return { del: del.slice(0, keepDel).map(clipLine), add: add.slice(0, keepAdd).map(clipLine), more: more + del.length + add.length - keepDel - keepAdd };
}

export function joinDiffs(list, cap = DIFF_KEPT) {
  return capped(list.flatMap((d) => d.del), list.flatMap((d) => d.add), cap, list.reduce((n, d) => n + d.more, 0));
}

export function patchDiff(text, cap = DIFF_KEPT) {
  const del = [], add = [];
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("-")) del.push(line.slice(1));
    else if (line.startsWith("+")) add.push(line.slice(1));
  }
  return capped(del, add, cap);
}
