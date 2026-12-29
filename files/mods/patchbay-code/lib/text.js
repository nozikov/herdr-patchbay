const MD = /\.(md|markdown)$/i;
const base = (path) => String(path ?? "").split("/").pop();
export const isMarkdown = (path) => MD.test(base(path));

const PAGE = /\.html?$/i;
export const isPage = (path) => PAGE.test(base(path));

export const VIEW_KEY = (path) => `mdview:${path}`;

export const PREVIEW_MAX = 200000;

export function viewFor(path, stored, size = 0) {
  if (!path || !(isPage(path) || (isMarkdown(path) && size <= PREVIEW_MAX))) return null;
  return stored === "source" || stored === "preview" ? stored : "preview";
}

function resolveFrom(dir, rel) {
  const out = dir.split("/").filter(Boolean);
  for (const part of rel.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
}

export function linkTarget(url, from) {
  const u = String(url ?? "").trim();
  if (/^https?:\/\/[^/\s]/i.test(u)) return { kind: "browser", url: u };
  if (!u || !from || /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith("/") || u.startsWith("#")) return { kind: "ignore" };
  let rel = u.split("#")[0].split("?")[0];
  try { rel = decodeURIComponent(rel); } catch { return { kind: "ignore" }; }
  if (!isMarkdown(rel)) return { kind: "ignore" };
  const dir = from.slice(0, from.lastIndexOf("/")) || "/";
  return { kind: "panel", path: resolveFrom(dir, rel) };
}

export function mdParts(input) {
  return fences(input);
}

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

export const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", kt: "java", kts: "java", gradle: "txt", properties: "txt", sh: "bash", rs: "rust", jsx: "js", cjs: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html", markdown: "md" };
export function langOf(name) {
  if (name === "Dockerfile") return "bash";
  const ext = name.includes(".") ? name.split(".").pop() : "txt";
  return LANG[ext] ?? ext;
}

export function clip(text, max, tail) {
  return text.length > max ? `${text.slice(0, max)}\n${tail}` : text;
}

export function lineRange(text, line) {
  if (!Number.isInteger(line) || line < 1) return null;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const nl = text.indexOf("\n", start);
    if (nl < 0) return null;
    start = nl + 1;
  }
  const end = text.indexOf("\n", start);
  return { start, end: end < 0 ? text.length : end };
}
