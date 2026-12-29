import { exec, appHome, openOverlay } from "herdr";
import { PICTURES, PICTURE_DIR } from "../pictures-script.js";
import { pageShot } from "../page-shot.js";
import { layPictures, pictureRoom, stepPictureAt, layPage } from "../ui/picture-look.js";
import { fileWanted } from "./picture-rows.js";
import { say } from "../phrases.js";
import { base } from "../agents/steps.js";
import { windowZoom } from "../zoom.js";
import { held, newRun } from "../run-mark.js";

const LARGE_SIDE = 2560;
const NEAR_ROWS = 4, ROWS_BEFORE_FIRST_DRAW = 24;
const PER_LOOK = 8, LOOK_TIMEOUT_MS = 40000, RUN_DEAD_MS = 60000;
const RETRY_AFTER_MS = 60000, LOOKS_MAX = 3, RELOOK_AFTER_MS = 12 * 3600 * 1000;
const KEPT_MAX = 600, KEPT_AFTER_DROP = 400;
const SHOT = { pixels: 840, tallest: 800 };
const VIEWER_ROOM = 0.92, VIEWER_BAR_H = 36, VIEWER_MIN_W = 360, PAGE_VIEWER_W = 1304;

const folder = () => `${appHome()}/${PICTURE_DIR}`;

async function lookedAt(jobs, machine) {
  const asked = JSON.stringify({ folder: folder(), machine, jobs });
  const r = await exec("python3", ["-I", "-c", PICTURES, asked, ...(machine ? [PICTURES] : [])], { timeout: LOOK_TIMEOUT_MS }).catch(() => null);
  let got = [];
  try { got = JSON.parse(r?.stdout ?? "[]"); } catch {}
  return jobs.map((_, i) => {
    const one = got[i] ?? { state: "failed" };
    return one.pics ? { ...one, pics: one.pics.map(({ name, w, h }) => ({ path: `${PICTURE_DIR}/${name}`, w, h })) } : one;
  });
}

function stale(entry, now) {
  if (!entry) return true;
  if (entry.state === "ok") return now - entry.at > RELOOK_AFTER_MS;
  return entry.looks < LOOKS_MAX && now - entry.at > RETRY_AFTER_MS;
}

function inView(chat, rows) {
  const { start, end } = chat.range ?? { start: rows.length - ROWS_BEFORE_FIRST_DRAW, end: rows.length };
  return rows.slice(Math.max(0, start - NEAR_ROWS), end + NEAR_ROWS);
}

const folderKnown = ({ job }) => job.kind === "log" || job.kind === "there" || Boolean(job.cwd) || /^[~/]/.test(job.path);

function wantsNow(chat, rows) {
  const files = [...(chat.files ?? []), ...(chat.queues?.get(chat.addr) ?? []).flatMap((m) => m.files)].filter((f) => f.image).map((f) => fileWanted(f.path));
  if (!chat.pictureWants?.size) return files;
  const blocks = new Set(inView(chat, rows).flatMap((r) => [r.blk, r.id]));
  return [...files, ...[...blocks].flatMap((id) => chat.pictureWants.get(id) ?? []).flatMap((w) => (typeof w === "function" ? w() : [w])).filter(folderKnown)];
}

function keep(chat, key, entry) {
  const looks = (chat.pictures.get(key)?.looks ?? 0) + 1;
  chat.pictures.delete(key);
  chat.pictures.set(key, { ...entry, at: Date.now(), looks });
  if (chat.pictures.size <= KEPT_MAX) return;
  for (const k of [...chat.pictures.keys()].slice(0, chat.pictures.size - KEPT_AFTER_DROP)) chat.pictures.delete(k);
}

async function look(chat, due, cx) {
  const here = Boolean(due[0].here);
  const batch = due.filter((w) => Boolean(w.here) === here).slice(0, PER_LOOK);
  const got = await lookedAt(batch.map((w) => w.job), here ? null : chat.machine);
  batch.forEach((w, i) => keep(chat, w.key, got[i]));
  cx.notify();
}

async function takeShot(chat, { key }, cx) {
  const page = chat.pictures.get(key), name = `${page.sha}-${SHOT.pixels}.png`;
  const there = (await lookedAt([{ kind: "kept", name }], null))[0].state === "ok";
  const shot = there || (await pageShot(page.file, `${folder()}/${name}`, SHOT));
  chat.pictures.set(key, { ...page, shot: { path: shot ? `${PICTURE_DIR}/${name}` : null } });
  cx.notify();
}

const nameOf = ({ path, paths }, n) => base(path ?? paths?.[n] ?? "");

const viewport = () => globalThis.window?.viewport_size?.() ?? null;

const pageWords = (text) => Object.fromEntries(Object.entries(text).filter(([key]) => key.startsWith("page.")));

function viewerRoom() {
  const vp = viewport(), zoom = windowZoom() || 1;
  return { roomW: ((vp?.width ?? 1200) / zoom) * VIEWER_ROOM, roomH: ((vp?.height ?? 800) / zoom) * VIEWER_ROOM - VIEWER_BAR_H };
}

function viewerSize(pic) {
  const { roomW, roomH } = viewerRoom();
  const scale = Math.min(1, roomW / pic.w, roomH / pic.h);
  const w = Math.max(1, Math.round(pic.w * scale)), h = Math.max(1, Math.round(pic.h * scale));
  return { w, h, width: Math.max(VIEWER_MIN_W, w), height: h + VIEWER_BAR_H };
}

export const pictureMethods = {
  picturesAlive(cx) {
    if (!this.picturing || held(this.picturing)) return;
    this.picturing = null;
    cx.notify();
  },

  showCame(cx) {
    if (!this.linksCame) return;
    this.linksCame = false;
    cx.spawn(async (cx) => cx.notify());
  },

  picturesSoon(cx, rows) {
    if (this.shown === false) return;
    this.pictures ??= new Map();
    const now = Date.now(), wants = wantsNow(this, rows);
    this.showCame(cx);
    if (held(this.picturing)) return;
    const due = wants.filter((w) => stale(this.pictures.get(w.key), now));
    const page = due.length ? null : wants.find((w) => { const p = this.pictures.get(w.key); return p?.state === "ok" && p.file && !p.shot; });
    if (!due.length && !page) return;
    const run = this.picturing = newRun(RUN_DEAD_MS);
    cx.spawn(async (cx) => {
      try { await (page ? takeShot(this, page, cx) : look(this, due, cx)); } catch {} finally { if (this.picturing === run) this.picturing = null; }
      cx.notify();
    });
  },

  fileThumb(path) {
    return this.pictures?.get(fileWanted(path).key)?.pics?.[0] ?? null;
  },

  openLarge(pic, cx) {
    const { want, n = 0 } = pic;
    if (held(this.enlarging)) return;
    const run = this.enlarging = newRun(RUN_DEAD_MS);
    cx.spawn(async (cx) => {
      try {
        const [got] = await lookedAt([{ ...want.job, side: LARGE_SIDE }], want.here ? null : this.machine);
        if (this.enlarging !== run) return;
        const large = got.pics?.[n] ?? pic;
        if (!large.w) { this.say(say(this.tk.text, "picture.bad", { name: nameOf(want.job, n) }), true); return; }
        const { w, h, width, height } = viewerSize(large);
        openOverlay({ mod: "patchbay-picture", kind: "dialog", modal: false, frame: "none", width, height,
          props: { path: large.path, w, h, name: nameOf(want.job, n), color: this.tk.color, size: this.tk.size } });
      } finally {
        if (this.enlarging === run) this.enlarging = null;
        cx.notify();
      }
    });
  },

  openFileLarge(path, cx) {
    const pic = this.fileThumb(path);
    if (pic) this.openLarge({ ...pic, n: 0, want: fileWanted(path) }, cx);
  },

  pressPicture(row, cx) {
    const { left, right } = this.edges(), x = this.press?.x ?? -1, room = pictureRoom(this);
    if (row.kind === "steppics") {
      const pic = row.pics[stepPictureAt(x - left, this.tk)];
      if (pic) this.openLarge(pic, cx);
      return;
    }
    const laid = layPictures(row.pics, room), last = laid.at(-1);
    const from = row.side === "user" ? right - last.x - last.w : left;
    const at = laid.findIndex((p) => x >= from + p.x && x <= from + p.x + p.w);
    if (at >= 0) this.openLarge(row.pics[at], cx);
  },

  pressPage(row) {
    const x = (this.press?.x ?? -1) - this.edges().left;
    if (x >= 0 && x <= layPage(row.shot, pictureRoom(this)).w) this.openPageLarge(row);
  },

  openPageLarge({ file, name }) {
    const { roomW, roomH } = viewerRoom(), width = Math.round(Math.min(PAGE_VIEWER_W, roomW)), { color, size, dark } = this.tk;
    openOverlay({ mod: "patchbay-picture", kind: "dialog", modal: false, frame: "none", width, height: Math.round(roomH + VIEWER_BAR_H),
      props: { page: file, name, w: width, color, size, dark, text: pageWords(this.tk.text) } });
  },
};
