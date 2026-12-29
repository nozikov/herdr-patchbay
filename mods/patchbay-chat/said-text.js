import { typed } from "./typed.js";

const FENCE = /^\s{0,3}(`{3}|~{3})/, LISTED_FENCE = /^\s*(?:[-*+]\s+)?(`{3}|~{3})/;
const QUOTED = /^> ?/;
const NEW_BLOCK = /^\s{0,3}(?:[-*+]\s|\d{1,9}[.)]\s|#{1,6}\s|`{3}|~{3}|[-*_]{3}|\|)/;

function fenceAfter(open, line, mark) {
  const found = mark.exec(line)?.[1] ?? null;
  if (open) return found === open ? null : open;
  return found;
}

class Pieces {
  constructor() {
    this.out = [];
    this.lines = [];
    this.type = "md";
    this.fence = null;
  }

  turn(type) {
    if (type === this.type) return;
    this.close();
    this.type = type;
    this.fence = null;
  }

  close() {
    const text = this.lines.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
    if (text) this.out.push({ type: this.type, text: this.type === "quote" ? typed(text) : text });
    this.lines = [];
  }

  carriesOn(line) {
    const last = this.lines.at(-1) ?? "";
    return this.type === "quote" && !this.fence && Boolean(line.trim()) && Boolean(last.trim()) && !NEW_BLOCK.test(last) && !NEW_BLOCK.test(line);
  }

  take(line) {
    const quoted = QUOTED.test(line) && !(this.type === "md" && this.fence);
    if (quoted) this.turn("quote");
    else if (!this.carriesOn(line)) this.turn("md");
    const words = quoted ? line.replace(QUOTED, "") : line;
    this.fence = fenceAfter(this.fence, words, this.type === "quote" ? FENCE : LISTED_FENCE);
    this.lines.push(words);
  }
}

export function splitQuotes(text) {
  if (!/^>/m.test(text)) return [{ type: "md", text }];
  const pieces = new Pieces();
  for (const line of text.split("\n")) pieces.take(line);
  pieces.close();
  return pieces.out.length ? pieces.out : [{ type: "md", text }];
}

const KEPT_FROM = "\uE000", KEPT_TO = "\uE001", KEPT = /\uE000(\d+)\uE001/g, KEPT_SIGNS = /[\uE000\uE001]/g;
const CODE = /(`{1,2})([^`\n]{1,2000})\1/g, ESCAPED = /\\([!-/:-@[-`{-~])/g;
const LINK = /!?\[([^\]\n]{0,1000})\]\(<?([^)\s>]{1,2000})>?(?:\s"[^"\n]{0,500}")?\)/g;
const ADDRESS = /<?(https?:\/\/[^\s<>*)\]]+)>?/g;
const LETTER_BEFORE = String.raw`(?<![\p{L}\p{N}`, LETTER_AFTER = String.raw`(?![\p{L}\p{N}`;
const marked = (mark, times) => new RegExp(String.raw`${LETTER_BEFORE}${mark}])${mark}{${times}}(?![\s${mark}])([^${mark}]{1,4000})(?<!\s)${mark}{${times}}${LETTER_AFTER}${mark}])`, "gu");
const MARKS = [marked("\\*", 1), marked("_", 1), marked("\\*", 2), marked("_", 2), marked("\\*", 3), marked("_", 3), marked("~", 2)];
const withoutMark = (all, words) => (words.includes("\n\n") ? all : words);

function plainInline(text) {
  const kept = [];
  const keep = (words) => `${KEPT_FROM}${kept.push(words) - 1}${KEPT_TO}`;
  let out = text.replace(KEPT_SIGNS, "").replace(CODE, (_all, _mark, code) => keep(code)).replace(ESCAPED, (_all, sign) => keep(sign));
  out = out.replace(LINK, (_all, words, address) => (words === address || !words ? keep(address) : `${words} (${keep(address)})`));
  out = out.replace(ADDRESS, (_all, address) => keep(address));
  for (const mark of MARKS) out = out.replace(mark, withoutMark);
  const back = (words) => words.replace(KEPT, (_all, n) => kept[n]);
  return back(back(out));
}

const plainLine = (line) => line.replace(/^(?:\s{0,3}> ?)+/, "").replace(/^\s{0,3}#{1,6}\s+/, "").replace(/^(\s*)[*+]\s/, "$1- ").replace(/\\$/, "").trimEnd();

export function plainWords(text) {
  const out = [];
  let fence = null, lines = [];
  const close = () => { if (lines.length) out.push(plainInline(lines.join("\n"))); lines = []; };
  for (const line of String(text ?? "").split("\n")) {
    const was = fence;
    fence = fenceAfter(fence, line, LISTED_FENCE);
    if (was === fence && !fence) { lines.push(plainLine(line)); continue; }
    close();
    if (was === fence) out.push(line.trimEnd());
  }
  close();
  return out.join("\n").trim();
}
