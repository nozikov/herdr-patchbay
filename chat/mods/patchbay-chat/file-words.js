const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/, TOP_WORDS = /^(?!\s|[-*+]\s|\d{1,9}[.)]\s|\||>)/;
const MARKER_ONLY = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s*)?$/;

const parts = (path) => path.split("/").filter(Boolean);
const nameOf = (path) => parts(path).pop() ?? path;

export function shortNames(paths) {
  const all = [...new Set(paths)], seen = new Map();
  for (const p of all) seen.set(nameOf(p), (seen.get(nameOf(p)) ?? 0) + 1);
  return new Map(all.map((p) => [p, seen.get(nameOf(p)) > 1 ? parts(p).slice(-2).join("/") : nameOf(p)]));
}

function blocksOf(text) {
  const blocks = [];
  let lines = [], at = 0, from = 0, listed = false, gap = false;
  const close = () => { if (lines.some((l) => l.text.trim())) blocks.push({ from, lines }); lines = []; listed = false; };
  for (const line of text.split("\n")) {
    if (gap && line.trim() && (TOP_WORDS.test(line) || !listed)) { close(); from = at; }
    if (LIST_ITEM.test(line)) listed = true;
    lines.push({ at, text: line });
    gap = !line.trim();
    at += line.length + 1;
  }
  close();
  return blocks;
}

function shortLine(line, named, names) {
  let out = "", at = 0;
  for (const p of named) {
    const from = p.at - line.at;
    if (from < at) continue;
    out += line.text.slice(at, from) + (p.words ?? `\`${names.get(p.src)}${p.line ? `:${p.line}` : ""}\``);
    at = p.end - line.at;
  }
  return out + line.text.slice(at);
}

function onlyFiles(line, named) {
  let rest = line.text;
  for (const p of [...named].reverse()) rest = rest.slice(0, p.at - line.at) + rest.slice(p.end - line.at);
  return named.length > 0 && MARKER_ONLY.test(rest.replace(/[,;]/g, ""));
}

function lineOf(line, named, shown) {
  const files = named.filter((p) => shown(p.src)), only = files.length === named.length && onlyFiles(line, named);
  return { line, named, files, only, item: LIST_ITEM.test(line.text) };
}

function pieceOf(block, named, names, shown) {
  const lines = block.lines.map((l) => lineOf(l, named.filter((p) => p.at >= l.at && p.at < l.at + l.text.length), shown));
  const first = lines.findIndex((l) => l.item), list = first < 0 ? [] : lines.slice(first);
  const onlyListed = list.every((l) => l.only || !l.line.text.trim());
  const kept = lines.filter((l) => !(l.only && onlyListed));
  return { text: kept.map((l) => shortLine(l.line, l.named, names)).join("\n").trimEnd(), files: lines.flatMap((l) => l.files) };
}

function joined(pieces) {
  const out = [];
  for (const p of pieces) {
    const last = out.at(-1);
    if (last && !last.files.length && p.text) Object.assign(last, { text: `${last.text}\n\n${p.text}`, files: p.files });
    else out.push(p);
  }
  return out;
}

export function withFiles(text, paths, found, taken) {
  const there = paths.filter((p) => found[p.src]);
  if (!there.length) return [{ text, files: [] }];
  const names = shortNames(there.map((p) => p.src)), seen = new Set(taken), blocks = blocksOf(text);
  return joined(blocks.map((block, i) => {
    const end = blocks[i + 1]?.from ?? text.length + 1, before = new Set(seen);
    const { text: words, files } = pieceOf(block, there.filter((p) => p.at >= block.from && p.at < end), names, (src) => !before.has(src));
    const first = files.filter((f) => !seen.has(f.src) && seen.add(f.src));
    return { text: words, files: first.map((f) => ({ src: f.src, line: f.line, name: names.get(f.src) })) };
  }));
}
