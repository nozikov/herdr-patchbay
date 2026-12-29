const lines = (text) => String(text ?? "").split("\n").map((l) => l.trimEnd());

const BOX_RULE = /^\s*─{10,}(\s.*\S\s─+)?$/;
const RUNNING_AGENT_LINE = /^\s*[•○●◯◉]\s/;
const FOOTER_LINES_MAX = 4;
const PLACEHOLDER = /^❯\sTry ".*"$/;

export const quit = "/exit";

export function box(text) {
  const ls = lines(text);
  const rules = ls.map((l, i) => (BOX_RULE.test(l) ? i : -1)).filter((i) => i >= 0);
  if (rules.length < 2) return null;
  const bottom = rules[rules.length - 1], top = rules[rules.length - 2];
  if (ls.slice(bottom + 1).filter((l) => l.trim() && !RUNNING_AGENT_LINE.test(l)).length > FOOTER_LINES_MAX) return null;
  const words = ls.slice(top + 1, bottom).filter((l) => l.trim());
  if (!words.length || !/^❯/.test(words[0])) return null;
  if (words.length === 1 && PLACEHOLDER.test(words[0])) return "";
  return [words[0].replace(/^❯[\s\u00a0]*/, ""), ...words.slice(1).map((l) => l.trim())].join("\n").trim();
}

export const quiet = (text) => box(text) === "";

export const steer = Object.freeze({ offer: /ctrl\+enter to send now/i, keys: Object.freeze(["ctrl+enter"]) });

export const stopKeys = Object.freeze({ clear: Object.freeze(["ctrl+c"]) });

export function unwrap(words) {
  const all = String(words ?? "");
  const m = /^<hc from="[^"]*">([\s\S]*)<\/hc>$/.exec(all);
  return m && !m[1].includes("</hc>") && !m[1].includes("<hc from=") ? m[1] : all;
}
