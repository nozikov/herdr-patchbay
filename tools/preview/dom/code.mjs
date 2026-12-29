import { FONTS } from "./style.mjs";
import { esc } from "./markdown.mjs";

const KEYWORDS = new Set(("abstract assert break case catch class const continue default do else enum export extends final finally for " +
  "from function if implements import instanceof interface let new package private protected public record return static super " +
  "switch synchronized this throw throws try var void volatile while yield async await of in typeof").split(" "));
const CONSTANTS = new Set(["true", "false", "null", "undefined"]);
const TOKEN = /(\/\/.*$|\/\*.*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|@[A-Za-z_]\w*|\b\d[\d_.]*[lLfF]?\b|[A-Za-z_$][\w$]*)/g;

function roleOf(tok, rest) {
  if (tok.startsWith("//") || tok.startsWith("/*")) return "comment";
  if (tok.startsWith("\"") || tok.startsWith("'")) return "string";
  if (tok.startsWith("@")) return "constant";
  if (/^\d/.test(tok)) return "number";
  if (KEYWORDS.has(tok)) return "keyword";
  if (CONSTANTS.has(tok)) return "constant";
  if (/^\s*\(/.test(rest)) return "function";
  if (/^[A-Z]/.test(tok)) return "type";
  return null;
}

function lineHtml(line, syntax) {
  let out = "", at = 0;
  for (const m of line.matchAll(TOKEN)) {
    out += esc(line.slice(at, m.index));
    const role = roleOf(m[0], line.slice(m.index + m[0].length)), color = role ? syntax[role] : null;
    out += color ? `<span style="color:${color}">${esc(m[0])}</span>` : esc(m[0]);
    at = m.index + m[0].length;
  }
  return out + esc(line.slice(at));
}

const MONO_FONT = FONTS["JetBrains Mono"].replaceAll("\"", "'");
const COLOURED = (state) => state.syntax && !["md", "markdown"].includes(state.language);

export function editorHtml(state) {
  const lines = state.value().split("\n"), syntax = state.syntax ?? {}, colour = COLOURED(state);
  const numbers = state.line_numbers !== false;
  const rows = lines.map((l, i) => {
    const gutter = numbers ? `<span style="display:inline-block;width:44px;padding-right:16px;text-align:right;opacity:.45;flex:none">${i + 1}</span>` : "";
    return `<div style="display:flex;white-space:pre;min-height:18px">${gutter}<span>${colour ? lineHtml(l, syntax) : esc(l)}</span></div>`;
  }).join("");
  return `<div style="font-family:${MONO_FONT};font-size:${state.font_size ?? 12}px;line-height:18px;padding:6px 0;overflow:hidden">${rows}</div>`;
}
