import { epicSessions } from "../lib/epics-share.js";
import { props, settings, setShared, shared, closeOverlay } from "herdr";
import { InputState } from "gpui-base";
import { isDark } from "../lib/tokens.js";
import { staleBoot, isStale } from "../lib/jump.js";
import { repoIndex, buildBoard, boardWorlds, COLUMNS } from "../lib/tasks.js";
import { neverFetched } from "../lib/tasks-store.js";
import { t } from "../lib/i18n.js";
import { tasksView } from "../ui/tasks.js";
import { readTasks } from "../io.js";
import { browse } from "./tasks-epic.js";
import { SESSIONS_TAB } from "../lib/parked.js";
import { tok, CMD_TICK, LATE, ROWS, SETTINGS_REQ, TASKS_REFRESH, TASKS_SHOW, TASKS_START, TASKS_TAB, TASKS_STATE, TEXT_FIELD_CONTEXTS, newerAt } from "./shared.js";
import { focusWhenShown } from "./focus.js";

const KEY_TABS = ["board", SESSIONS_TAB];
const keyTab = (tab) => (KEY_TABS.includes(tab) ? tab : null);
const ASK_GRACE_MS = 30000;
let tasksKeysBound = false;

function bindTasksKeys(cx) {
  if (tasksKeysBound) return;
  try {
    cx.bind_keys([{ keystroke: "cmd-f", action: "pb_tasks_find", context: "pb_tasks" },
      { keystroke: "escape", action: "pb_tasks_find_clear", context: "pb_tasks" },
      ...TEXT_FIELD_CONTEXTS.map((c) => ({ keystroke: "escape", action: "pb_tasks_find_clear", context: `pb_tasks > ${c}` }))]);
    tasksKeysBound = true;
  } catch {}
}

const refreshing = (tw, state, now) => Boolean(state.busy) ||
  (tw.askedAt != null && now - tw.askedAt < ASK_GRACE_MS && (state.at ?? 0) < tw.askedAt);

export function findField(tw, placeholder) {
  const find = InputState.new({ placeholder });
  find.on("change", (_e, cx) => cx.notify());
  find.on("focus", (_e, cx) => { tw.focusedFields.add(find); cx.notify(); });
  find.on("blur", (_e, cx) => { tw.focusedFields.delete(find); cx.notify(); });
  return find;
}

const shownState = (published, snap) => published ?? { sources: Object.fromEntries(Object.entries(snap?.sources ?? {})
  .map(([k, v]) => [k, { connected: v.connected, error: v.error }])), busy: false, at: snap?.at ?? 0 };

const boardOptions = (view, snap, now) => ({ config: view.config, index: repoIndex(view.config, snap.remotes.map), sessions: view.tasksSessions(), now });

export const wholeBoard = (view, snap, now) => buildBoard(snap, { ...boardOptions(view, snap, now), world: null, expanded: new Set(COLUMNS) });

function boardOf(view, snap, lang, now) {
  const tw = view.tw, config = view.config;
  if (!snap || !config || neverFetched(snap)) return { board: null, worlds: [], updated: null };
  const o = boardOptions(view, snap, now);
  const all = wholeBoard(view, snap, now);
  const worlds = boardWorlds(all, config.worlds, t(lang, "sidebar.other"));
  if (tw.world != null && !worlds.some((w) => w.id === tw.world)) tw.world = null;
  const board = buildBoard(snap, { ...o, world: tw.world, expanded: tw.expanded, query: tw.find.value() });
  const oks = Object.values(snap.sources ?? {}).map((s) => s.okAt).filter((x) => typeof x === "number");
  return { board, worlds, updated: oks.length ? Math.max(...oks) : snap.at || null };
}

const NO_BOARD = { board: null, worlds: [], updated: null };

const pickCard = (view, card) => view.pick({ id: card.session.id, tab: card.session.tab });

export const tasksWindowMethods = {
  initTasksWindow(cx) {
    const p = props() ?? {};
    this.tw = { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, snap: null, world: null, expanded: new Set(),
      tab: keyTab(p.tab) ?? "board", shownTab: null, showAt: typeof p.opened === "number" ? p.opened : Date.now(),
      tabOver: null, rename: null, doneOpen: new Set(), start: typeof p.boot === "number" ? p.boot : Date.now(),
      askedAt: null, focusedFields: new Set(), want: typeof p.card === "string" && p.card ? p.card : null };
    this.tw.find = findField(this.tw, t(this.tw.lang, "tasks.find.ph"));
    this.initTasksSessions(this.tw.lang);
    this.initTasksAdd(this.tw.lang);
    this.initTasksPane();
    this.tw.handle = cx.focus_handle();
    bindTasksKeys(cx);
    focusWhenShown(cx, () => this.tasksFindField());
    this.tasksTabShown();
    this.tw.stateAt = this.tasksState()?.at ?? null;
    this.config = null;
    setShared(TASKS_REFRESH, { at: Date.now() });
    const readConfig = this.followConfig(cx, (cx) => cx.notify());
    this.tw.readConfig = readConfig;
    const readSnap = async (cx) => {
      try { this.tw.snap = await readTasks(); } catch {}
      this.tasksPaneLand(cx);
      cx.notify();
    };
    cx.spawn(async (cx) => { await readConfig(cx); await readSnap(cx); });
    cx.timer.every(CMD_TICK, (cx) => {
      this.tasksTabShown();
      this.tasksShowTick(cx);
      this.sessionTaskFetch(cx);
      this.sessionGiveBack();
      const at = this.tasksState()?.at ?? null;
      if (at === this.tw.stateAt) return;
      this.tw.stateAt = at;
      cx.spawn(readSnap);
    });
  },

  tasksShowTick(cx) {
    const req = shared(TASKS_SHOW);
    if (!newerAt(req, this.tw.showAt)) return;
    this.tw.showAt = req.at;
    const tab = keyTab(req.tab);
    if (!tab || Date.now() - req.at > LATE) return;
    if (tab === this.tw.tab) {
      this.tw.shownTab = null;
      this.tasksTabShown();
      cx.notify();
      return;
    }
    this.tasksTabHandlers().tab(tab, cx);
  },

  tasksTabShown() {
    const tw = this.tw;
    if (tw.shownTab === tw.tab) return;
    tw.shownTab = tw.tab;
    setShared(TASKS_TAB, { id: props()?.overlay ?? null, tab: tw.tab, at: Date.now() });
  },

  tasksState() {
    const st = shared(TASKS_STATE);
    return staleBoot(st, this.tw.start) ? null : st;
  },

  tasksSessions() {
    const published = shared(ROWS);
    return epicSessions(isStale(published, this.tw.start) ? [] : published.rows);
  },

  renderTasks() {
    const tw = this.tw;
    const lang = this.config?.language ?? tw.lang;
    const tk = tok(isDark(this.config?.theme, settings()?.dark ?? tw.dark), this.config?.density ?? tw.density);
    const now = Date.now();
    const state = shownState(this.tasksState(), tw.snap);
    const onSessions = this.tasksOnSessions();
    if (!onSessions) this.sessionPaneDrop({ giveBack: false });
    const { board, worlds, updated } = onSessions ? NO_BOARD : boardOf(this, tw.snap, lang, now);
    const find = this.tasksFindModel();
    return tasksView({ lang, now, board, worlds, ...this.tasksViewTabs(lang), world: tw.world, state, expanded: tw.expanded, updated, find, handle: tw.handle,
      busy: refreshing(tw, state, now), noRepos: (this.config?.trackers?.reviewRepos ?? []).length === 0, task: this.tasksPaneModel(lang, now, board),
      ...(onSessions ? this.tasksSessionsModel(lang, now) : {}) }, tk, (k, p) => t(lang, k, p), {
      action: (card) => (card.session?.tab ? pickCard(this, card) : this.startFromCard(card, card.action)),
      url: browse,
      world: (id, cx) => { this.tasksPickWorld(id); cx.notify(); },
      more: (id, cx) => { if (tw.expanded.has(id)) tw.expanded.delete(id); else tw.expanded.add(id); cx.notify(); },
      connect: () => setShared(SETTINGS_REQ, { at: Date.now(), section: "trackers" }),
      close: () => { this.sessionSaidForget(); closeOverlay(props().overlay); },
      refresh: (cx) => this.tasksRefresh(cx),
      clear: (cx) => this.tasksFindEscape(cx),
      focusFind: () => this.tasksFindField().focus(),
      ...this.tasksTabHandlers(),
      ...this.tasksPaneHandlers(),
      ...this.tasksSessionsHandlers(),
    });
  },

  tasksRefresh(cx) {
    const tw = this.tw;
    if (refreshing(tw, shownState(this.tasksState(), tw.snap), Date.now())) return;
    tw.askedAt = Date.now();
    setShared(TASKS_REFRESH, { at: tw.askedAt });
    cx.notify();
  },

  tasksFindEscape(cx) {
    if (this.sessionParkClose(cx) || this.tasksRenameEnd(cx, true)) return;
    if (this.tasksAddClose(cx)) return;
    if (this.tasksPaneClose(cx) || this.sessionPaneClose(cx)) return;
    const field = this.tasksFindField();
    if (!field.value()) {
      this.sessionSaidForget();
      closeOverlay(props().overlay);
      return;
    }
    field.set_value("");
    cx.notify();
  },

  startFromCard(card, action) {
    const { id, kind, key, taskKey, title, url, projectId, repoFolder, branch, worldId, priority } = card;
    setShared(TASKS_START, { card: { id, kind, key, taskKey, title, url, projectId, repoFolder, branch, worldId, ...(priority ? { priority } : {}) }, action: action ?? "start", at: Date.now() });
    closeOverlay(props().overlay);
  },
};
