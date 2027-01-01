const screenLines = (text) => String(text ?? "").split("\n").map((l) => l.trimEnd());
const FOOTER_LINES_MAX = 4;
const footerFits = (ls, bottom) => ls.slice(bottom + 1).filter((l) => l.trim()).length <= FOOTER_LINES_MAX;
const typedText = (words) => words.map((l) => l.trim()).filter(Boolean).join("\n");

const CODEX_RULE = /^\s*─{10,}$/;
const CODEX_PROMPT = /^\s*›(?=\s|$)\s*/;
const CODEX_PLACEHOLDER = "Ask Codex to do anything";
const boxEnds = (l) => !l.trim() || CODEX_RULE.test(l);

export function codexBox(text) {
  const ls = screenLines(text);
  const start = ls.findLastIndex((l) => CODEX_PROMPT.test(l));
  if (start < 0) return null;
  const after = ls.slice(start + 1).findIndex(boxEnds);
  const end = after < 0 ? ls.length : start + 1 + after;
  if (ls.slice(end).filter((l) => !boxEnds(l)).length > FOOTER_LINES_MAX) return null;
  const typed = typedText([ls[start].replace(CODEX_PROMPT, ""), ...ls.slice(start + 1, end)]);
  return typed === CODEX_PLACEHOLDER ? "" : typed;
}

const OPENCODE_BOTTOM = /^(\s*)╹▀{10,}(?=\s|$)/;
const OPENCODE_PLACEHOLDER = /^Ask anything…/;

function opencodeInside(ls, bottom, indent) {
  const side = `${indent}┃`;
  const inside = [];
  for (let i = bottom - 1; i >= 0 && ls[i].startsWith(side); i--) inside.unshift(ls[i].slice(side.length));
  return inside;
}

const PANEL_APART = 2;
const wordsPast = (width) => (l) => l.slice(width).search(/\S/);

function isPanelBeside(ls, width, { top, bottom }) {
  const starts = ls.map(wordsPast(width)), besideBox = starts.slice(top, bottom + 1).filter((at) => at >= 0);
  if (!besideBox.length) return true;
  const nearest = Math.min(...besideBox), elsewhere = [...starts.slice(0, top), ...starts.slice(bottom + 1)];
  return nearest >= PANEL_APART && elsewhere.some((at) => at >= PANEL_APART && at <= nearest);
}

function opencodeLines(text) {
  const ls = screenLines(text);
  const bottom = ls.findLastIndex((l) => OPENCODE_BOTTOM.test(l));
  if (bottom < 0 || !footerFits(ls, bottom)) return null;
  const [edge, indent] = OPENCODE_BOTTOM.exec(ls[bottom]);
  const inside = opencodeInside(ls.map((l) => l.slice(0, edge.length).trimEnd()), bottom, indent);
  const isWhole = inside.length >= 2 && isPanelBeside(ls, edge.length, { top: bottom - inside.length, bottom });
  return isWhole ? inside : null;
}

export function opencodeBox(text) {
  const inside = opencodeLines(text);
  if (!inside) return null;
  const typed = typedText(inside.slice(0, -1));
  return OPENCODE_PLACEHOLDER.test(typed) ? "" : typed;
}

const OPENCODE_AUTO = /^\s*\S.*\sauto\s+·/;
export const opencodeAuto = (text) => OPENCODE_AUTO.test(opencodeLines(text)?.at(-1) ?? "");
