import { readTextFile, writeTextFile } from "herdr";

export const UNDO_MS = 10000;

export function offerUndo(tab, rolledBack, cx) {
  tab.undo = { ...rolledBack, state: "offered", held: false, until: Date.now() + UNDO_MS };
  cx.notify();
}

export function holdUndo(tab, on) {
  if (!tab.undo) return;
  tab.undo.held = on;
  if (!on) tab.undo.until = Date.now() + UNDO_MS;
}

export function dismissUndo(tab, cx) {
  tab.undo = null;
  cx.notify();
}

export function expireUndo(tab, cx) {
  const undo = tab.undo;
  if (undo?.state === "offered" && !undo.held && Date.now() >= undo.until) dismissUndo(tab, cx);
}

async function refusalOf(path, undo) {
  const now = await readTextFile(path).catch(() => null);
  if (now === undo.before) return null;
  return now === undo.after ? "failed" : "changed";
}

async function bringBack(path, undo) {
  try { await writeTextFile(path, undo.before, undo.after); return null; } catch { return refusalOf(path, undo); }
}

export function undoRollback(tab, cx) {
  const undo = tab.undo;
  if (undo?.state !== "offered") return;
  cx.spawn(async (cx) => {
    const refusal = await bringBack(tab.path, undo);
    const newerStands = tab.undo && tab.undo !== undo;
    if (tab.closed || newerStands) return;
    tab.undo = refusal ? { ...undo, state: refusal } : null;
    cx.notify();
  });
}

export const copyCancelled = (tab, cx) => tab.copy(tab.undo.lines, "undo", cx);
