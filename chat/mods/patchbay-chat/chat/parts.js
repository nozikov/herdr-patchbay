import { mdParts } from "../md-parts.js";
import { wrapLines } from "./row-size.js";

const partsKept = new WeakMap();

export function partsOf(x) {
  if (partsKept.get(x)?.text !== x.text) partsKept.set(x, { text: x.text, parts: mdParts(x.text), rows: new Map() });
  return partsKept.get(x);
}

export function wrapped(x, p, n, w) {
  const { rows } = partsOf(x), k = `${n}|${w}`;
  if (!rows.has(k)) rows.set(k, wrapLines(p.text, w));
  return rows.get(k);
}
