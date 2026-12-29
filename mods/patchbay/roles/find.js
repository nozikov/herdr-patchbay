import { InputState, VirtualListScrollHandle } from "gpui-base";
import { props, shared, setShared, closeOverlay, home } from "herdr";
import { showTab } from "./open-tab.js";
import { TABS, WIDE_TABS, itemsOf, foundFor } from "../lib/find.js";
import { settingRows } from "../lib/find-settings.js";
import { scopeLabel, shortened } from "../lib/find-files.js";
import { moveSel } from "../lib/jump.js";
import { t } from "../lib/i18n.js";
import { findView, KEY_CONTEXT, FIND_TAB_NEXT, FIND_TAB_PREV, FIND_ESCAPE } from "../ui/find.js";
import { findSourcesMethods, sourcesState, SOURCE_OPENS } from "./find-sources.js";
import { emptyKey, keptHistory } from "./find-verdict.js";
import { tok, CMD_TICK, SETTINGS_REQ, FIND_FLIP, FIND_SHOW, FIND_SEEN, FIND_MEMORY, TEXT_FIELD_CONTEXTS, newerAt } from "./shared.js";
import { markOf } from "../lib/world-mark.js";
import { focusWhenShown } from "./focus.js";

const KEYS = [["tab", FIND_TAB_NEXT], ["shift-tab", FIND_TAB_PREV], ["escape", FIND_ESCAPE]];
const knownTab = (tab) => (TABS.includes(tab) ? tab : null);

let findKeysBound = false;

function bindFindKeys(cx) {
  if (findKeysBound) return;
  try {
    const contexts = [KEY_CONTEXT, ...TEXT_FIELD_CONTEXTS.map((c) => `${KEY_CONTEXT} > ${c}`)];
    cx.bind_keys(KEYS.flatMap(([keystroke, action]) => contexts.map((context) => ({ keystroke, action, context }))));
    findKeysBound = true;
  } catch {}
}

export function sessionRow(r, homeDir = "") {
  const folder = r.dir ?? r.cwd;
  return { id: r.id, kind: "sessions", title: r.name ?? "", sub: [r.task, r.world].filter(Boolean).join(" "), meta: r.project ?? "",
    ...markOf(r), state: r.state, glyph: r.glyph ?? null, tab: r.tab ?? null, where: folder ? shortened(folder, homeDir) : r.project ?? "" };
}

const answer = (at) => setShared(FIND_SEEN, { id: props()?.overlay ?? null, at });

function findState(p) {
  const memory = shared(FIND_MEMORY) ?? {};
  const lang = p.lang ?? "en";
  const rows = Array.isArray(p.rows) ? p.rows : [];
  const openedAt = typeof p.openedAt === "number" ? p.openedAt : Date.now();
  const start = typeof p.boot === "number" ? p.boot : Date.now();
  return { lang, dark: p.dark !== false, density: p.density, scope: p.scope ?? null,
    tab: knownTab(p.tab) ?? knownTab(memory.tab) ?? "all", wide: memory.wide === true,
    byKind: { sessions: rows.map((r) => sessionRow(r, home() ?? "")), settings: settingRows(lang), files: [], history: [], tasks: [], ideas: [] },
    input: null, placeholder: null, scroll: VirtualListScrollHandle.new(), sel: null,
    flipAt: openedAt, showAt: openedAt, done: false, closed: false, ...sourcesState(start) };
}

const OPENS = {
  sessions: (_view, row) => {
    if (!row.tab) return false;
    showTab(row.tab);
    return true;
  },
  settings: (_view, row) => { setShared(SETTINGS_REQ, { at: Date.now(), section: row.section, row: row.row }); return true; },
  ...SOURCE_OPENS,
};

export const findMethods = {
  ...findSourcesMethods,

  initFind(cx) {
    this.fd = findState(props() ?? {});
    this.findField();
    bindFindKeys(cx);
    this.findSourcesInit(cx);
    focusWhenShown(cx, () => this.fd.input);
    cx.timer.every(CMD_TICK, (cx) => this.findTick(cx));
  },

  findPlaceholder() {
    const fd = this.fd;
    if (fd.tab === "files" && fd.scope) return t(fd.lang, "find.filesPlaceholder", { scope: scopeLabel(fd.scope) });
    return t(fd.lang, "find.placeholder");
  },

  findField() {
    const fd = this.fd, placeholder = this.findPlaceholder();
    if (fd.input && fd.placeholder === placeholder) return;
    const old = fd.input;
    const input = InputState.new({ placeholder });
    if (old) { input.set_value(old.value()); old.release(); }
    input.on("change", (_e, cx) => { fd.sel = null; fd.scroll.scroll_to_item(0, "top"); this.findTyped(cx); cx.notify(); });
    input.on("submit", (_e, cx) => this.findPick(this.findCurrent(), cx));
    Object.assign(fd, { input, placeholder });
    input.focus();
  },

  findTick(cx) {
    const fd = this.fd;
    if (fd.closed) return;
    const flip = shared(FIND_FLIP);
    if (newerAt(flip, fd.flipAt)) { fd.flipAt = flip.at; answer(flip.at); this.findFlip(cx); }
    const show = shared(FIND_SHOW);
    if (newerAt(show, fd.showAt)) { fd.showAt = show.at; answer(show.at); this.findTab(show.tab, cx); }
    this.findTasksTick(cx);
  },

  findRemember() {
    setShared(FIND_MEMORY, { tab: this.fd.tab, wide: this.fd.wide });
  },

  findReset(cx) {
    this.fd.sel = null;
    this.fd.scroll.scroll_to_item(0, "top");
    this.findRemember();
    cx?.notify?.();
  },

  findTab(id, cx) {
    const tab = knownTab(id);
    if (!tab) return;
    Object.assign(this.fd, { tab, note: null });
    this.findField();
    this.findReset(cx);
    this.findWant(cx);
    this.findHistory(this.fd.input.value(), cx);
    this.findHistoryUnread(cx);
  },

  findWide(on, cx) {
    this.fd.wide = on === true;
    this.findReset(cx);
    this.findWant(cx);
  },

  findClear(cx) {
    this.fd.input.set_value("");
    this.fd.sel = null;
    this.fd.scroll.scroll_to_item(0, "top");
    this.findTyped(cx);
    this.fd.input.focus();
    cx?.notify?.();
  },

  findFlip(cx) {
    if (WIDE_TABS.has(this.fd.tab)) this.findWide(!this.fd.wide, cx);
    else this.findTab("files", cx);
  },

  findItems() {
    const fd = this.fd, query = fd.input.value();
    const key = `${fd.tab}\n${fd.wide}\n${fd.gen}\n${fd.histFailed}\n${query}`;
    if (fd.memo?.key !== key) fd.memo = { key, rows: itemsOf(keptHistory(fd, foundFor(query)), fd.tab, query, fd.wide, fd.fileCache) };
    return fd.memo.rows;
  },

  findCurrent() {
    const rows = this.findItems();
    return rows.find((r) => r.id === this.fd.sel) ?? rows[0] ?? null;
  },

  findMove(delta, cx) {
    const fd = this.fd, rows = this.findItems();
    if (!rows.length) return;
    const i = moveSel(Math.max(0, rows.findIndex((r) => r.id === fd.sel)), delta, rows.length);
    fd.sel = rows[i].id;
    fd.scroll.scroll_to_item(i);
    this.findHistoryNear(i + 1, cx);
    cx?.notify?.();
  },

  findPick(row, cx) {
    if (this.fd.done || !row) return;
    if (OPENS[row.kind]?.(this, row, cx)) this.findClose();
  },

  findClose() {
    if (this.fd.done) return;
    this.fd.done = true;
    closeOverlay(props().overlay);
  },

  findEmpty() {
    return t(this.fd.lang, emptyKey(this.fd));
  },

  renderFind() {
    const fd = this.fd;
    const items = this.findItems();
    const current = items.find((r) => r.id === fd.sel) ?? items[0] ?? null;
    return findView(items, { tab: fd.tab, wide: fd.wide, input: fd.input, scroll: fd.scroll, current: current?.id ?? null,
      selected: current, empty: this.findEmpty(), note: fd.note }, tok(fd.dark, fd.density), fd.lang, this.findHandlers());
  },

  findHandlers() {
    const fd = this.fd;
    return {
      tab: (id, _e, cx) => this.findTab(id, cx),
      wide: (on, _e, cx) => this.findWide(on, cx),
      pick: (row, cx) => this.findPick(row, cx),
      move: (d, cx) => this.findMove(d, cx),
      close: () => this.findClose(),
      clear: (_e, cx) => this.findClear(cx),
      seen: (end) => { fd.seenEnd = end; },
      wheel: (cx) => this.findHistoryNear(fd.seenEnd, cx),
    };
  },
};
