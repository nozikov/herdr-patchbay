import { EditorState } from "gpui-base";
import { readTextFile, exec, theme, settings, watchFolder, shared, setShared } from "herdr";
import { langOf, clip, viewFor, isPage, VIEW_KEY, mdParts, lineRange } from "./lib/text.js";
import { t } from "./lib/i18n.js";
import { updateEntry } from "./session.js";
import { readChanges } from "./git-changes.js";
import { pageSoon } from "./page.js";

export const EDITOR_TEXT_MAX = 400000;
const SOURCE_LINE_HEIGHT = 18, DEFAULT_VISIBLE_LINES = 40;
const GOTO = "patchbay.code.goto";

export function editorOptions(language, value) {
  const palette = theme();
  return { language, readonly: true, value, font_family: settings().font_family, font_size: 12,
    syntax: { keyword: palette.ansi5, string: palette.ansi2, comment: palette.dim, function: palette.ansi4, type: palette.ansi3, number: palette.ansi1, constant: palette.ansi6 } };
}

function selectedLine(tab) {
  if (!tab.code) return tab.line ?? 1;
  return tab.code.value().slice(0, tab.code.selected_range().start).split("\n").length;
}

export function selectLine(tab, line, count = 1) {
  if (!tab.code) return false;
  const text = tab.code.value(), first = lineRange(text, line);
  if (!first) return false;
  const range = { start: first.start, end: (count > 1 && lineRange(text, line + count - 1)?.end) || first.end };
  const height = globalThis.window?.viewport_size?.().height;
  const half = Math.max(1, Math.floor((height ? height / SOURCE_LINE_HEIGHT : DEFAULT_VISIBLE_LINES) / 2));
  const below = lineRange(text, line + half) ?? { start: text.length, end: text.length };
  tab.code.set_selected_range(below);
  tab.code.set_selected_range(range);
  tab.line = line;
  return true;
}

export function gotoTab(tab, cx) {
  const request = shared(GOTO);
  if (tab.closed || !request || ![tab.key, tab.token].includes(request.key)) return;
  if (!selectLine(tab, request.line)) return;
  if (tab.view === "preview") tab.setView("source", cx);
  setShared(GOTO, null);
  cx.notify();
}

async function gitMark(tab) {
  try {
    const result = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain", "-z", "--", tab.path], { cwd: tab.root, on: tab.on, timeout: 3000 });
    if (result.code !== 0 || !result.stdout) return null;
    const xy = result.stdout.slice(0, 2);
    if (xy === "??" || xy.includes("A")) return "A";
    if (xy.includes("U")) return "U";
    return xy.includes("D") ? "D" : "M";
  } catch { return null; }
}

function storedView(path) {
  try { return globalThis.localStorage?.getItem(VIEW_KEY(path)); } catch { return null; }
}

function chooseView(tab, size) {
  const chosen = tab.view ?? tab.initialView ?? storedView(tab.path);
  tab.page = isPage(tab.path);
  tab.view = tab.page && tab.on ? null : viewFor(tab.path, chosen, size);
  tab.initialView = null;
}

function replaceText(tab, text) {
  if (text !== null && tab.code && tab.raw === text) return;
  tab.raw = text;
  tab.code?.release(); tab.code = null;
  tab.fileError = null;
  if (text === null) tab.fileError = "gone";
  else if (text.includes("\0")) tab.fileError = "binary";
  tab.gen++; tab.parts = null;
  if (tab.fileError) { tab.view = null; return; }
  const lang = shared("patchbay.ui")?.lang ?? "en";
  const value = clip(text, EDITOR_TEXT_MAX, t(lang, "truncated"));
  tab.head = text.split("\n", 60).join("\n");
  chooseView(tab, text.length);
  tab.parts = tab.view && !tab.page ? mdParts(value) : null;
  tab.code = EditorState.new(editorOptions(langOf(tab.path.split("/").pop()), value));
  selectLine(tab, Math.min(tab.line ?? 1, value.split("\n").length));
  updateEntry(tab);
}

export async function loadTab(tab, cx) {
  const generation = ++tab.generation;
  tab.line = selectedLine(tab);
  try {
    const [text, mark] = await Promise.all([readTextFile(tab.path, { on: tab.on }), gitMark(tab)]);
    if (tab.closed || tab.generation !== generation) return;
    tab.mark = mark; replaceText(tab, text);
    pageSoon(tab, cx);
    tab.lineCount = typeof text === "string" ? text.split("\n").length : 0;
    const changes = await readChanges(tab, text);
    if (tab.closed || tab.generation !== generation) return;
    tab.changes = changes; tab.changesText = text;
    if (tab.change && !changes[tab.change.at]) tab.change = null;
    gotoTab(tab, cx);
  } catch {
    if (tab.closed || tab.generation !== generation) return;
    tab.code?.release(); tab.code = null; tab.parts = null; tab.view = null; tab.fileError = "unreadable";
  }
  cx.notify();
}

export async function watchTab(tab, cx) {
  if (tab.on) return;
  const dir = tab.path.slice(0, tab.path.lastIndexOf("/")) || "/";
  try {
    while (!tab.closed) {
      tab.watch = watchFolder(dir);
      const paths = await tab.watch;
      if (tab.closed) return;
      if (paths.includes(tab.path) || paths.includes(dir)) cx.spawn((cx) => loadTab(tab, cx));
    }
  } catch { tab.watch = null; }
}
