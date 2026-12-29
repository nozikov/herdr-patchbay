export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code class="mdc">$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  .replace(/(^|[^\w*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a class="mda">$1</a>');

const FENCE = /^\s*```/;
const HEADING = /^ {0,3}#{1,6}(\s|$)/;
const ITEM = /^\s*([-*+]|\d+[.)])\s+/;
const ROW = /^\s*\|/;
const QUOTE = /^\s*>/;

function fence(lines, i) {
  const body = [];
  let j = i + 1;
  for (; j < lines.length && !FENCE.test(lines[j]); j++) body.push(lines[j]);
  return [`<pre class="mdpre">${esc(body.join("\n"))}</pre>`, j + 1];
}
function heading(lines, i) {
  const l = lines[i].trimStart();
  const lv = l.match(/^#+/)[0].length;
  return [`<h${lv} class="mdh">${inline(l.replace(/^#+\s*/, ""))}</h${lv}>`, i + 1];
}
function list(lines, i) {
  const tag = /^\s*\d/.test(lines[i]) ? "ol" : "ul";
  const items = [];
  let j = i;
  for (; j < lines.length && ITEM.test(lines[j]); j++) items.push(`<li>${inline(lines[j].replace(ITEM, ""))}</li>`);
  return [`<${tag} class="mdl">${items.join("")}</${tag}>`, j];
}
function table(lines, i) {
  const rows = [];
  let j = i;
  for (; j < lines.length && ROW.test(lines[j]); j++) {
    if (!/^\s*\|?\s*:?-{2,}/.test(lines[j])) rows.push(lines[j].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
  }
  const cell = (k) => (k ? "td" : "th");
  const tr = (r, k) => `<tr>${r.map((c) => `<${cell(k)}>${inline(c)}</${cell(k)}>`).join("")}</tr>`;
  return [`<table class="mdt">${rows.map(tr).join("")}</table>`, j];
}
function quote(lines, i) {
  const q = [];
  let j = i;
  for (; j < lines.length && QUOTE.test(lines[j]); j++) q.push(inline(lines[j].replace(/^\s*>\s?/, "")));
  return [`<blockquote class="mdq">${q.join("<br>")}</blockquote>`, j];
}

const BLOCKS = [[FENCE, fence], [HEADING, heading], [ITEM, list], [ROW, table], [QUOTE, quote]];
const blockStart = (line) => BLOCKS.find(([re]) => re.test(line))?.[1] ?? null;

function paragraph(lines, i) {
  const p = [];
  let j = i;
  for (; j < lines.length && lines[j].trim() && !blockStart(lines[j]); j++) p.push(inline(lines[j]));
  return [`<p class="mdp">${p.join("<br>")}</p>`, j];
}

export function markdownHtml(md) {
  const lines = String(md ?? "").split("\n");
  const out = [];
  for (let i = 0; i < lines.length;) {
    const block = blockStart(lines[i]) ?? (lines[i].trim() ? paragraph : null);
    if (block) {
      const [html, next] = block(lines, i);
      out.push(html);
      i = next;
    } else i++;
  }
  return out.join("");
}

const LIGHT_ON = "\uE000", LIGHT_OFF = "\uE001", LIGHT_COLOURS_FROM = 0xE100;

export function litHtml(md, lights) {
  const colours = lights.map(([, , colour]) => colour);
  let text = String(md ?? "");
  [...lights.entries()].sort(([, a], [, b]) => b[0] - a[0]).forEach(([i, [from, to]]) => {
    text = text.slice(0, from) + LIGHT_ON + String.fromCharCode(LIGHT_COLOURS_FROM + i) + text.slice(from, to) + LIGHT_OFF + text.slice(to);
  });
  return markdownHtml(text)
    .replace(/\uE000(.)/g, (_all, mark) => `<span style="background:${esc(colours[mark.charCodeAt(0) - LIGHT_COLOURS_FROM])}">`)
    .replaceAll(LIGHT_OFF, "</span>");
}
