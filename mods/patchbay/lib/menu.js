import { isUnread } from "./store.js";
import { isParkedRecord } from "./parked-store.js";
import { LEVELS } from "./priority.js";
import { markOf } from "./world-mark.js";

export const MENU = Object.freeze({ width: 232, pad: 4, row: 28, head: 24, sep: 9, maxHeight: 420 });

export const SEP = "-";
export const LISTS = new Set(["move", "priority"]);

export const levelRows = (level) => LEVELS.map((id) => ({ kind: "level", id, checked: id === level }));
export const isChoice = (row) => Boolean(row) && row.kind !== "world";

export function menuItems(groups) {
  const out = [];
  for (const g of groups ?? []) {
    const names = (g ?? []).filter(Boolean);
    if (!names.length) continue;
    if (out.length) out.push(SEP);
    out.push(...names);
  }
  return out;
}

export function stepItem(items, i, step) {
  const n = items.length;
  for (let k = 1; k <= n; k++) {
    const j = ((i + k * step) % n + n) % n;
    if (items[j] !== SEP) return j;
  }
  return -1;
}

export function moveRows(config, projectId) {
  const out = [];
  for (const w of config?.worlds ?? []) {
    if (!w.projects?.length) continue;
    out.push({ kind: "world", key: w.id, name: w.name || w.id, ...markOf(w) });
    for (const p of w.projects) out.push({ kind: "project", id: p.id, name: p.name || p.id, checked: p.id === projectId });
  }
  return out;
}

export function menuHeight(items, row = MENU.row) {
  if (!Array.isArray(items)) return items * row + 2 * MENU.pad;
  const seps = items.filter((x) => x === SEP).length;
  return (items.length - seps) * row + seps * MENU.sep + 2 * MENU.pad;
}

export function rowsHeight(rows, row = MENU.row) {
  const h = rows.reduce((sum, r) => sum + (r.kind === "world" ? MENU.head : row), row + MENU.sep + 2 * MENU.pad);
  return Math.min(MENU.maxHeight, h);
}

export function menuOrigin(row, items, name, rowH = MENU.row) {
  if (!row) return "pointer";
  let above = 0;
  for (const it of items ?? []) {
    if (it === name) break;
    above += it === SEP ? MENU.sep : rowH;
  }
  return { x: row.x - MENU.pad, y: row.y - MENU.pad - above };
}

export const canMove = (rows) => Array.isArray(rows) && rows.some((r) => r?.kind === "project");

export function restartItem(session, chosen) {
  const running = session?.program?.key;
  return session?.coordinates != null && running && chosen && running !== chosen ? "restartCoordinator" : null;
}

export function placeItems(session, rows, canCleanSlate = false) {
  if (session?.coordinates != null) return canCleanSlate ? ["cleanSlate"] : [];
  return canMove(rows) ? ["move"] : [];
}

const NO_UNREAD_MARK = new Set(["working", "waiting"]);

export function unreadItem(state, record) {
  if (isUnread(record)) return "markRead";
  if (NO_UNREAD_MARK.has(state)) return null;
  return state === "done" ? "markRead" : "markUnread";
}

export const parkItem = (record) => (isParkedRecord(record) ? "unpark" : "park");
