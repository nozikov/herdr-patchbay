import * as fs from "fs/promises";
import { appHome, exec, pickFiles } from "herdr";
import { siteUrl, typedHttp, sameSite, webUrl } from "../lib/site-address.js";
import { STORED_PX, VECTOR_PX, manifestIcons, pageIcons, sharpEnough, worthTrying } from "../lib/site-icons.js";
import { asText, pictureKind, safeSvg, wholePng } from "../lib/picture-bytes.js";
import { PICTURES_AT, isPictureName, leftovers, newPictureName } from "../lib/world-mark.js";
import { SiteError, download } from "./site-fetch.js";

const ALL_MS = 40000;
const HEAD_CHARS = 512 * 1024;
const MOST_FILE_BYTES = 10 * 1024 * 1024;
const MOST_PIXELS = 25_000_000;
const TOOL_MS = 10000;
const SMALL_PX = 64;
const SRGB = "/System/Library/ColorSync/Profiles/sRGB Profile.icc";
const COPY_AT_MOST = 'head -c "$1" "$2" > "$3"';

const folder = () => `${appHome()}/${PICTURES_AT}`;
const readBytes = async (path) => { try { return await fs.readFile(path); } catch { return null; } };
const tool = async (program, args) => { try { return await exec(program, args, { timeout: TOOL_MS }); } catch { return { code: 1, stdout: "" }; } };

export async function dropPicture(name) {
  if (!isPictureName(name)) return;
  try { await fs.unlink(`${folder()}/${name}`); } catch {}
}

async function sweep(used) {
  let names = [];
  try { names = await fs.readdir(folder()); } catch {}
  for (const name of leftovers(names.map((x) => x.name ?? x), used, Date.now())) await tool("rm", ["-rf", `${folder()}/${name}`]);
}

async function sideOf(file) {
  const { stdout } = await tool("sips", ["-g", "pixelWidth", "-g", "pixelHeight", file]);
  const [w, h] = [...stdout.matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1]));
  return w > 0 && h > 0 && w * h <= MOST_PIXELS ? Math.max(w, h) : 0;
}

async function looked(file) {
  const bytes = await readBytes(file);
  const kind = bytes && pictureKind(bytes);
  if (!kind || (kind === "svg" && !safeSvg(asText(bytes)))) return null;
  const named = `${file}.${kind}`;
  if ((await tool("mv", [file, named])).code !== 0) return null;
  const px = kind === "svg" ? VECTOR_PX : await sideOf(named);
  return px > 0 ? { file: named, px } : null;
}

async function stored(source, work, name) {
  const out = `${work}/stored.png`, side = String(STORED_PX);
  const made = await tool("sips", ["-s", "format", "png", "--matchTo", SRGB, "-Z", side, "--padToHeightWidth", side, side, source, "--out", out]);
  if (made.code !== 0 || !wholePng(await readBytes(out))) return false;
  return (await tool("mv", [out, `${folder()}/${name}`])).code === 0;
}

async function firstStored(found, work, name) {
  for (const x of found.sort((a, b) => b.px - a.px)) if (await stored(x.file, work, name)) return { name };
  return { error: "none" };
}

async function inWork(used, make) {
  const name = newPictureName(Date.now(), Math.random());
  const work = `${folder()}/${name.replace(/\.png$/, ".tmp")}`;
  try {
    await sweep(used);
    await fs.mkdir(work, { recursive: true });
    return await make(work, name);
  } catch (e) {
    return { error: e instanceof SiteError ? e.kind : "none" };
  } finally {
    await tool("rm", ["-rf", work]);
  }
}

function siteReader(work, http) {
  const deadline = Date.now() + ALL_MS;
  let n = 0;
  return (url, allowed) => download(url, `${work}/${n++}`, { http, deadline, allowed });
}

async function quietly(get) {
  try {
    const r = await get();
    return r.ok ? r : null;
  } catch { return null; }
}

async function iconsOf(page, get, http) {
  const read = async (r, limit) => asText((await readBytes(r.file)) ?? [], limit);
  if (!page.ok) return [];
  const { icons, manifest } = pageIcons(await read(page, HEAD_CHARS), page.url.href, { http });
  if (!manifest || icons.some((x) => sharpEnough(x.px))) return icons;
  const r = await quietly(() => get(manifest));
  return r ? [...icons, ...manifestIcons(await read(r), r.url.href, { http })] : icons;
}

async function gathered(page, get, http) {
  const inSite = (url) => sameSite(url.hostname, page.url.hostname);
  const own = (url) => quietly(() => get(url, inSite));
  const found = [];
  const best = () => Math.max(0, ...found.map((x) => x.px));
  const look = async (url) => {
    const r = await own(url);
    const picture = r && await looked(r.file);
    if (picture) found.push(picture);
  };
  for (const icon of worthTrying(await iconsOf(page, own, http), page.url.hostname)) {
    if (sharpEnough(best())) break;
    await look(icon.url);
  }
  if (best() < SMALL_PX) await look(webUrl("/favicon.ico", { base: page.url.href, http }));
  return found;
}

export function pictureFromSite(typed, used) {
  const url = siteUrl(typed), http = typedHttp(typed);
  if (!url) return Promise.resolve({ error: "address" });
  return inWork(used, async (work, name) => {
    const get = siteReader(work, http);
    return firstStored(await gathered(await get(url), get, http), work, name);
  });
}

export function pictureFromFile(path, used) {
  return inWork(used, async (work, name) => {
    const copy = `${work}/own`;
    await tool("sh", ["-c", COPY_AT_MOST, "sh", String(MOST_FILE_BYTES + 1), path, copy]);
    if (((await readBytes(copy))?.length ?? 0) > MOST_FILE_BYTES) return { error: "big" };
    const picture = await looked(copy);
    return picture && await stored(picture.file, work, name) ? { name } : { error: "file" };
  });
}

export async function pickPicture(prompt) {
  try { return (await pickFiles({ prompt, multiple: false }))?.[0] ?? null; } catch { return null; }
}

export async function withWholePictures(config) {
  if (!config?.worlds?.some((w) => w.pic)) return config;
  const worlds = await Promise.all(config.worlds.map(async ({ pic, ...w }) => (pic && wholePng(await readBytes(`${appHome()}/${pic}`)) ? { ...w, pic } : w)));
  return { ...config, worlds };
}
