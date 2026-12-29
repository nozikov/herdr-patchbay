import { splitRows } from "./git-diff.js";

export const LOG_FORMAT = "%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e";
export const DATE_PRESETS = Object.freeze(["day", "week", "month", "year"]);
export const LOCAL = "local";

const UNIT = "\x1f";
const RECORD = "\x1e";
const SINCE_DAYS = { day: 1, week: 7, month: 30, year: 365 };
const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";
const TAGS = "refs/tags/";
const HEAD_ARROW = "HEAD -> ";
const TAG_MARK = "tag: ";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const byName = (a, b) => a.name.localeCompare(b.name, "en");
const byText = (a, b) => a.localeCompare(b, "en");

function refOf(decoration, remotes) {
  if (decoration.startsWith(HEAD_ARROW)) return { kind: "head", name: decoration.slice(HEAD_ARROW.length) };
  if (decoration === "HEAD") return { kind: "head", name: "HEAD" };
  if (decoration.startsWith(TAG_MARK)) return { kind: "tag", name: decoration.slice(TAG_MARK.length) };
  const slash = decoration.indexOf("/");
  const remote = slash === -1 ? null : decoration.slice(0, slash);
  if (remote && remotes.includes(remote)) {
    return decoration.endsWith("/HEAD") ? null : { kind: "remote", name: decoration };
  }
  return { kind: "local", name: decoration };
}

function commitOf(fields, remotes) {
  const parents = fields[1] ? fields[1].split(" ") : [];
  const refs = (fields[5] ? fields[5].split(", ") : []).map((d) => refOf(d, remotes)).filter(Boolean);
  return { id: fields[0], hash: fields[0].slice(0, 8), parents, author: fields[2], email: fields[3],
    at: Number(fields[4]) * 1000, subject: fields.slice(6).join(UNIT), merge: parents.length > 1, refs };
}

export function parseLog(text, remotes = ["origin"]) {
  return text.split(RECORD).map((r) => r.trimStart()).filter(Boolean)
    .map((r) => r.split(UNIT)).filter((f) => f.length >= 7).map((f) => commitOf(f, remotes));
}

export function logArgs(f = {}) {
  const args = ["log", `--format=${LOG_FORMAT}`, `--max-count=${f.limit ?? 1000}`,
    f.order === "topo" ? "--topo-order" : "--date-order"];
  if (f.ref) args.push(f.ref);
  else args.push("--branches", "--remotes", "--tags", "HEAD");
  if (f.author) args.push(`--author=${escapeRegex(f.author)}`);
  const days = SINCE_DAYS[f.date];
  if (days) args.push(`--since=${days}.days.ago`);
  if (f.text) {
    args.push(`--grep=${f.text}`, f.regex ? "-E" : "--fixed-strings");
    if (!f.matchCase) args.push("-i");
  }
  if (f.paths?.length) args.push("--", ...f.paths);
  return args;
}

export const looksLikeHash = (text) => typeof text === "string" && /^[0-9a-f]{4,40}$/i.test(text);

function trackMark(track) {
  const ahead = /ahead (\d+)/.exec(track);
  const behind = /behind (\d+)/.exec(track);
  if (!ahead && !behind) return null;
  return `${ahead ? `↑${ahead[1]}` : ""}${behind ? `↓${behind[1]}` : ""}`;
}

function localOrder(a, b) {
  if (a.current !== b.current) return a.current ? -1 : 1;
  return byName(a, b);
}

export function parseRefs(text, current) {
  const local = [], remote = [], tags = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    const [refname, track] = line.split(UNIT);
    if (refname.startsWith(HEADS)) {
      const name = refname.slice(HEADS.length);
      local.push({ name, current: name === current, ahead: trackMark(track ?? "") });
    } else if (refname.startsWith(REMOTES)) {
      const name = refname.slice(REMOTES.length);
      if (!name.endsWith("/HEAD")) remote.push(name);
    } else if (refname.startsWith(TAGS)) {
      tags.push(refname.slice(TAGS.length));
    }
  }
  local.sort(localOrder);
  return { local, remote: remote.sort(byText), tags: tags.sort(byText) };
}

const CHANGE = { M: "mod", A: "add", D: "del", C: "add" };
const baseName = (p) => p.slice(p.lastIndexOf("/") + 1);

function changedFiles(text) {
  const parts = text.split("\0");
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i];
    if (!status) continue;
    const path = parts[++i];
    if (status[0] === "R" || status[0] === "C") {
      const to = parts[++i];
      files.push({ path: to, name: baseName(to), change: status[0] === "R" ? "ren" : "add", oldPath: path });
    } else {
      files.push({ path, name: baseName(path), change: CHANGE[status[0]] ?? "mod" });
    }
  }
  return files;
}

const folderNode = (name, path) => ({ name, path, folders: new Map(), files: [] });

function buildTree(files) {
  const root = folderNode("", "");
  for (const file of files) {
    const parts = file.path.split("/");
    let node = root, prefix = "";
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (!node.folders.has(part)) node.folders.set(part, folderNode(part, prefix));
      node = node.folders.get(part);
    }
    node.files.push(file);
  }
  return root;
}

const countFiles = (node) => node.files.length + [...node.folders.values()].reduce((n, f) => n + countFiles(f), 0);

function mergedFolder(node) {
  let cur = node, name = node.name;
  while (cur.files.length === 0 && cur.folders.size === 1) {
    cur = cur.folders.values().next().value;
    name = `${name}/${cur.name}`;
  }
  return { node: cur, name };
}

const fileRow = (file, depth) => ({ path: file.path, name: file.name, depth, change: file.change,
  ...(file.oldPath ? { oldPath: file.oldPath } : {}) });

function childRows(node, depth, out) {
  const folders = [...node.folders.values()].map(mergedFolder).sort(byName);
  for (const f of folders) {
    out.push({ path: f.node.path, name: f.name, kind: "folder", depth: depth + 1, count: countFiles(f.node) });
    childRows(f.node, depth + 1, out);
  }
  for (const file of [...node.files].sort(byName)) out.push(fileRow(file, depth + 1));
}

export function fileRows(text, root) {
  const files = changedFiles(text);
  const rows = [{ path: "", name: root, kind: "folder", depth: 0, count: files.length }];
  childRows(buildTree(files), 0, rows);
  return rows;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const isDiffLine = (line) => line !== "" && line[0] !== "\\" && " -+".includes(line[0]);

export function parseDiff(text) {
  if (/^Binary files /m.test(text)) return { binary: true, hunks: [] };
  const hunks = [];
  let oldEnd = null;
  for (const line of text.split("\n")) {
    const m = HUNK.exec(line);
    if (m) {
      const oldStart = Number(m[1]);
      const gapBefore = oldEnd == null ? 0 : Math.max(0, oldStart - oldEnd);
      hunks.push({ oldStart, newStart: Number(m[3]), lines: [], gapBefore });
      oldEnd = oldStart + (m[2] == null ? 1 : Number(m[2]));
    } else if (hunks.length && isDiffLine(line)) {
      hunks[hunks.length - 1].lines.push(line);
    }
  }
  return { binary: false, hunks };
}

export function diffBlocks(hunks) {
  const blocks = [];
  hunks.forEach((h, i) => {
    if (i > 0 && h.gapBefore > 0) blocks.push({ gap: h.gapBefore });
    blocks.push({ rows: splitRows(h) });
  });
  return blocks;
}