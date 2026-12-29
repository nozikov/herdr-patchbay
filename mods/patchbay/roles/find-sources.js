import { props, shared, setShared, home } from "herdr";
import { run, layout } from "./now.js";
import { listFiles, searchLogs, recentLogs, moreLogs, readTasks, readIdeas } from "../io.js";
import { fileRows } from "../lib/find-files.js";
import { foundFor, wordsOf } from "../lib/find.js";
import { historyRow, taskRows, ideaRow } from "../lib/find-rows.js";
import { ideaRows } from "../lib/ideas.js";
import { repoIndex, buildBoard, COLUMNS } from "../lib/tasks.js";
import { neverFetched, refreshDue } from "../lib/tasks-store.js";
import { epicSessions } from "../lib/epics-share.js";
import { staleBoot, isStale } from "../lib/jump.js";
import { configFileOpen } from "../lib/settings.js";
import { t } from "../lib/i18n.js";
import { quietly, grown, failedPage, NEAR_END } from "./history-paging.js";
import { wantsMoreHistory } from "./find-verdict.js";
import { historyBasics, historyRowsOf } from "./history-context.js";
import { ROWS, FILES_OPEN, FILES_WAKE, HISTORY_REQ, TASKS_REQ, IDEAS_REQ, TASKS_STATE, TASKS_REFRESH, HISTORY_TYPING_MS } from "./shared.js";

const HISTORY_TABS = new Set(["all", "history"]);
const FAILED_LIST = Object.freeze({ paths: [], outside: new Set(), failed: true });
const typed = (fd, tab) => fd.tab === tab || (fd.tab === "all" && wordsOf(fd.input?.value()).length > 0);

export function sourcesState(start) {
  return { start, note: null, gen: 0, memo: null, fileCache: {}, filled: {}, filesFailed: false, filesSeq: 0, filesRead: false, filesWide: false,
    typed: 0, histAsked: false, histSeq: 0, hist: null, recent: null, histShown: null, histRunning: false, histAsk: null, histPending: null,
    histHeld: null, histFailed: null, histMore: false, seenEnd: 0,
    tasksSeq: 0, ideasSeq: 0, tasksAt: undefined, tasksAsked: false };
}

function openFile(view, row, cx) {
  const fd = view.fd, plan = configFileOpen(layout(), row.path, Date.now());
  if (!plan) {
    fd.note = t(fd.lang, "settings.nopanel");
    cx?.notify?.();
    return false;
  }
  for (const [name, args] of plan.runs) run(name, args);
  setShared(FILES_OPEN, { ...plan.post, sessionId: props()?.sessionId ?? null });
  run(FILES_WAKE);
  return true;
}

const ask = (key, value) => { setShared(key, { at: Date.now(), ...value }); return true; };

export const SOURCE_OPENS = {
  files: openFile,
  history: (view, row) => ask(HISTORY_REQ, { query: view.fd.input.value(), id: row.conv }),
  tasks: (_view, row) => ask(TASKS_REQ, { card: row.cardId, key: row.key }),
  ideas: (_view, row) => ask(IDEAS_REQ, { idea: row.idea }),
};

export const findSourcesMethods = {
  findSourcesInit(cx) {
    this.fd.tasksAt = this.findTasksState()?.at ?? null;
    const read = this.followConfig(cx, (cx) => this.findLocal(cx));
    this.findWant(cx);
    cx.spawn(async (cx) => {
      await read(cx);
      this.findWant(cx);
    });
  },

  findWant(cx) {
    this.findLoad(cx);
    if (typed(this.fd, "tasks")) this.findAskTasks();
    this.findHistoryStart(cx);
  },

  findHistoryStart(cx) {
    const fd = this.fd;
    if (fd.histAsked || fd.closed || !this.config || !HISTORY_TABS.has(fd.tab)) return;
    fd.histAsked = true;
    cx.spawn(async (cx) => {
      const basics = await historyBasics();
      if (fd.closed) return;
      fd.hist = basics;
      this.findHistory(fd.input.value(), cx);
    });
  },

  findFill(kind, rows, cx) {
    const fd = this.fd;
    if (fd.sel == null) fd.sel = this.findCurrent()?.id ?? null;
    fd.byKind = { ...fd.byKind, [kind]: rows };
    fd.filled = { ...fd.filled, [kind]: true };
    fd.gen++;
    cx?.notify?.();
  },

  findLoad(cx) {
    const fd = this.fd, wide = fd.wide, scope = fd.scope;
    if (!scope || fd.closed || !typed(fd, "files") || fd.filesWide || (fd.filesRead && !wide)) return;
    Object.assign(fd, { filesRead: true, filesWide: wide, filled: { ...fd.filled, files: false } });
    const seq = ++fd.filesSeq, folders = scope.folders ?? [];
    const stale = () => seq !== fd.filesSeq || fd.closed;
    cx.spawn(async (cx) => {
      const lists = await Promise.all(folders.map((f) => quietly(() => listFiles(f, wide, { stale }), FAILED_LIST)));
      if (stale()) return;
      const at = home() ?? "";
      fd.filesFailed = lists.some((l) => l.failed);
      this.findFill("files", folders.flatMap((f, i) => fileRows(f, lists[i].paths, lists[i].outside, scope, at)), cx);
    });
  },

  findTyped(cx) {
    const fd = this.fd, n = ++fd.typed;
    fd.note = null;
    fd.histSeq++;
    this.findWant(cx);
    if (!wordsOf(fd.input.value()).length) { this.findHistory(fd.input.value(), cx); return; }
    cx.timer.after(HISTORY_TYPING_MS, (cx) => { if (n === fd.typed && !fd.closed) this.findHistory(fd.input.value(), cx); });
  },

  findHistory(query, cx) {
    const fd = this.fd, words = wordsOf(query), found = foundFor(query);
    if (!fd.hist || fd.closed || !HISTORY_TABS.has(fd.tab) || fd.histShown === found) return;
    if (!words.length && fd.recent) { this.findHeld(fd.recent, found, cx); return; }
    const current = (a) => a?.found === found && a.seq === fd.histSeq;
    if (current(fd.histPending) || (fd.histRunning && current(fd.histAsk))) return;
    const next = { words, found, seq: ++fd.histSeq };
    if (fd.histRunning) fd.histPending = next;
    else this.findHistoryRun(next, cx);
  },

  findHistoryRun(asked, cx) {
    const fd = this.fd, { words, found, seq } = asked;
    const stale = () => seq !== fd.histSeq || fd.closed;
    const find = () => (words.length ? searchLogs(words, { names: fd.hist.names, stale }) : recentLogs({ stale }));
    Object.assign(fd, { histRunning: true, histAsk: asked, histFailed: null });
    cx.spawn(async (cx) => {
      const held = await quietly(find, null);
      const next = fd.histPending;
      Object.assign(fd, { histRunning: false, histPending: null });
      if (!stale()) this.findAnswered(held && { ...held, words }, found, cx);
      if (next && next.seq === fd.histSeq && !fd.closed) this.findHistoryRun(next, cx);
    });
  },

  findAnswered(held, found, cx) {
    if (held) { this.findFound(held, found, cx); return; }
    this.fd.histFailed = found;
    cx.notify();
  },

  findFound(held, found, cx) {
    if (!held.words.length) this.fd.recent = held;
    this.findHeld(held, found, cx);
  },

  findHeld(held, found, cx) {
    const fd = this.fd, ctx = { lang: fd.lang, now: Date.now(), home: home() ?? "" };
    Object.assign(fd, { histShown: found, histHeld: held, histFailed: held.failed ? found : null });
    const rows = historyRowsOf(held, { config: this.config, names: fd.hist.names, sideIds: fd.hist.sideIds, scope: "all" });
    this.findFill("history", rows.map((r) => historyRow(r, found, ctx)), cx);
    this.findHistoryUnread(cx);
  },

  findHistoryUnread(cx) {
    if (wantsMoreHistory(this.fd)) this.findHistoryNear(Infinity, cx);
  },

  findHistoryNear(index, cx) {
    const fd = this.fd, held = fd.histHeld, seq = fd.histSeq;
    if (fd.histMore || fd.closed || !held?.rest?.length || !HISTORY_TABS.has(fd.tab)) return;
    if (index < this.findItems().length - NEAR_END) return;
    const stale = () => fd.histHeld !== held || fd.histSeq !== seq || fd.closed;
    fd.histMore = true;
    cx.spawn(async (cx) => {
      const page = await quietly(() => moreLogs(held, { stale }), null);
      fd.histMore = false;
      if (stale()) this.findHistoryUnread(cx);
      else this.findFound(grown(held, page ?? failedPage()), fd.histShown, cx);
    });
  },

  findTasksState() {
    const st = shared(TASKS_STATE);
    return staleBoot(st, this.fd.start) ? null : st;
  },

  findAskTasks() {
    const fd = this.fd, st = this.findTasksState();
    if (fd.tasksAsked || !this.config || (st && !refreshDue(st, this.config, Date.now()))) return;
    fd.tasksAsked = true;
    setShared(TASKS_REFRESH, { at: Date.now() });
  },

  findTasksTick(cx) {
    const fd = this.fd, at = this.findTasksState()?.at ?? null;
    if (at === fd.tasksAt) return;
    fd.tasksAt = at;
    this.findTasks(cx);
  },

  findTasks(cx) {
    const fd = this.fd, seq = ++fd.tasksSeq;
    cx.spawn(async (cx) => {
      const snap = await quietly(readTasks, null);
      if (seq === fd.tasksSeq && !fd.closed) this.findFill("tasks", this.findBoard(snap), cx);
    });
  },

  findBoard(snap) {
    const config = this.config;
    if (!snap || !config || neverFetched(snap)) return [];
    const published = shared(ROWS);
    const sessions = epicSessions(isStale(published, this.fd.start) ? [] : published.rows);
    const board = buildBoard(snap, { config, index: repoIndex(config, snap.remotes.map), sessions, now: Date.now(), expanded: new Set(COLUMNS) });
    return taskRows(board, config);
  },

  async findLocal(cx) {
    const fd = this.fd;
    this.findTasks(cx);
    const seq = ++fd.ideasSeq;
    const doc = await quietly(readIdeas, null);
    if (seq !== fd.ideasSeq || fd.closed) return;
    const ctx = { lang: fd.lang, now: Date.now() };
    this.findFill("ideas", ideaRows(doc?.ideas ?? [], this.config).map((i) => ideaRow(i, ctx)), cx);
  },
};
