import { mdParts } from "./md-parts.js";
import { typed } from "./typed.js";

const HITS_MAX = 5000;
const lowered = new WeakMap();

function lowerOf(x) {
  if (lowered.get(x)?.text !== x.text) lowered.set(x, { text: x.text, low: x.text.toLowerCase() });
  return lowered.get(x).low;
}

export function matchesIn(text, query) {
  const source = String(text ?? "").toLowerCase(), wanted = String(query ?? "").toLowerCase();
  const out = [];
  if (!wanted) return out;
  for (let at = source.indexOf(wanted); at >= 0; at = source.indexOf(wanted, at + wanted.length)) out.push([at, at + wanted.length]);
  return out;
}

function partsOf(x) {
  if (x.kind === "user") return [{ row: x.id, text: typed(x.text) }];
  if (x.kind === "sent") return [{ row: x.id, text: x.text }];
  const parts = mdParts(x.text);
  if (parts.length === 1 && parts[0].type === "md") return [{ row: x.id, text: parts[0].text }];
  return parts.flatMap((p, n) => {
    if (p.type === "md") return [{ row: `${x.id}:${n}`, text: p.text }];
    if (p.type === "quote") return [{ row: `${x.id}:q${n}`, text: p.text }];
    return p.type === "code" ? [{ row: `${x.id}:c${n}`, text: p.code }] : [];
  });
}

const hitsIn = (x, query) => partsOf(x).flatMap(({ row, text }) =>
  matchesIn(text, query).map(([from], nth) => ({ item: x.id, row, nth, part: from / Math.max(1, text.length) })));

export function hitsOf(said, query) {
  const wanted = String(query ?? "").toLowerCase(), out = [];
  if (!wanted.trim()) return out;
  for (let i = said.length - 1; i >= 0 && out.length < HITS_MAX; i--) {
    if (lowerOf(said[i]).includes(wanted)) out.push(...hitsIn(said[i], query).reverse());
  }
  return out.reverse();
}
