import { setShared, writeTextFile, shared } from "herdr";
import { rollbackText, cancelledLines, changeAfter, targetRow } from "./lib/changes.js";
import { placeChange, placeBeside, CHANGES } from "./ui/changes.js";
import { uiOf } from "./lib.js";
import { selectLine } from "./load.js";
import { offerUndo } from "./undo.js";

const GIT_REQUEST = "patchbay.git.request";
const POPUP_HEAD = 32, POPUP_PAD = 8, ADDED_NOTE = 36;

const popupHeight = (change) => POPUP_HEAD + (change.kind === "added" ? ADDED_NOTE : change.old.length * CHANGES.line + POPUP_PAD);

function cursorLine(tab) {
  if (!tab.code) return 1;
  return tab.code.value().slice(0, tab.code.selected_range().start).split("\n").length;
}

export function showChange(tab, at, cx) {
  const change = tab.changes?.[at];
  if (!change || !tab.code) return false;
  const { head, row: undoHeight } = uiOf(shared("patchbay.ui")).size, area = tab.area ?? { width: 900, height: 700 };
  const visible = Math.max(1, Math.floor((area.height - head) / CHANGES.line));
  const line = Math.min(change.line, tab.lineCount ?? change.line);
  selectLine(tab, line, change.count);
  const row = targetRow(line, tab.lineCount ?? line, visible);
  tab.topLine = line - row;
  const lastRow = Math.min(visible - 1, row + Math.max(1, change.count) - 1);
  tab.change = { at, ...placeChange(head + lastRow * CHANGES.line, area, popupHeight(change)) };
  if (tab.undo) tab.undo.y = placeBeside(tab.change.y, popupHeight(change), undoHeight, area);
  cx.notify();
  return true;
}

export function stepChange(tab, dir, cx) {
  const from = tab.change ? tab.changes[tab.change.at]?.line : cursorLine(tab);
  const at = changeAfter(tab.changes, from ?? 1, dir);
  return at === null ? false : showChange(tab, at, cx);
}

export function closeChange(tab, cx) {
  if (!tab.change) return false;
  tab.change = null;
  cx.notify();
  return true;
}

export function rollbackChange(tab, cx) {
  const change = tab.changes?.[tab.change?.at];
  if (!change || change.whole || tab.on || typeof tab.raw !== "string" || tab.changesText !== tab.raw) return;
  const before = tab.raw, after = rollbackText(before, change), { x, y, width } = tab.change;
  tab.change = null;
  cx.notify();
  cx.spawn(async (cx) => {
    try { await writeTextFile(tab.path, after, before); } catch { return; }
    if (!tab.closed) offerUndo(tab, { before, after, lines: cancelledLines(before, change), x, y, width }, cx);
  });
}

export function showDiff(tab, cx) {
  setShared(GIT_REQUEST, { at: Date.now(), dir: tab.root, file: tab.path });
  closeChange(tab, cx);
}
