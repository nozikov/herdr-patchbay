import { exec, shared, setShared, settings } from "herdr";
import { uiOf } from "./lib.js";
import { shownName } from "./kinds.js";
import { wordAt, isDeclaration } from "./lib/search.js";
import { PLACES, push, back, forward } from "./lib/places.js";
import { lineRange } from "./lib/text.js";
import { findDeclarations, findUsages } from "./search.js";
import { openCode } from "./open.js";
import { placeLookup } from "./ui/code-tab.js";

const LINE = 18;
const KEYED = Object.freeze({ gutter: 60, char: 7.2 });
const UNMEASURED_AREA = Object.freeze({ width: 900, height: 700 });
const KEYS = Object.freeze({
  declaration: ["alt-cmd-b", "cmd-alt-b"],
  usages: ["alt-cmd-u", "cmd-alt-u"],
  back: ["ctrl--"],
  forward: ["ctrl-_", "ctrl-shift--", "ctrl-shift-_"],
  nextChange: ["ctrl-alt-shift-down", "alt-ctrl-shift-down", "ctrl-shift-alt-down"],
  prevChange: ["ctrl-alt-shift-up", "alt-ctrl-shift-up", "ctrl-shift-alt-up"],
});

const zoom = () => Number(settings()?.zoom) || 1;
export const designArea = (size) => ({ width: size.width / zoom(), height: size.height / zoom() });
const sizeOf = () => uiOf(shared("patchbay.ui")).size;
const absPath = (root, path) => (path.startsWith("/") ? path : `${root}/${path}`);
const placeOf = (tab, path, line) => ({ path, root: tab.root, on: tab.on, line, space: tab.space });

function cursor(tab) {
  const text = tab.code.value(), offset = tab.code.selected_range().start;
  const line = text.slice(0, offset).split("\n").length, range = lineRange(text, line);
  return { text, offset, line, column: offset - range.start };
}

function clickAt(row, x) {
  const top = sizeOf().head + row * LINE;
  return { x, lineTop: top, lineBottom: top + LINE };
}

function keyedClick(tab, at) {
  const area = tab.area ?? UNMEASURED_AREA;
  const rows = Math.max(1, Math.floor((area.height - sizeOf().head) / LINE));
  const row = Math.max(0, Math.min(rows - 1, at.line - (tab.topLine ?? 1)));
  return clickAt(row, KEYED.gutter + at.column * KEYED.char);
}

const placed = (tab, click, count) => placeLookup(click, tab.area ?? UNMEASURED_AREA, Math.max(1, count), sizeOf());

function openLookup(tab, kind, word, click, extra = {}) {
  tab.lookup = { kind, word, hits: [], at: 0, searching: true, click, ...extra, ...placed(tab, click, 1) };
}

function fill(tab, hits) {
  tab.lookup = { ...tab.lookup, hits, searching: false, ...placed(tab, tab.lookup.click, hits.length) };
}

function search(tab, cx, find, done) {
  const request = ++tab.request, word = tab.lookup.word;
  cx.spawn(async cx => {
    const hits = await find();
    if (tab.closed || tab.request !== request) return;
    if (hits) done(hits.map(hit => ({ ...hit, word })), cx);
    else tab.lookup = { ...tab.lookup, searching: false, failed: true };
    cx.notify();
  });
}

function savePlaces(space, stack) {
  setShared(PLACES, { ...(shared(PLACES) ?? {}), [space]: stack });
}

export function closeLookup(tab, cx) {
  tab.lookup = null;
  tab.request++;
  cx.notify();
}

export function goTo(tab, hit, cx) {
  const target = placeOf(tab, absPath(tab.root, hit.path), hit.line);
  const from = tab.code ? placeOf(tab, tab.path, cursor(tab).line) : null;
  const stack = shared(PLACES)?.[tab.space];
  savePlaces(tab.space, push(from ? push(stack, from) : stack, target));
  closeLookup(tab, cx);
  openCode(target);
}

function showUsages(tab, word, click, cx) {
  openLookup(tab, "usages", word, click, { owner: shownName(tab.path.split("/").pop()) });
  search(tab, cx, () => findUsages(exec, tab.root, word, tab.on, tab.rel), hits => fill(tab, hits));
  cx.notify();
  return true;
}

function showDeclarations(tab, word, click, cx) {
  openLookup(tab, "defs", word, click);
  search(tab, cx, () => findDeclarations(exec, tab.root, word, tab.rel, tab.on),
    (hits, cx) => (hits.length === 1 ? goTo(tab, hits[0], cx) : fill(tab, hits)));
  cx.notify();
  return true;
}

export function jumpAt(tab, offset, click, cx) {
  const text = tab.code.value(), found = wordAt(text, offset);
  if (!found) return false;
  const range = lineRange(text, text.slice(0, offset).split("\n").length);
  const own = text.slice(range.start, range.end);
  return isDeclaration(own, found.word) ? showUsages(tab, found.word, click, cx) : showDeclarations(tab, found.word, click, cx);
}

export function mouseUp(tab, e, cx) {
  const y = e.local_position?.y / zoom(), x = e.local_position?.x / zoom();
  if (!tab.code || !Number.isFinite(y)) return;
  const at = cursor(tab), row = Math.floor(y / LINE);
  tab.topLine = at.line - row;
  if (e.modifiers?.platform) jumpAt(tab, at.offset, clickAt(row, x), cx);
}

function travel(tab, step) {
  const { stack, place } = step(shared(PLACES)?.[tab.space]);
  if (!place) return false;
  savePlaces(tab.space, stack);
  openCode(place);
  return true;
}

function moveAt(tab, by, cx) {
  const L = tab.lookup;
  tab.lookup = { ...L, at: Math.max(0, Math.min(L.hits.length - 1, (L.at ?? 0) + by)) };
  cx.notify();
  return true;
}

function lookupKey(tab, keystroke, cx) {
  if (keystroke === "escape") { closeLookup(tab, cx); return true; }
  if (keystroke === "down") return moveAt(tab, 1, cx);
  if (keystroke === "up") return moveAt(tab, -1, cx);
  if (keystroke !== "enter") return false;
  const hit = tab.lookup.hits[tab.lookup.at ?? 0];
  if (hit) goTo(tab, hit, cx);
  return true;
}

function changeKey(tab, keystroke, cx) {
  if (keystroke === "escape") return tab.closeChange(cx);
  if (KEYS.nextChange.includes(keystroke)) { tab.stepChange(1, cx); return true; }
  if (KEYS.prevChange.includes(keystroke)) { tab.stepChange(-1, cx); return true; }
  return false;
}

function codeKey(tab, keystroke, cx) {
  if (KEYS.back.includes(keystroke)) return travel(tab, back);
  if (KEYS.forward.includes(keystroke)) return travel(tab, forward);
  if (!tab.code) return false;
  const at = cursor(tab);
  if (KEYS.declaration.includes(keystroke)) return jumpAt(tab, at.offset, keyedClick(tab, at), cx);
  if (!KEYS.usages.includes(keystroke)) return false;
  const found = wordAt(at.text, at.offset);
  return Boolean(found) && showUsages(tab, found.word, keyedClick(tab, at), cx);
}

const pageKey = (tab, keystroke, cx) => tab.page && tab.view === "preview" && Boolean(tab.shown?.key(keystroke, cx));

export function keyDown(tab, e, cx) {
  const keystroke = e.keystroke ?? e.key;
  const handled = (Boolean(tab.lookup) && lookupKey(tab, keystroke, cx)) || changeKey(tab, keystroke, cx) || pageKey(tab, keystroke, cx) || codeKey(tab, keystroke, cx);
  if (handled) cx.stop_propagation();
}
