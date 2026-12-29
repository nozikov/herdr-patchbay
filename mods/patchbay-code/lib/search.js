const IDENT_CHAR = /[A-Za-z0-9_$]/;
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const ESCAPE = /[.*+?^${}()|[\]\\]/g;
const TYPE = "(?:[A-Z_$][A-Za-z0-9_$<>,.\\[\\]*?]*|int|long|short|byte|char|boolean|float|double|void)";
const TEST_RE = /(^|\/)src\/test\/|(Test|Tests|Spec|IT)\.\w+$|\.test\.\w+$/;

export const SEARCH = Object.freeze({ timeout: 3000, cap: 200 });

export function wordAt(text, offset) {
  if (typeof text !== "string" || !Number.isInteger(offset) || offset < 0 || offset > text.length) return null;
  let start = offset;
  let end = offset;
  while (start > 0 && IDENT_CHAR.test(text[start - 1])) start -= 1;
  while (end < text.length && IDENT_CHAR.test(text[end])) end += 1;
  const word = text.slice(start, end);
  if (!IDENT.test(word)) return null;
  return { word, start, end };
}

const esc = (s) => s.replace(ESCAPE, "\\$&");

export function declarationRegex(word) {
  const w = esc(String(word ?? ""));
  const cls = `(?:class|interface|enum|record)\\s+${w}(?:[^A-Za-z0-9_$]|$)`;
  const method = `${TYPE}\\s+${w}\\s*\\(`;
  const fn = `(?:function|func|fun|def)\\s+${w}\\s*\\(`;
  const variable = `(?:const|let|var|val)\\s+${w}\\s*=`;
  const field = `${TYPE}\\s+${w}\\s*[;=]`;
  return `(?:${cls}|${method}|${fn}|${variable}|${field})`;
}

export function isDeclaration(hit, word) {
  const text = typeof hit === "string" ? hit : hit?.text;
  if (typeof text !== "string" || text.length === 0) return false;
  return new RegExp(declarationRegex(word)).test(text);
}

export function parseRg(stdout, root) {
  if (typeof stdout !== "string" || stdout.length === 0) return [];
  const base = String(root ?? "").replace(/\/+$/, "");
  const hits = [];
  for (const raw of stdout.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const m = /^(.*?):(\d+):(\d+):(.*)$/.exec(line);
    if (!m) continue;
    const lineNo = Number(m[2]);
    if (!Number.isInteger(lineNo)) continue;
    let path = m[1];
    if (base && path.startsWith(`${base}/`)) path = path.slice(base.length + 1);
    hits.push({ path, line: lineNo, text: m[4] });
  }
  return hits;
}

const dirOf = (path) => {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
};
export const isTestPath = (path) => TEST_RE.test(String(path ?? ""));

export function rankHits(hits, fromPath) {
  const from = String(fromPath ?? "");
  const fromDir = dirOf(from);
  const key = (hit) => {
    const path = String(hit.path ?? "");
    return [path === from ? 0 : 1, dirOf(path) === fromDir ? 0 : 1, isTestPath(path) ? 1 : 0, path, hit.line ?? 0];
  };
  return [...hits].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i += 1) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });
}
