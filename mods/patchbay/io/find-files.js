import { exec } from "herdr";
import { watchedRun } from "./watched-run.js";
import { gitListArgs, MAX_FILES } from "../lib/find-files.js";

const LIST_TIMEOUT_MS = 30000;
export const PLAIN_TIMEOUT_MS = 5000;
export const LIST_TTL_MS = 60000;
const NUL = "\0";
const KEPT = new Map();
const never = () => false;
const unread = () => ({ paths: [], outside: new Set(), stopped: true });

export const forgetFileLists = () => KEPT.clear();

export function splitUpTo(text, max) {
  const s = String(text ?? ""), out = [];
  let at = 0;
  while (at < s.length && out.length < max) {
    const end = s.indexOf(NUL, at);
    const stop = end < 0 ? s.length : end;
    if (stop > at) out.push(s.slice(at, stop));
    at = stop + 1;
  }
  return out;
}

async function ask(run, program, args, opts) {
  try { return await run(program, args, opts); } catch { return null; }
}

async function listed(run, args, max) {
  const r = await ask(run, "git", args, { timeout: LIST_TIMEOUT_MS });
  return r && r.code === 0 ? splitUpTo(r.stdout, max) : [];
}

async function plainFiles(run, dir) {
  const r = await ask(run, "rg", ["--files", "--hidden", "--glob", "!.git", "-0"], { timeout: PLAIN_TIMEOUT_MS, cwd: dir });
  return r && r.code === 0 ? splitUpTo(r.stdout, MAX_FILES) : [];
}

async function readList(folder, wide, run, stale) {
  const [tracked, ...extra] = gitListArgs(folder.dir, wide);
  const first = await ask(run, "git", tracked, { timeout: LIST_TIMEOUT_MS });
  if (stale()) return unread();
  if (!first || first.code !== 0) return { paths: await plainFiles(run, folder.dir), outside: new Set() };
  const paths = splitUpTo(first.stdout, MAX_FILES);
  const room = MAX_FILES - paths.length;
  if (!extra.length || !room) return { paths, outside: new Set() };
  const others = (await Promise.all(extra.map((args) => listed(run, args, room)))).flat().slice(0, room);
  return { paths: [...paths, ...others], outside: new Set(others) };
}

export async function listFiles(folder, wide, { run = exec, stale = never, now = Date.now } = {}) {
  const key = `${folder.dir}\n${wide === true}`, kept = KEPT.get(key), at = now();
  if (kept && at - kept.at < LIST_TTL_MS) return kept.list;
  try {
    const { job, seen } = watchedRun(run);
    const read = await readList(folder, wide, job, stale);
    const list = seen.failed ? { ...read, failed: true } : read;
    if (!list.stopped) KEPT.set(key, { at, list });
    return list;
  } catch { return unread(); }
}
