const PICTURE_EXT = "png|jpe?g|gif|webp|svg", PAGE_EXT = "html?";
const PICTURE = new RegExp(`\\.(?:${PICTURE_EXT})$`, "i"), PAGE = new RegExp(`\\.${PAGE_EXT}$`, "i");
const NAMED_PICTURES_MAX = 6, NAMED_PAGES_MAX = 3;

export function fileKind(path) {
  if (PAGE.test(path)) return "page";
  return PICTURE.test(path) ? "pic" : null;
}

const CODE_OR_PICTURE = /`[^`\n]{1,400}`|!\[([^\]\n]{0,500})\]\(\s{0,9}(<[^>\n]{0,400}>|[^)\s]{1,400})(?:\s{1,9}(?:"[^"\n]{0,500}"|'[^'\n]{0,500}'))?\s{0,9}\)|<img\b[^>]{0,500}>|!\[|<img\b/gi;
const HAS_PICTURE = /!\[|<img\b/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const PLACE = "\uE000";
const ONLY_MARKERS = /^[\s>*+-]*$/;

function plainTarget(target) {
  const bare = target.replace(/^<|>$/g, "").replace(/^file:\/\//i, "");
  try { return decodeURIComponent(bare); } catch { return bare; }
}

const attrOf = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((v) => v !== undefined) ?? "";

function linkOrWords(alt, target) {
  if (!/^https?:/i.test(target)) return alt;
  return `[${alt.trim() || target}](${target})`;
}

function pictureLine(line) {
  const refs = [];
  const take = (alt, raw) => {
    const target = plainTarget(raw);
    if (!target || SCHEME.test(target) || target.startsWith("//")) return linkOrWords(alt, target);
    refs.push({ src: target, alt });
    return PLACE;
  };
  const text = line.replace(CODE_OR_PICTURE, (all, alt, target) => {
    if (all[0] === "`") return all;
    if (target !== undefined) return take(alt, target);
    if (all === "![") return "[";
    return all.endsWith(">") ? take(attrOf(all, "alt"), attrOf(all, "src")) : "&lt;img";
  });
  if (refs.length && ONLY_MARKERS.test(text.replaceAll(PLACE, ""))) return { text: null, refs };
  let n = 0;
  return { text: text.replaceAll(PLACE, () => refs[n++]?.alt ?? ""), refs };
}

export function splitPictures(input) {
  if (!HAS_PICTURE.test(input)) return [{ type: "md", text: input }];
  const out = [];
  let lines = [], inline = [];
  const flush = () => {
    const text = lines.join("\n").trim();
    if (text) out.push({ type: "md", text });
    if (inline.length) addPictures(out, inline);
    lines = []; inline = [];
  };
  for (const line of input.split("\n")) {
    const { text, refs } = pictureLine(line);
    if (text === null) { flush(); addPictures(out, refs); continue; }
    lines.push(text);
    inline.push(...refs);
  }
  flush();
  return out;
}

function addPictures(out, refs) {
  const last = out.at(-1);
  if (last?.type === "pics") last.refs.push(...refs);
  else out.push({ type: "pics", refs: [...refs] });
}

export function quietPictures(input) {
  const text = String(input ?? "");
  if (!HAS_PICTURE.test(text)) return text;
  return text.split("\n").map((line) => {
    const { text: words, refs } = pictureLine(line);
    return words ?? refs.map((r) => r.alt || r.src).join(" ");
  }).join("\n");
}

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s)>\]]+/gi, FILE_SCHEME = /^file:\/\/|(?<=[\s`(<])file:\/\//gi;
const IN_CODE = /`([^`\n]{1,400})`/g, IN_LINK = /\]\(\s{0,9}(<[^>\n]{0,400}>|[^)\s]{1,400})\)/g;
const BARE = new RegExp(`(?:^|[\\s(«"'])([^\\s\`"'()<>«»\\[\\]|*{}$]{1,400}\\.(?:${PICTURE_EXT}|${PAGE_EXT}))(?=$|[\\s),.;:!?»"'])`, "gim");
const BARE_ROOTED = /(?<=^|[\s(«"'])~?\/[^\s`"'()<>«»[\]|*{}$\\]{1,400}/gm;
const NOT_ONE_FILE = /[*{}$<>|\n]/;
const isRooted = (path) => /^~?\//.test(path);
const blank = (all) => all.replace(/[^\n]/g, " ");

function linksAndCode(text) {
  const plain = String(text ?? "").replace(FILE_SCHEME, blank).replace(URL_IN_TEXT, blank);
  const links = [...plain.matchAll(IN_LINK)].map((m) => ({ at: m.index, end: m.index + m[0].length, link: true, src: plainTarget(m[1]) }));
  const noLinks = plain.replace(IN_LINK, blank);
  const coded = [...noLinks.matchAll(IN_CODE)].map((m) => ({ at: m.index, end: m.index + m[0].length, src: m[1].trim() })).filter(({ src }) => isRooted(src) || !/\s/.test(src));
  return { found: [...links, ...coded], rest: noLinks.replace(IN_CODE, blank) };
}

const inOrder = (found) => found.sort((a, b) => a.at - b.at).filter(({ src }) => !SCHEME.test(src) && !NOT_ONE_FILE.test(src));

const MAY_NAME_ONE = new RegExp(`\\.(?:${PICTURE_EXT}|${PAGE_EXT})|%`, "i");

function candidates(text) {
  if (!MAY_NAME_ONE.test(text)) return [];
  const { found, rest } = linksAndCode(text);
  const bare = [...rest.matchAll(BARE)].map((m) => ({ at: m.index, src: m[1] }));
  return inOrder([...found, ...bare]).map(({ src }) => src).filter(fileKind);
}

const FENCED = /^[ \t]*(?:[-*+][ \t]+)?(`{3}|~{3})/, INDENTED = /^(?: {4}|\t)(?![ \t]*(?:[-*+]|\d{1,9}[.)])[ \t])/;
export function withoutCodeBlocks(text) {
  let fence = null;
  return text.split("\n").map((line) => {
    const mark = FENCED.exec(line)?.[1] ?? null;
    if (fence === null && !mark) return INDENTED.test(line) ? blank(line) : line;
    if (fence === null) fence = mark;
    else if (mark === fence) fence = null;
    return blank(line);
  }).join("\n");
}

const NAMED_PATHS_MAX = 60;
const LINE_AT_END = /(?::(\d{1,7})(?::\d{1,7})?|#L(\d{1,7})(?:-L?\d{1,7})?)$/, SENTENCE_END = /[.,;:!?…]{1,9}$/;
const DEEP_ENOUGH = /^(?:~\/[^/]|\/[^/]+\/[^/])/;

const linkWords = (words) => (isRooted(words.replace(/^`/, "")) ? null : words);

function placed(text, found) {
  const line = LINE_AT_END.exec(found.src), src = line ? found.src.slice(0, line.index) : found.src;
  const from = found.link ? text.lastIndexOf("[", found.at) : found.at;
  const at = !found.link && text.slice(Math.max(0, from - 7), from).toLowerCase() === "file://" ? from - 7 : from;
  return { src, line: line ? Number(line[1] ?? line[2]) : null, at, end: found.end, words: found.link ? linkWords(text.slice(from + 1, found.at)) : null };
}

export function namedPaths(input) {
  const text = String(input ?? "");
  if (!text.includes("/")) return [];
  const { found, rest } = linksAndCode(withoutCodeBlocks(text));
  const bare = [...rest.matchAll(BARE_ROOTED)].map((m) => { const src = m[0].replace(SENTENCE_END, ""); return { at: m.index, end: m.index + src.length, src }; });
  const all = inOrder([...found, ...bare]).slice(0, NAMED_PATHS_MAX).map((f) => placed(text, f)).sort((a, b) => a.at - b.at || b.end - a.end);
  let end = 0;
  return all.filter((p) => { const own = p.at >= end; end = Math.max(end, p.end); return own && DEEP_ENOUGH.test(p.src); });
}

export function namedFiles(text, taken = []) {
  const seen = new Set(taken), left = { pic: NAMED_PICTURES_MAX, page: NAMED_PAGES_MAX }, out = [];
  for (const src of candidates(text)) {
    const kind = fileKind(src);
    if (seen.has(src) || left[kind] === 0) continue;
    seen.add(src);
    left[kind]--;
    out.push({ src, kind, told: isRooted(src) });
  }
  return out;
}

export const madeFile = (path) => (typeof path === "string" && fileKind(path) ? { made: [path] } : {});
export const seenPicture = (path) => (typeof path === "string" && fileKind(path) === "pic" ? { seen: path } : {});
