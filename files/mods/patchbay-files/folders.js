import { watchFolder } from "herdr";
import { capEntries, PER_FOLDER, TOTAL } from "./lib.js";
import { directory, gitMarks, location, key } from "./io.js";
import { readHeads } from "./heads.js";
import { hold, HeldSet } from "./hold.js";

const TREE = "read the tree";
const FOLDER_HELD_MS = 45000;

const errorOf = (e) => ({ message: String(e?.message ?? e) });

export function isCurrent(files, context) {
  return files.context === context && key() === context.key;
}

export async function loadFolder(files, path, context) {
  const { on, cwd: root } = context;
  const entries = await directory(path ? `${root}/${path}` : root, on);
  if (!isCurrent(files, context) || (path && !files.folders.has(path))) return;
  const used = [...files.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
  const { list, limited } = capEntries(entries, used, PER_FOLDER, TOTAL);
  files.entries.set(path, list);
  if (limited) files.limited = true;
}

async function watchLoop(files, root, context, cx) {
  try {
    while (files.context === context) {
      await watchFolder(root);
      if (isCurrent(files, context)) cx.spawn(async (cx) => files.refreshShown(cx));
    }
  } catch { if (files.context === context) files.watched = null; }
}

export function watchRoot(files, root, cx) {
  if (files.on || files.watched === root) return;
  files.watched = root;
  const context = files.context;
  cx.spawn(async cx => watchLoop(files, root, context, cx));
}

export function refreshShown(files, cx) {
  if (files.hidden()) { files.missed = true; return; }
  files.missed = false;
  files.refresh(cx);
}

function switchContext(files, next, { cwd, on }) {
  if (files.context) files.saved.set(files.context.key, { folders: files.folders });
  const saved = files.saved.get(next);
  files.context = { key: next, cwd, on }; files.root = cwd; files.on = on; files.entries = new Map(); files.folders = new Set(saved?.folders);
  files.pending = new HeldSet(FOLDER_HELD_MS); files.marks = {}; files.heads = new Map(); files.watched = null; files.error = null; files.limited = false;
  files.loading = false;
  files.holds?.delete(TREE);
}

function shownFilePaths(files) {
  const out = [];
  for (const path of ["", ...files.folders]) {
    for (const entry of files.entries.get(path) ?? []) {
      if (!entry.dir) out.push(`${files.root}/${path ? `${path}/` : ""}${entry.name}`);
    }
  }
  return out;
}

async function treeHeads(files, on) {
  if (on) return new Map();
  const read = await readHeads(shownFilePaths(files), on);
  const out = new Map();
  for (const [abs, head] of read) {
    if (abs.startsWith(`${files.root}/`)) out.set(abs.slice(files.root.length + 1), head);
  }
  return out;
}

async function loadAll(files, context, { cwd, on }, loading, cx) {
  try {
    for (const path of ["", ...files.folders]) {
      if (!isCurrent(files, context) || !loading.held()) return;
      loading.longer(FOLDER_HELD_MS);
      await loadFolder(files, path, context);
    }
    const marks = await gitMarks(cwd, on, TOTAL);
    if (!isCurrent(files, context) || !loading.held()) return;
    files.marks = marks;
    files.heads = await treeHeads(files, on);
    files.error = null; watchRoot(files, cwd, cx);
  } catch (e) { if (isCurrent(files, context)) files.error = errorOf(e); }
  finally { if (loading.held()) { loading.free(); files.loading = false; } cx.notify(); }
}

export function refreshTree(files, cx) {
  const where = location(), next = key();
  if (next !== files.context?.key) switchContext(files, next, where);
  if (!where.cwd) return;
  const loading = hold(files, TREE, FOLDER_HELD_MS);
  if (!loading) return;
  const context = files.context;
  files.loading = true;
  files.limited = false;
  cx.spawn(async cx => loadAll(files, context, where, loading, cx));
}

function collapse(files, path) {
  for (const folder of [...files.folders]) {
    if (folder === path || folder.startsWith(`${path}/`)) {
      files.folders.delete(folder);
      files.entries.delete(folder);
    }
  }
}

async function loadOpened(files, path, context, cx) {
  try { await loadFolder(files, path, context); }
  catch (e) { if (isCurrent(files, context)) files.error = errorOf(e); }
  finally { if (files.context === context) files.pending.delete(path); cx.notify(); }
}

function expand(files, path, cx) {
  files.folders.add(path);
  if (files.entries.has(path) || files.pending.has(path)) return;
  const context = files.context;
  files.pending.add(path);
  cx.spawn(async cx => loadOpened(files, path, context, cx));
}

export function toggleFolder(files, path, cx) {
  if (files.folders.has(path)) collapse(files, path);
  else expand(files, path, cx);
  cx.notify();
}
