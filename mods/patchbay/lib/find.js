import { queryWords } from "./history.js";
import { rankedFiles } from "./find-rank.js";

export { inOrder } from "./find-rank.js";

export const TABS = ["all", "sessions", "files", "history", "tasks", "ideas", "settings"];
export const KINDS = ["sessions", "settings", "tasks", "ideas", "history", "files"];
export const WIDE_TABS = new Set(["all", "files"]);

const textOf = (r) => `${r.title} ${r.sub ?? ""} ${r.meta ?? ""} ${r.key ?? ""}`.toLowerCase();

export const wordsOf = queryWords;

export const foundFor = (query) => wordsOf(query).join(" ");

function matchOne(r, words) {
  if (r.found != null && r.found === words.join(" ")) return true;
  return words.every((w) => textOf(r).includes(w));
}

const isFiles = (rows) => rows[0]?.kind === "files";

export function matches(rows, query, wide = false, cache = {}) {
  const words = wordsOf(query);
  if (isFiles(rows)) return rankedFiles(rows, words, wide, cache).map((x) => x.r);
  return words.length ? rows.filter((r) => matchOne(r, words)) : rows;
}

function score(r, words) {
  const title = r.title.toLowerCase();
  if (words.some((w) => title.startsWith(w))) return 0;
  if (words.some((w) => title.includes(` ${w}`))) return 1;
  return words.some((w) => title.includes(w)) ? 2 : 3;
}

function entriesOf(rows, words, wide, cache) {
  if (isFiles(rows)) return rankedFiles(rows, words, wide, cache);
  return rows.filter((r) => matchOne(r, words)).map((r, i) => ({ r, s: score(r, words), n: 0, p: 0, i }));
}

const LAST_KIND = KINDS.indexOf("files");
const lastKind = (x) => (x.ki === LAST_KIND ? 1 : 0);
const byRank = (a, b) => lastKind(a) - lastKind(b) || a.s - b.s || a.ki - b.ki || a.n - b.n || a.p - b.p || a.i - b.i;

export function allRows(byKind, query, wide, cache = {}) {
  const words = wordsOf(query);
  if (!words.length) return [...(byKind.sessions ?? []), ...(byKind.history ?? [])];
  const found = KINDS.flatMap((k, ki) => entriesOf(byKind[k] ?? [], words, wide, cache).map((x) => ({ ...x, ki })));
  return found.sort(byRank).map((x) => x.r);
}

export function itemsOf(byKind, tab, query, wide, cache = {}) {
  return tab === "all" ? allRows(byKind, query, wide, cache) : matches(byKind[tab] ?? [], query, wide, cache);
}

export function nextTab(tab, delta) {
  const at = TABS.indexOf(tab);
  return TABS[(at + delta + TABS.length) % TABS.length];
}
