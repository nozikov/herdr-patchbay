import { withoutCodeBlocks } from "./pictures.js";
import { withFiles } from "./file-words.js";

const LINKS_MAX = 60, NAME_CHARS = 120;
const WEB = /^https?:\/\/[^\s<>"\\^`{|}\p{Cc}\p{Cf}]{1,4000}$/iu;
const AUTHORITY = /^https?:\/\/[^/?#]*/i, ASCII = /^[\x20-\x7e]*$/;
const IN_CODE = /`[^`\n]{1,400}`/g, DEFINITION = /^ {0,3}\[[^\]\n]{1,200}\]:.*$/gm;
const NAMED = /\[((?:[^[\]\n\\]|\\[^\n]){1,400})\]\(\s{0,9}(<[^<>\n]{1,4000}>|(?:[^()\s<>]|\([^()\s]{0,400}\)){1,4000})(?:\s{1,9}(?:"[^"\n]{0,500}"|'[^'\n]{0,500}'))?\s{0,9}\)/y;
const BEFORE_BARE = /[\w/="'-]/, BARE = /https?:\/\/[^\s<>"'`|\\{}]{1,4000}/iy;
const SENTENCE_END = /[.,;:!?…»”’*]$/, MARKS = /\\(?=[^\w\s])|\*\*|__|[`\p{Cc}\p{Cf}]/gu;
const PAIRS = { ")": "(", "]": "[" };

const blank = (all) => all.replace(/[^\n]/g, " ");
const count = (text, sign) => text.split(sign).length - 1;

export function webAddress(text) {
  if (!WEB.test(text)) return null;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (!url.hostname) return null;
  const site = url.host.replace(/^www\./, ""), rest = text.replace(AUTHORITY, "");
  const plain = ASCII.test(AUTHORITY.exec(text)[0]) && !url.username && !url.password;
  return { url: url.href, site, rest: rest === "/" ? "" : rest, shown: plain ? text : url.href };
}

function withoutEnd(address) {
  let own = address;
  for (;;) {
    const last = own.at(-1), open = PAIRS[last];
    if (!SENTENCE_END.test(own) && !(open && count(own, last) > count(own, open))) return own;
    own = own.slice(0, -1);
  }
}

const nameIn = (words) => {
  const name = words.replace(MARKS, "").replace(/\s+/g, " ").trim().slice(0, NAME_CHARS);
  return /^(?:https?:|www\.)/i.test(name) ? "" : name;
};

function namedAt(m) {
  const to = webAddress(m[2].replace(/^<|>$/g, ""));
  return to && { ...to, src: to.url, at: m.index, end: m.index + m[0].length, name: nameIn(m[1]), words: m[0] };
}

function bareAt(m, text) {
  const own = withoutEnd(m[0]), to = webAddress(own);
  if (!to) return null;
  const end = m.index + own.length, angled = text[m.index - 1] === "<" && text[end] === ">" ? 1 : 0;
  return { ...to, src: to.url, at: m.index - angled, end: end + angled, name: "", words: `[${to.site}](<${own}>)` };
}

function matchAt(regex, text, at) {
  regex.lastIndex = at;
  return regex.exec(text);
}

function placesOf(text, sign) {
  const places = [];
  for (let at = text.indexOf(sign); at >= 0; at = text.indexOf(sign, at + sign.length)) places.push(at);
  return places;
}

function openingOf(text, close) {
  let at = text.lastIndexOf("[", close - 1);
  while (at > 0 && text[at - 1] === "\\") at = text.lastIndexOf("[", at - 1);
  return at;
}

function namedLinks(text, plain) {
  const found = [];
  for (const close of placesOf(text, "](")) {
    const at = openingOf(text, close), m = at >= (found.at(-1)?.end ?? 0) && plain[at] === "[" ? matchAt(NAMED, text, at) : null;
    if (m) found.push({ m, at, end: at + m[0].length });
  }
  return found;
}

function bareLinks(plain, named) {
  const found = [];
  for (const sep of placesOf(plain, "://")) {
    const at = sep - (/s/i.test(plain[sep - 1] ?? "") ? "https" : "http").length;
    if (at < 0 || at < (found.at(-1)?.end ?? 0) || named.some((n) => at >= n.at && at < n.end) || BEFORE_BARE.test(plain[at - 1] ?? "")) continue;
    const m = matchAt(BARE, plain, at);
    if (m) found.push({ m, end: at + m[0].length });
  }
  return found;
}

export function linksIn(input) {
  const text = String(input ?? "");
  if (!/https?:\/\//i.test(text)) return [];
  const said = withoutCodeBlocks(text).replace(DEFINITION, blank), plain = said.replace(IN_CODE, blank);
  const named = namedLinks(said, plain);
  return [...named.map(({ m }) => namedAt(m)), ...bareLinks(plain, named).map(({ m }) => bareAt(m, text))]
    .filter(Boolean).sort((a, b) => a.at - b.at).slice(0, LINKS_MAX);
}

const chipOf = ({ url, shown, site, rest, name }) => ({ src: url, url, shown, ...(name ? { name, note: site } : { name: site, note: rest, glued: true }) });

export function withLinks(text, taken) {
  const links = linksIn(text);
  if (!links.length) return [{ text, files: [] }];
  const chips = new Map();
  for (const link of links) if (!chips.has(link.src)) chips.set(link.src, chipOf(link));
  return withFiles(text, links, Object.fromEntries(links.map((l) => [l.src, true])), taken)
    .map((piece) => ({ text: piece.text, files: piece.files.map((f) => chips.get(f.src)) }));
}
