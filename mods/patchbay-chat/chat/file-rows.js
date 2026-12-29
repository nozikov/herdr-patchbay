import { namedPaths } from "../pictures.js";
import { withFiles } from "../file-words.js";
import { withLinks } from "../links.js";
import { wrapLines } from "./row-size.js";
import { wanted, shownFiles } from "./picture-rows.js";
import { chipLines, CHIP_H, CHIP_PY } from "../ui/files.js";
import { pictureRoom } from "../ui/picture-look.js";
import { COLUMN, LINE_H } from "../ui/look.js";

const SHOWN_MAX = 6, ONE_MORE = 1, READ_AT_ONCE = 6;
const TEXT_MIN_W = 240, TEXT_INSET = 24, WORDS_H = 14;

const piecesKept = new WeakMap(), linksRead = new WeakSet();

const readBefore = (chat, x) => { const had = chat.answerPaths?.get(x.id); return had?.text === x.text ? had : null; };

function readPaths(chat, x, ps) {
  const byPart = ps.map((p) => (p.text ? namedPaths(p.text) : []));
  const now = { text: x.text, byPart, all: [...new Set(byPart.flat().map((p) => p.src))] };
  chat.answerPaths ??= new Map();
  chat.answerPaths.set(x.id, now);
  return now;
}

function wantedThere(chat, x, { all }) {
  return all.length ? [wanted(chat, x.id, `there:${all.join("\n")}`, { kind: "there", paths: all })] : [];
}

function linked({ text, files }, taken) {
  const said = withLinks(text, taken), last = said.at(-1);
  return [...said.slice(0, -1), { ...last, files: [...last.files, ...files] }];
}

function saidWith(p, paths, { found, links }, taken) {
  const files = withFiles(p.text, paths, found, taken), said = links ? files.flatMap((piece) => linked(piece, taken)) : files;
  return p.type === "quote" ? [{ text: p.text, files: said.flatMap((s) => s.files) }] : said;
}

const NOTHING = Object.freeze({});
const hasLinks = (x) => /https?:\/\//i.test(x.text);

function piecesIn(ps, byPart, { found, links }) {
  const kept = piecesKept.get(ps);
  if (kept?.found === found && kept.links === links) return kept;
  const taken = new Set(shownFiles(ps)), pieces = new Map();
  let total = 0;
  for (const [n, p] of ps.entries()) {
    if (!p.text) continue;
    const said = saidWith(p, byPart?.[n] ?? [], { found, links }, taken);
    for (const f of said.flatMap((s) => s.files)) { taken.add(f.src); total++; }
    pieces.set(p, said);
  }
  const now = { found, links, pieces, total };
  piecesKept.set(ps, now);
  return now;
}

export const moreKey = (x) => `files:${x.id}`;

export class FileRows {
  constructor(chat, pictures) {
    this.chat = chat;
    this.pictures = pictures;
    this.plain = Boolean(chat.find?.open);
    this.newest = new Set((chat.shownPart().conv?.items ?? []).filter((x) => x.kind === "agent").slice(-READ_AT_ONCE).map((x) => x.id));
  }

  answer(x, ps) {
    this.now = null;
    if (!String(x.text ?? "").includes("/")) return;
    const { chat } = this, paths = readBefore(chat, x), found = this.foundFiles(x, ps, paths), links = this.linksOf(x, ps);
    if (this.plain || (!found && !links)) return;
    const { pieces, total } = piecesIn(ps, paths?.byPart, { found: found ?? NOTHING, links });
    if (!total && !found) return;
    const all = this.chat.opened.has(moreKey(x)) || total <= SHOWN_MAX + ONE_MORE;
    this.now = { x, found: found ?? NOTHING, pieces, left: all ? total : SHOWN_MAX, more: all ? 0 : total - SHOWN_MAX };
  }

  linksOf(x, ps) {
    if (!hasLinks(x)) return false;
    if (this.newest.has(x.id)) linksRead.add(ps);
    if (linksRead.has(ps)) return true;
    this.pictures.want(x.id, [() => { linksRead.add(ps); this.chat.linksCame = true; return []; }]);
    return false;
  }

  foundFiles(x, ps, paths) {
    const { chat } = this;
    if (!paths) { this.pictures.want(x.id, [() => wantedThere(chat, x, readPaths(chat, x, ps))]); return null; }
    const wants = wantedThere(chat, x, paths);
    if (!wants.length) return null;
    this.pictures.want(x.id, wants);
    return chat.pictures?.get(wants[0].key)?.found ?? null;
  }

  chips(files) {
    const { now, chat } = this, shown = files.slice(0, now.left);
    now.left -= shown.length;
    return shown.map((f) => (f.url ? f : { ...f, dir: now.found[f.src].dir, away: chat.machine ?? null }));
  }

  chipRows(files, id) {
    const { now, chat } = this;
    if (!files.length || !now.left) return [];
    const lines = chipLines(chat, this.chips(files), pictureRoom(chat));
    const rows = lines.map((chips, i) => ({ kind: "files", id: `${id}.${i}`, of: moreKey(now.x), chips, more: 0 }));
    if (!now.left) rows.at(-1).more = now.more;
    return rows;
  }

  words(p, row) {
    const pieces = this.now?.pieces.get(p);
    if (!pieces || (pieces.length === 1 && !pieces[0].files.length && pieces[0].text === row.text)) return [row];
    const out = [], { clip, ...said } = row;
    let left = clip ?? Number.POSITIVE_INFINITY;
    for (const [k, { text, files }] of pieces.entries()) {
      const id = k ? `${row.id}~${k}` : row.id, h = text ? WORDS_H + wrapLines(text, this.textWidth()) * LINE_H : 0;
      if (h >= left) { out.push({ ...said, id: `${id}~`, text, clip: left }); break; }
      if (text) out.push({ ...said, id, text });
      const rows = this.chipRows(files, `${row.id}~f${k}`);
      out.push(...rows);
      left -= h + rows.length * (CHIP_H + 2 * CHIP_PY);
      if (left < LINE_H) break;
    }
    return out;
  }

  textWidth() {
    return Math.max(TEXT_MIN_W, Math.min(this.chat.width, COLUMN)) - TEXT_INSET;
  }
}
