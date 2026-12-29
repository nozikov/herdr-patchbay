import { fileKind } from "../pictures.js";
import { shortNames } from "../file-words.js";
import { base } from "../agents/steps.js";
import { chipLines } from "../ui/files.js";
import { pictureRoom } from "../ui/picture-look.js";
import { wanted, known, onceEach, picsOf, inPairs, pageOf, VIEW_SIDE } from "./picture-rows.js";

const PICTURE_NOTES = { gone: "picture.gone", big: "picture.big", bad: "picture.bad" };
const OTHER_NOTES = { gone: "sent.gone" };
const ROOTED = /^[~/]/;

const fullPath = (chat, path) => {
  const cwd = chat.t?.foreground?.cwd ?? chat.t?.cwd;
  return ROOTED.test(path) || !cwd ? path : `${cwd}/${path}`;
};

function sentWanted(chat, x, path, kind) {
  const of = `${chat.tail?.path}|${x.call}|${path}`;
  return wanted(chat, x.id, path, { kind: "sent", as: kind === "page" ? "page" : "file", path: fullPath(chat, path), side: VIEW_SIDE, of });
}

const note = (id, key, name, icon) => ({ kind: "picnote", id, note: key, name, ...(icon ? { icon } : {}) });

function shownAsPictures(chat, x, files) {
  const all = files.filter((f) => f.kind === "pic");
  const rows = inPairs(onceEach(picsOf(chat, all.map((f) => f.want))), `${x.id}:s`);
  return [...rows, ...all.flatMap((f) => {
    const key = PICTURE_NOTES[known(chat, f.want)?.state];
    return key ? [note(`${x.id}!${f.n}`, key, base(f.path))] : [];
  })];
}

const shownAsPages = (chat, x, files) => files.filter((f) => f.kind === "page").flatMap((f) => {
  const key = OTHER_NOTES[known(chat, f.want)?.state];
  return key ? [note(`${x.id}!${f.n}`, key, base(f.path), "file")] : pageOf(chat, f.path, f.want, `${x.id}:g${f.n}`);
});

function shownAsChips(chat, x, files, found) {
  const there = files.filter((f) => found?.[f.full] !== null);
  const names = shortNames(there.map((f) => f.full));
  const chips = there.map((f) => ({ src: f.full, name: names.get(f.full), line: null, dir: Boolean(found?.[f.full]?.dir), away: chat.machine ?? null }));
  const rows = chipLines(chat, chips, pictureRoom(chat)).map((line, i) => ({ kind: "files", id: `${x.id}:c.${i}`, of: x.id, chips: line, more: 0 }));
  return [...files.filter((f) => found?.[f.full] === null).map((f) => note(`${x.id}!${f.n}`, "sent.gone", base(f.path), "file")), ...rows];
}

export function sentRows(chat, pictures, x) {
  const files = x.files.map((path, n) => ({ path, n, full: fullPath(chat, path), kind: fileKind(path) }));
  const shown = files.filter((f) => f.kind).map((f) => ({ ...f, want: sentWanted(chat, x, f.path, f.kind) }));
  const others = files.filter((f) => !f.kind), paths = others.map((f) => f.full);
  const there = paths.length ? wanted(chat, x.id, `there:${paths.join("\n")}`, { kind: "there", paths }) : null;
  const wants = [...shown.map((f) => f.want), ...(there ? [there] : [])];
  if (wants.length) pictures.want(x.id, wants);
  return [...shownAsPictures(chat, x, shown), ...shownAsPages(chat, x, shown), ...shownAsChips(chat, x, others, there ? known(chat, there)?.found : null)];
}
