import { exec } from "herdr";

const HEAD_LINES = 60;
const HEADS_PER_REFRESH = 40;
const JAVA_SUFFIX = /\.java$/i;

const cache = new Map();

const javaPaths = (paths) => [...new Set((paths ?? []).filter((p) => typeof p === "string" && JAVA_SUFFIX.test(p)))].slice(0, HEADS_PER_REFRESH);

function statOf(stdout) {
  const out = new Map();
  for (const line of String(stdout ?? "").split("\n")) {
    const gap = line.indexOf(" ");
    if (gap < 1) continue;
    out.set(line.slice(gap + 1), line.slice(0, gap));
  }
  return out;
}

function headsOf(stdout, paths) {
  if (paths.length === 1) return new Map([[paths[0], String(stdout ?? "")]]);
  const out = new Map();
  let current = null, lines = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const m = /^==> (.+) <==$/.exec(line);
    if (m) {
      if (current !== null) out.set(current, lines.join("\n"));
      current = m[1]; lines = [];
    } else if (current !== null) lines.push(line);
  }
  if (current !== null) out.set(current, lines.join("\n"));
  return out;
}

export async function readHeads(paths, on) {
  if (on) return new Map();
  const targets = javaPaths(paths);
  const out = new Map();
  if (!targets.length) return out;
  const stat = await exec("stat", ["-f", "%m %N", ...targets], { on: null }).catch(() => null);
  const byMtime = stat?.code === 0 ? statOf(stat.stdout) : new Map();
  const changed = targets.filter((p) => !cache.has(p) || cache.get(p).mtime !== (byMtime.get(p) ?? ""));
  for (const p of targets) {
    const entry = cache.get(p);
    if (entry && !changed.includes(p)) out.set(p, entry.head);
  }
  if (!changed.length) return out;
  const read = await exec("head", ["-n", String(HEAD_LINES), ...changed], { on: null }).catch(() => null);
  const heads = read?.code === 0 ? headsOf(read.stdout, changed) : new Map();
  for (const p of changed) {
    const head = heads.get(p) ?? null;
    cache.set(p, { mtime: byMtime.get(p) ?? "", head });
    out.set(p, head);
  }
  return out;
}
