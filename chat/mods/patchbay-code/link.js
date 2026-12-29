import { exec } from "herdr";
import * as fs from "fs/promises";
import { openCode } from "./open.js";

const OPENED_ELSEWHERE = /\.(png|jpe?g|gif|webp|bmp|ico|icns|tiff?|heic|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|dmg|pkg|mp3|wav|m4a|aac|flac|ogg|mp4|mov|avi|mkv|webm|docx?|xlsx?|pptx?|key|numbers|pages|sqlite|db|bin|so|dylib|o|a|class|wasm|ttf|otf|woff2?)$/i;

function localFile(click) {
  const link = click?.link;
  if (link?.kind !== "file" || click?.source?.machine) return null;
  if (typeof link.path !== "string" || !link.path.startsWith("/") || OPENED_ELSEWHERE.test(link.path)) return null;
  return { path: link.path, line: Number.isInteger(link.line) && link.line > 0 ? link.line : null };
}

async function isFolder(path) {
  try { await fs.readdir(path); return true; } catch { return false; }
}

async function rootOf(path, cwd) {
  const top = cwd ? await exec("git", ["rev-parse", "--show-toplevel"], { cwd }).catch(() => null) : null;
  return top?.code === 0 && top.stdout?.trim() ? top.stdout.trim() : path.slice(0, path.lastIndexOf("/")) || "/";
}

export async function handleLink(click) {
  const file = localFile(click);
  if (!file || await isFolder(file.path)) return "pass";
  const root = await rootOf(file.path, click.source?.cwd);
  openCode({ ...file, root, on: null, space: click.source?.space ?? null });
  return "handled";
}
