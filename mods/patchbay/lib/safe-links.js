const SAFE_DEST = /^https?:/i;
const SAFE_AUTOLINK = /^<https?:\/\/[!-;=?-Z\\^_a-~]*>/i;
const ODD_SPACE = /[^\S \t]/;
const FENCE_LIKE = /^[\s>*+\-\d.)]*(?:`{3}|~{3})/;
const OPENER = /^(`{3,})[^`]*$/;
const CLOSER = /^(`{3,})[ \t]*$/;
const BLANK = /^[ \t]*$/;
const TABLE_MARK = "|";
const ESCAPED_LT = "&lt;";
const SIMPLE_LINK = /(?<![\\`])(!?)\[([^[\]`\\\n]*)\]\(((?:[^()\s`]|\([^()\s`]*\))*)(?:\s+"[^"\n`]*")?\)(?!`)/g;
const TICK = "`";
const LINK_OR_MATH = /\]\(<?https?:|\$/i;

const isSafe = (dest) => (dest.startsWith("<") ? SAFE_AUTOLINK : SAFE_DEST).test(dest);

function angle(s, at) {
  const auto = SAFE_AUTOLINK.exec(s.slice(at));
  if (auto) return [auto[0], at + auto[0].length];
  return [ESCAPED_LT, at + 1];
}

function step(s, at) {
  const pair = s.slice(at, at + 2);
  if (s[at] === "\\") return [pair, at + 2];
  if (s[at] === "<") return angle(s, at);
  if (pair === "![") return ["!\\[", at + 2];
  if (pair === "]:") return ["]\\:", at + 2];
  if (pair === "](") return [isSafe(s.slice(at + 2)) ? pair : "]\\(", at + 2];
  return [s[at], at + 1];
}

function defuse(line) {
  let out = "";
  for (let at = 0; at < line.length;) {
    const [text, end] = step(line, at);
    out += text;
    at = end;
  }
  return out;
}

const readable = (line) => line.replace(SIMPLE_LINK, (all, bang, label, dest) => (bang || !isSafe(dest) ? label : all));
const edge = (nextToCode) => (nextToCode ? TICK : " ");
const pretty = (seg, left, right) => defuse(readable(`${edge(left)}${seg}${edge(right)}`).slice(1, -1));
const plain = (seg) => defuse(seg);

function tickRun(s, at) {
  let end = at;
  while (s[end] === TICK) end++;
  return end - at;
}

function closerOf(s, from, n) {
  for (let j = s.indexOf(TICK, from); j >= 0; j = s.indexOf(TICK, j + tickRun(s, j))) if (tickRun(s, j) === n) return j;
  return -1;
}

function codeSpans(s) {
  const spans = [];
  for (let at = 0; at < s.length;) {
    if (s[at] !== TICK) {
      at += s[at] === "\\" ? 2 : 1;
      continue;
    }
    const n = tickRun(s, at);
    const close = closerOf(s, at + n, n);
    if (close >= 0) spans.push([at, close + n]);
    at = close >= 0 ? close + n : at + n;
  }
  return spans;
}

function keptSpans(line, tainted) {
  const kept = [];
  let from = 0;
  let dirty = tainted;
  for (const [s, e] of codeSpans(line)) {
    dirty = dirty || LINK_OR_MATH.test(line.slice(from, s));
    if (dirty || line.slice(0, e).includes(TABLE_MARK)) continue;
    kept.push([s, e]);
    from = e;
  }
  return { kept, dirty: dirty || LINK_OR_MATH.test(line.slice(from)) };
}

function spanned(line, kept, seg) {
  let out = "";
  let from = 0;
  for (const [s, e] of kept) {
    out += seg(line.slice(from, s), from > 0, true) + line.slice(s, e).replaceAll("]:", "]\\:");
    from = e;
  }
  return out + seg(line.slice(from), from > 0, false);
}

function filterLine(line, kept) {
  if (FENCE_LIKE.test(line)) return defuse(line);
  const nice = spanned(line, kept, pretty);
  return FENCE_LIKE.test(nice) ? spanned(line, kept, plain) : nice;
}

const simpleFences = (lines) => lines.every((l) => !FENCE_LIKE.test(l) || (OPENER.test(l) && !ODD_SPACE.test(l)));

function codeLines(lines) {
  const code = new Set();
  if (!simpleFences(lines)) return code;
  const noTables = !lines.some((l) => l.includes(TABLE_MARK));
  const fresh = (i) => noTables || i === 0 || BLANK.test(lines[i - 1]) || code.has(i - 1);
  let open = 0;
  let trusted = true;
  lines.forEach((line, i) => {
    if (open) {
      if (trusted) code.add(i);
      const close = CLOSER.exec(line);
      if (close && close[1].length >= open) open = 0;
      return;
    }
    const start = OPENER.exec(line);
    if (!start) return;
    open = start[1].length;
    trusted = trusted && fresh(i);
    if (trusted) code.add(i);
  });
  return code;
}

function sameLineOnly(lines, code) {
  const prose = lines.map((l, i) => (code.has(i) ? "" : l)).join("\n");
  return codeSpans(prose).every(([s, e]) => !prose.slice(s, e).includes("\n"));
}

export function safeLinks(text) {
  const lines = (typeof text === "string" ? text : "").replace(/\r\n?/g, "\n").split("\n");
  const code = codeLines(lines);
  const inline = sameLineOnly(lines, code);
  let tainted = false;
  return lines.map((line, i) => {
    if (code.has(i) || BLANK.test(line)) tainted = false;
    if (code.has(i)) return line;
    const spans = inline ? keptSpans(line, tainted) : { kept: [], dirty: true };
    tainted = spans.dirty;
    return filterLine(line, spans.kept);
  }).join("\n");
}
