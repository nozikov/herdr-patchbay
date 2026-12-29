import { parse } from "../words.js";
import { read } from "./permission-screen.js";

export { read };
export { wordsFor } from "./permission-words.js";

const SEEN_END_MIN = 40;
const KEYS_MAX = 9;
const LEFT_OUT = /^\s*(?:…|\.\.\.)?\s*\+?\d+ (?:more )?lines?\b|^\s*(?:…|\.\.\.)\s*$/;
const NUMBER = /^ *\d+ /;
const WRAP_SLACK = 8;

export function callsOf(line) {
  const blocks = parse(line)?.message?.content;
  return (Array.isArray(blocks) ? blocks : []).filter((b) => b?.type === "tool_use").map((b) => ({ id: String(b.id), name: b.name, input: b.input ?? {} }));
}

const TEXTS = new Map([
  ["Bash", { titles: ["Bash command"], text: (i) => i.command, seen: (code) => code }],
  ["Write", { titles: ["Create file", "Overwrite file"], text: (i) => i.content, seen: (code) => code.map((l) => l.replace(NUMBER, "")) }],
]);

function startOfSeen(lines, full, width) {
  const words = lines.map((l) => l.trim()).filter(Boolean);
  let at = full.trimEnd().length;
  for (let i = words.length - 1; i >= 0; i--) {
    if (!full.slice(0, at).endsWith(words[i])) return -1;
    at -= words[i].length;
    const before = full.slice(0, at).trimEnd().length;
    if (i > 0 && before === at && words[i - 1].length < width - WRAP_SLACK) return -1;
    at = before;
  }
  return at;
}

function fullText(d, call) {
  const kind = TEXTS.get(call.name), text = kind?.text(call.input);
  if (typeof text !== "string" || (d.whole && !kind.titles.includes(d.title))) return null;
  const lines = kind.seen(d.code), start = startOfSeen(lines, text, d.width);
  const fits = d.whole ? start === 0 : start >= 0 && lines.join("").length >= SEEN_END_MIN;
  return fits ? { text, title: d.title ?? kind.titles[0] } : null;
}

export function requestOf(d, pending) {
  if (!d) return null;
  const fitting = pending.map((c) => ({ id: c.id, full: fullText(d, c) })).filter((f) => f.full);
  const found = [...new Map(fitting.map(({ full }) => [full.text, full])).values()];
  const known = found.length === 1 ? found[0] : null, leftOut = d.code.some((l) => LEFT_OUT.test(l));
  const code = known?.text ?? d.code.join("\n"), title = d.title ?? known?.title ?? null;
  return {
    title, about: d.about, code, why: d.why, left: d.left, question: d.question, options: d.options,
    calls: fitting.map((f) => f.id), complete: Boolean(known) || (d.whole && !leftOut),
    key: JSON.stringify([title, d.whole ? d.about : [], code, d.question, d.options]),
  };
}

export const key = (i) => (Number.isInteger(i) && i >= 0 && i < KEYS_MAX ? [String(i + 1)] : null);
