export const RULE = /^\s*─{10,}$/;
export const BOXED = /^\[( |✔)\] (.*)$/;
export const PREVIEW_DIALOG_FOOTER = /· n to add notes ·/;
const WRAPPED_QUESTION_BAR = /^│(?: |$)/;

export function screenLines(text) {
  const ls = String(text).replace(/\u00a0/g, " ").split("\n").map((l) => l.trimEnd()).filter((l) => !l.startsWith("[hc]"));
  while (ls.length && !ls[ls.length - 1]) ls.pop();
  return ls;
}

export function questionText(lines) {
  const kept = lines.map((l) => l.trim()).filter(Boolean);
  const barred = kept.every((l) => WRAPPED_QUESTION_BAR.test(l));
  return (barred ? kept.map((l) => l.replace(WRAPPED_QUESTION_BAR, "").trim()) : kept).join(" ");
}
