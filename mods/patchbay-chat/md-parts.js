import { splitPictures } from "./pictures.js";
import { splitQuotes } from "./said-text.js";

const FENCE_OPENS = /^```([^`]*)$/;
const FENCE_CLOSES = /^```[ \t]*\r?$/;

function fences(input) {
  const lines = String(input ?? "").split("\n"), parts = [];
  let words = [];
  const flush = () => {
    const text = words.join("\n").trim();
    if (text) parts.push({ type: "md", text });
    words = [];
  };
  const closers = lines.flatMap((line, i) => (FENCE_CLOSES.test(line) ? [i] : []));
  for (let i = 0; i < lines.length; i++) {
    const opened = FENCE_OPENS.exec(lines[i]), end = opened ? closers.find((at) => at >= i + 2) : undefined;
    if (end === undefined) { words.push(lines[i]); continue; }
    flush();
    parts.push({ type: "code", lang: opened[1].trim(), code: lines.slice(i + 1, end).join("\n") });
    i = end;
  }
  flush();
  return parts;
}

const inWords = ({ text }) => splitPictures(text).flatMap((part) => (part.type === "md" ? splitQuotes(part.text) : part));

export const mdParts = (input) => fences(input).flatMap((part) => {
  if (part.type === "md") return inWords(part);
  return part.lang.toLowerCase() === "mermaid" ? { type: "diagram", code: part.code } : part;
});
