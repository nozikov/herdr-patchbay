const BLOCK = /\{(code|noformat)(?::([^}]*))?\}([\s\S]*?)\{\1\}/g;
const QUOTE = /\{quote\}([\s\S]*?)\{quote\}/g;
const HEADING = /^h([1-6])\.\s+(.*)$/;
const LIST = /^([*#]+)\s+(.*)$/;
const INLINE_CODE = /\{\{(.+?)\}\}/g;
const LINK = /\[([^\]|\n]+)\|([^\]\n]+)\]/g;
const BOLD = /(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g;
const ITALIC = /(?<![\w_])_(?=\S)([^_\n]+?)(?<=\S)_(?![\w_])/g;
const LANGUAGE = /^[A-Za-z0-9+#-]+$/;
const HOLD = "\uE000";
const HELD = /\uE000(\d+)\uE000/g;

function fence(text, lang) {
  const body = text.replace(/^\n/, "").replace(/\n$/, "");
  const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map((run) => run.length));
  const mark = "`".repeat(longest + 1);
  return `${mark}${LANGUAGE.test(lang ?? "") ? lang : ""}\n${body}\n${mark}`;
}

function splitBlocks(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(BLOCK)) {
    parts.push({ text: text.slice(last, m.index) }, { code: fence(m[3], m[2]) });
    last = m.index + m[0].length;
  }
  parts.push({ text: text.slice(last) });
  return parts;
}

function inline(line) {
  const held = [];
  const hold = (md) => `${HOLD}${held.push(md) - 1}${HOLD}`;
  const out = line
    .replace(INLINE_CODE, (_, code) => hold(`\`${code}\``))
    .replace(LINK, (_, label, url) => hold(`[${label}](${url})`))
    .replace(BOLD, "**$1**")
    .replace(ITALIC, "*$1*");
  return out.replace(HELD, (_, i) => held[Number(i)]);
}

function lineToMarkdown(line) {
  const head = HEADING.exec(line);
  if (head) return `${"#".repeat(Number(head[1]))} ${inline(head[2])}`;
  const item = LIST.exec(line);
  if (!item) return inline(line);
  const marks = item[1];
  const marker = marks.endsWith("#") ? "1." : "-";
  return `${"  ".repeat(marks.length - 1)}${marker} ${inline(item[2])}`;
}

const quoted = (text) => text.replace(QUOTE, (_, inner) => inner.replace(/^\n|\n$/g, "").split("\n").map((l) => `\uE001${l}`).join("\n"));

function proseToMarkdown(text) {
  return quoted(text).split("\n").map((line) => {
    const isQuote = line.startsWith("\uE001");
    const md = lineToMarkdown(isQuote ? line.slice(1) : line);
    return isQuote ? `> ${md}` : md;
  }).join("\n");
}

export function wikiToMarkdown(text) {
  const source = typeof text === "string" ? text.replace(/\r\n?/g, "\n") : "";
  return splitBlocks(source).map((p) => p.code ?? proseToMarkdown(p.text)).join("");
}
