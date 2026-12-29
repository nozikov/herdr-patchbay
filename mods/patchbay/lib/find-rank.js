import { MAX_FILE_ROWS } from "./find-files.js";

const NONE = -1;

export function inOrder(name, word) {
  let at = 0;
  for (let k = 0; k < word.length; k += 1) {
    at = name.indexOf(word[k], at);
    if (at < 0) return false;
    at += 1;
  }
  return true;
}

const isUpper = (ch) => ch !== ch.toLowerCase();
const isLower = (ch) => ch !== ch.toUpperCase();
const isDigit = (ch) => ch >= "0" && ch <= "9";
const isWordChar = (ch) => isUpper(ch) || isLower(ch) || isDigit(ch);

function startsWord(title, i) {
  const ch = title[i], prev = title[i - 1];
  if (i === 0) return true;
  if (!isWordChar(ch)) return false;
  if (!isWordChar(prev)) return true;
  return isUpper(ch) && (!isUpper(prev) || isLower(title[i + 1] ?? ""));
}

function wordStarts(title) {
  const starts = [];
  for (let i = 0; i < title.length; i += 1) if (startsWord(title, i)) starts.push(i);
  return starts;
}

function common(lower, from, end, word, at) {
  let k = 0;
  while (at + k < word.length && from + k < end && lower[from + k] === word[at + k]) k += 1;
  return k;
}

function humpFrom(lower, starts, word, at, first) {
  if (at === word.length) return true;
  for (let s = first; s < starts.length; s += 1) {
    const end = starts[s + 1] ?? lower.length;
    for (let k = common(lower, starts[s], end, word, at); k > 0; k -= 1) {
      if (humpFrom(lower, starts, word, at + k, s + 1)) return true;
    }
  }
  return false;
}

export const humps = (title, lower, word) => humpFrom(lower, wordStarts(title), word, 0, 0);

const lowerOf = (r) => r.lower ?? r.title.toLowerCase();
const startsAll = (r, words) => words.every((w) => lowerOf(r).startsWith(w));
const humpsAll = (r, words) => words.every((w) => lowerOf(r).startsWith(w) || humps(r.title, lowerOf(r), w));
const insideAll = (r, words) => words.every((w) => lowerOf(r).includes(w) || humps(r.title, lowerOf(r), w));

function scoreIf(r, words, beats) {
  if (startsAll(r, words)) return 0;
  if (!beats(1)) return NONE;
  if (humpsAll(r, words)) return 1;
  if (!beats(2)) return NONE;
  return insideAll(r, words) ? 2 : 3;
}

export const fileScore = (r, words) => scoreIf(r, words, () => true);

export const byFileRank = (a, b) => a.s - b.s || a.n - b.n || a.p - b.p || a.i - b.i;

const entryOf = (r, s, i) => ({ r, s, n: r.title.length, p: (r.path ?? r.title).length, i });

function insertAt(top, entry) {
  let lo = 0, hi = top.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (byFileRank(top[mid], entry) <= 0) lo = mid + 1;
    else hi = mid;
  }
  top.splice(lo, 0, entry);
  if (top.length > MAX_FILE_ROWS) top.pop();
}

const ahead = (s, r, worst) => (s - worst.s || r.title.length - worst.n || (r.path ?? r.title).length - worst.p) < 0;

function bestOf(pool, words) {
  const top = [];
  pool.forEach((r, i) => {
    const worst = top.length >= MAX_FILE_ROWS ? top[top.length - 1] : null;
    const beats = (s) => !worst || ahead(s, r, worst);
    const s = scoreIf(r, words, beats);
    if (s !== NONE && beats(s)) insertAt(top, entryOf(r, s, i));
  });
  return top;
}

const extendsWords = (old, words) => Array.isArray(old) && words.length >= old.length && old.every((w, i) => words[i].startsWith(w));

export function filePool(rows, words, wide, cache) {
  const narrow = cache.rows === rows && cache.wide === wide && extendsWords(cache.words, words);
  const from = narrow ? cache.pool : rows;
  const pool = from.filter((r) => (wide || !r.outside) && words.every((w) => inOrder(lowerOf(r), w)));
  Object.assign(cache, { rows, wide, words, pool, scanned: from.length });
  return pool;
}

export function rankedFiles(rows, words, wide, cache) {
  const key = words.join(" ");
  const last = cache.ranked;
  if (last && last.rows === rows && last.wide === wide && last.key === key) return last.entries;
  const pool = filePool(rows, words, wide, cache);
  const entries = words.length ? bestOf(pool, words) : pool.slice(0, MAX_FILE_ROWS).map((r, i) => entryOf(r, 0, i));
  cache.ranked = { rows, wide, key, entries };
  return entries;
}
