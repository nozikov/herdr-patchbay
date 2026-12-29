import { imagePaths } from "../quote.js";
import { namedFiles, fileKind } from "../pictures.js";
import { offOf } from "../whole-log.js";
import { base } from "../agents/steps.js";
import { pictureRoom, stepPicturesPerRow } from "../ui/picture-look.js";

export const VIEW_SIDE = 1344, SMALL_SIDE = 144;
const OWN_MAX = 6, PER_ROW = 2, STEP_ROWS_MAX = 3;

export const wanted = (chat, item, what, job) => ({ key: `${chat.tail?.path}|${item}|${what}`, job });
const cwdOf = (chat) => chat.t?.foreground?.cwd ?? chat.t?.cwd ?? null;

export const fileWanted = (path) => ({ key: `here|${path}`, here: true, job: { kind: "file", path, side: SMALL_SIDE } });

function namedWanted(chat, item, { src, kind }) {
  return wanted(chat, item, src, { kind: kind === "page" ? "page" : "file", path: src, cwd: cwdOf(chat), side: VIEW_SIDE });
}

export const sentPaths = (x) => (Array.isArray(x.files) ? x.files : imagePaths(x.text)).slice(0, OWN_MAX);

export function withoutPaths(text) {
  const lines = String(text ?? "").split("\n"), sent = new Set(imagePaths(text));
  while (lines.length && (lines.at(-1).trim() === "" || sent.has(lines.at(-1).trim()))) lines.pop();
  return lines.join("\n");
}

function ownWanted(chat, x) {
  const paths = sentPaths(x);
  if (!x.images && !paths.length) return null;
  const off = x.images ? offOf(x.id) : null;
  return wanted(chat, x.id, "own", { kind: "log", log: chat.tail?.path, off, id: "", paths, side: VIEW_SIDE });
}

function stepWanted(chat, s) {
  if (s.pics && s.out !== undefined) return wanted(chat, s.id, s.out, { kind: "log", log: chat.tail?.path, off: s.out, id: s.id, side: SMALL_SIDE });
  if (s.seen && s.out !== undefined) return wanted(chat, s.id, s.seen, { kind: "file", path: s.seen, cwd: cwdOf(chat), side: SMALL_SIDE });
  return null;
}

export const known = (chat, want) => chat.pictures?.get(want.key);

export function onceEach(pics) {
  const seen = new Set();
  return pics.filter((p) => !seen.has(p.path) && seen.add(p.path));
}

export const picsOf = (chat, wants) => wants.flatMap((want) => (known(chat, want)?.pics ?? []).map((p, n) => ({ ...p, n, want })));

export function inPairs(pics, id, more) {
  const rows = [];
  for (let i = 0; i < pics.length; i += PER_ROW) rows.push({ kind: "pics", id: `${id}.${i / PER_ROW}`, pics: pics.slice(i, i + PER_ROW), ...more });
  return rows;
}

const NOTES = { gone: "picture.gone", big: "picture.big", bad: "picture.bad" };
function notesOf(chat, told, id) {
  return told.flatMap(({ want, name }, n) => {
    const note = NOTES[known(chat, want)?.state];
    return note ? [{ kind: "picnote", id: `${id}!${n}`, note, name }] : [];
  });
}

export const pageOf = (chat, src, want, id) => {
  const page = known(chat, want);
  return page?.state === "ok" ? [{ kind: "page", id, name: base(src), file: page.file, shot: page.shot?.path ?? null }] : [];
};

const namedKept = new WeakMap();
function namedIn(parts) {
  if (!namedKept.has(parts)) {
    const shown = parts.flatMap((p) => p.refs ?? []).map((r) => r.src);
    namedKept.set(parts, { shown, files: namedFiles(parts.filter((p) => p.text).map((p) => p.text).join("\n"), shown) });
  }
  return namedKept.get(parts);
}

export const shownFiles = (parts) => { const { shown, files } = namedIn(parts); return [...shown, ...files.map((f) => f.src)]; };

const wantedKept = new WeakMap();
function filesWanted(chat, x, files) {
  const log = chat.tail?.path, cwd = cwdOf(chat), had = wantedKept.get(files);
  if (had && had.log === log && had.cwd === cwd) return had;
  const all = files.map((f) => ({ ...f, want: namedWanted(chat, x.id, f), name: base(f.src) }));
  const now = { log, cwd, all, wants: all.map((f) => f.want) };
  wantedKept.set(files, now);
  return now;
}

export class PictureRows {
  constructor(chat) {
    this.chat = chat;
    this.wants = new Map();
    this.made = [];
    this.sent = [];
  }

  want(item, wants) {
    const had = this.wants.get(item);
    this.wants.set(item, had ? [...had, ...wants] : wants);
  }

  saidRows(x, refs, id) {
    const told = refs.map((r) => ({ want: namedWanted(this.chat, x.id, { src: r.src, kind: "pic" }), name: r.alt || base(r.src) }));
    this.want(x.id, told.map((t) => t.want));
    return [...inPairs(onceEach(picsOf(this.chat, told.map((t) => t.want))), id), ...notesOf(this.chat, told, id)];
  }

  placeOf(x) {
    return this.wants.has(x.id) ? [{ kind: "pics", id: `${x.id}:p`, pics: [] }] : [];
  }

  collect(steps) {
    for (const s of steps) this.made.push(...(s.made ?? []));
  }

  namedRows(x, parts, last) {
    const { shown, files: said } = namedIn(parts), { chat } = this;
    const files = last && this.made.length ? [...said, ...this.madeFiles([...shown, ...said.map((f) => f.src), ...this.sent])] : said;
    if (!files.length) return [];
    const { all, wants } = filesWanted(chat, x, files);
    this.want(x.id, wants);
    if (!wants.some((want) => known(chat, want))) return [];
    const pics = all.filter((f) => f.kind === "pic");
    return [...inPairs(onceEach(picsOf(chat, pics.map((f) => f.want))), `${x.id}:f`),
      ...all.filter((f) => f.kind === "page").flatMap((f, n) => pageOf(chat, f.src, f.want, `${x.id}:g${n}`)),
      ...notesOf(chat, pics.filter((f) => f.told), `${x.id}:f`)];
  }

  madeFiles(named) {
    const already = (path) => named.some((src) => src === path || path.endsWith(`/${src.replace(/^(?:\.\/|~\/)/, "")}`));
    const files = [...new Set(this.made)].filter((path) => !already(path)).map((src) => ({ src, kind: fileKind(src), told: false }));
    return files.slice(-OWN_MAX);
  }

  ownRows(x) {
    const want = ownWanted(this.chat, x);
    if (!want) return [];
    this.want(x.id, [want]);
    const pics = onceEach(picsOf(this.chat, [want])), rows = inPairs(pics.slice(0, OWN_MAX), `th:${x.id}`, { side: "user" });
    const sent = Math.max(x.images || 0, sentPaths(x).length), more = sent - Math.min(OWN_MAX, pics.length);
    if (rows.length && more > 0) rows.at(-1).more = more;
    return rows;
  }

  stepRows(x) {
    const wants = x.steps.map((s) => stepWanted(this.chat, s)).filter(Boolean);
    if (!wants.length) return [];
    const perRow = stepPicturesPerRow(pictureRoom(this.chat)), most = perRow * STEP_ROWS_MAX;
    this.want(x.id, wants.slice(0, most));
    const pics = onceEach(picsOf(this.chat, wants.slice(0, most)));
    const rows = [];
    for (let i = 0; i < pics.length; i += perRow) rows.push({ kind: "steppics", id: `sp:${x.id}.${i / perRow}`, pics: pics.slice(i, i + perRow), more: 0 });
    if (rows.length && wants.length > most) rows.at(-1).more = wants.length - most;
    return rows;
  }
}
