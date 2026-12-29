const BOX_RULE = /^─{30,}$/;
const HERDR_NOTE = /^\[hc\] /;
const FOOTER_LINES_MAX = 4;
const PLACEHOLDER = /^[A-Z][^\n]* \([^()\n]* to cycle\)$/;

export const quit = "/exit";

export function box(text) {
  const ls = String(text ?? "").split("\n").map((l) => l.trimEnd()).filter((l) => !HERDR_NOTE.test(l));
  const bottom = ls.findLastIndex((l) => BOX_RULE.test(l));
  const top = ls.slice(0, Math.max(bottom, 0)).findLastIndex((l) => BOX_RULE.test(l));
  if (top < 0 || ls.slice(bottom + 1).filter(Boolean).length > FOOTER_LINES_MAX) return null;
  const [first = "", ...rest] = ls.slice(top + 1, bottom);
  if (!first.startsWith(">")) return null;
  const words = [first.slice(1), ...rest].map((l) => l.trim()).join("\n").trim();
  return PLACEHOLDER.test(words) ? "" : words;
}

export const quiet = (text) => box(text) === "";

export const steer = Object.freeze({ offer: /alt\+m to send immediately/i, keys: Object.freeze(["alt+m"]) });

export const stopKeys = Object.freeze({ clear: Object.freeze(["ctrl+u"]) });
