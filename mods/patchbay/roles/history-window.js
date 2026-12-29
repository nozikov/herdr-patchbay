import { InputState, VirtualListScrollHandle } from "gpui-base";
import { props, settings, shared, setShared, closeOverlay, knownAgents } from "herdr";
import { terminals } from "./now.js";
import { isDark } from "../lib/tokens.js";
import { isStale, moveSel } from "../lib/jump.js";
import { PAGE, queryWords, previewOf } from "../lib/history.js";
import { knownId } from "../lib/session-id.js";
import { projectOf as projectOfConfig } from "../lib/new-session.js";
import { t } from "../lib/i18n.js";
import { historyView, KEY_CONTEXT, FIND_ACTION, ESCAPE_ACTION } from "../ui/history.js";
import { searchLogs, recentLogs, outsideSessions, folderExists } from "../io.js";
import { tok, ROWS, HISTORY_START, HISTORY_TYPING_MS } from "./shared.js";
import { historyPagingMethods, quietly } from "./history-paging.js";
import { historyBasics, historyRowsOf } from "./history-context.js";
import { focusWhenShown } from "./focus.js";

export const COPIED_MS = 2500;
const TEXT_FIELD_CONTEXTS = ["Input", "TextArea", "Textarea"];
const STARTS = new Set(["resume", "worktree"]);

let historyKeysBound = false;

function bindHistoryKeys(cx) {
  if (historyKeysBound) return;
  try {
    const contexts = [KEY_CONTEXT, ...TEXT_FIELD_CONTEXTS.map((c) => `${KEY_CONTEXT} > ${c}`)];
    cx.bind_keys([{ keystroke: "cmd-f", action: FIND_ACTION, context: KEY_CONTEXT },
      ...contexts.map((context) => ({ keystroke: "escape", action: ESCAPE_ACTION, context }))]);
    historyKeysBound = true;
  } catch {}
}

function historyState(p, cx) {
  const lang = p.lang ?? "en";
  const input = InputState.new({ placeholder: t(lang, "history.placeholder") });
  if (typeof p.query === "string" && p.query) input.set_value(p.query);
  const asked = input.value();
  return { lang, dark: p.dark !== false, density: p.density, start: typeof p.boot === "number" ? p.boot : Date.now(),
    projectId: typeof p.projectId === "string" ? p.projectId : null, scope: "all",
    input, scroll: VirtualListScrollHandle.new(), handle: cx.focus_handle(),
    names: new Map(), sideIds: new Set(), outside: new Set(), programs: [], folders: new Map(),
    want: typeof p.pick === "string" && p.pick ? p.pick : null, asked,
    recent: null, held: null, rows: [], wanted: PAGE, seenEnd: 0, picked: null, preview: null, previewFor: null, state: "searching",
    seq: 0, running: false, pending: null, typed: 0, pickSeq: 0, copiedFor: null, copiedAt: 0, done: false, closed: false };
}

const herdrPids = () => (terminals() ?? []).flatMap((x) => [x.pid, x.foreground?.pid]).filter(Number.isInteger);

function projectOf(config, id) {
  const p = projectOfConfig(config, id);
  return p ? { id: p.id, name: p.name || p.id } : null;
}

export const historyWindowMethods = {
  ...historyPagingMethods,

  initHistoryWindow(cx) {
    const hw = this.hw = historyState(props() ?? {}, cx);
    this.config = null;
    hw.input.on("change", (_e, cx) => this.historyTyped(cx));
    hw.input.on("submit", (e, cx) => (e?.secondary ? this.historyAct("worktree", cx) : this.historyEnter(cx)));
    bindHistoryKeys(cx);
    focusWhenShown(cx, () => hw.input);
    const readConfig = this.followConfig(cx, (cx) => this.historyRefilter(cx));
    cx.spawn(async (cx) => { await readConfig(cx); await this.historyOpen(cx); });
    cx.spawn(async (cx) => {
      hw.outside = await quietly(() => outsideSessions(herdrPids()), new Set());
      if (!hw.closed) this.historyRefilter(cx);
    });
  },

  async historyOpen(cx) {
    const hw = this.hw;
    const [basics, programs] = await Promise.all([historyBasics(), quietly(knownAgents, [])]);
    Object.assign(hw, { ...basics, programs });
    this.historySearch(cx);
  },

  historyTyped(cx) {
    const hw = this.hw;
    const n = ++hw.typed;
    hw.seq++;
    if (hw.input.value() !== hw.asked) hw.want = null;
    if (!hw.input.value().trim()) { this.historySearch(cx); return; }
    hw.state = "searching";
    cx.timer.after(HISTORY_TYPING_MS, (cx) => { if (n === hw.typed && !hw.closed) this.historySearch(cx); });
  },

  historySearch(cx) {
    const hw = this.hw;
    const ask = { words: queryWords(hw.input.value()), seq: ++hw.seq };
    hw.pending = null;
    if (!ask.words.length && hw.recent) { this.historyShow(hw.recent, cx); return; }
    hw.state = "searching";
    cx.notify();
    if (hw.running) hw.pending = ask;
    else this.historyRun(ask, cx);
  },

  historyRun(ask, cx) {
    const hw = this.hw;
    const stale = () => ask.seq !== hw.seq || hw.closed;
    const find = () => (ask.words.length ? searchLogs(ask.words, { names: hw.names, stale }) : recentLogs({ stale }));
    hw.running = true;
    cx.spawn(async (cx) => {
      const found = await quietly(find, null);
      hw.running = false;
      this.historyNext(cx);
      if (stale()) this.historyFill(cx);
      else this.historyFound(ask.words, found, cx);
    });
  },

  historyNext(cx) {
    const hw = this.hw, next = hw.pending;
    hw.pending = null;
    if (next && next.seq === hw.seq && !hw.closed) this.historyRun(next, cx);
  },

  historyFound(words, found, cx) {
    const hw = this.hw;
    if (!found) { hw.state = "failed"; cx.notify(); return; }
    const held = { ...found, words };
    if (!words.length) hw.recent = held;
    this.historyShow(held, cx);
  },

  historyShow(held, cx) {
    const hw = this.hw;
    Object.assign(hw, { held, state: "idle", wanted: PAGE, seenEnd: 0 });
    hw.scroll.scroll_to_item(0, "top");
    this.historyRefilter(cx);
    this.historyFill(cx);
  },

  historyScope() {
    return projectOf(this.config, this.hw.projectId) ? this.hw.scope : "all";
  },

  historyLive() {
    const published = shared(ROWS);
    const rows = isStale(published, this.hw.start) ? [] : published.rows;
    return new Map(rows.map((r) => [r.id, { tab: r.tab ?? null, state: r.state }]));
  },

  historyRefilter(cx) {
    const hw = this.hw, held = hw.held;
    hw.rows = held ? historyRowsOf(held, { config: this.config, names: hw.names, live: this.historyLive(), outside: hw.outside,
      scope: this.historyScope(), projectId: hw.projectId, sideIds: hw.sideIds }) : [];
    if (this.historyLand(cx)) return;
    const kept = hw.rows.some((r) => r.id === hw.picked);
    this.historyPick(kept ? hw.picked : hw.rows[0]?.id ?? null, cx);
  },

  historyLand(cx) {
    const hw = this.hw;
    const at = hw.want ? hw.rows.findIndex((r) => r.id === hw.want) : -1;
    if (at < 0) return false;
    hw.want = null;
    hw.scroll.scroll_to_item(at, "center");
    this.historyPick(hw.rows[at].id, cx);
    return true;
  },

  historyPick(id, cx) {
    const hw = this.hw;
    const row = hw.rows.find((r) => r.id === id) ?? null;
    const n = ++hw.pickSeq;
    hw.picked = row?.id ?? null;
    if (!row || hw.folders.has(row.cwd)) { this.historyPreview(row); cx.notify(); return; }
    hw.preview = null; hw.previewFor = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const exists = await quietly(() => folderExists(row.cwd), false);
      hw.folders.set(row.cwd, exists);
      if (n !== hw.pickSeq || hw.closed) return;
      this.historyPreview(row);
      cx.notify();
    });
  },

  historyPreview(row) {
    const hw = this.hw;
    const conv = row ? hw.held?.convs.find((c) => c.path === row.path) : null;
    hw.preview = conv ? previewOf(row, conv, { folderExists: hw.folders.get(row.cwd) }) : null;
    hw.previewFor = conv ? row.id : null;
  },

  historyMove(delta, cx) {
    const hw = this.hw, rows = hw.rows;
    hw.want = null;
    if (!rows.length) return;
    const i = moveSel(Math.max(0, rows.findIndex((r) => r.id === hw.picked)), delta, rows.length);
    hw.scroll.scroll_to_item(i);
    if (rows[i].id !== hw.picked) this.historyPick(rows[i].id, cx);
    this.historyNear(i + 1, cx);
  },

  historyKey(e, cx) {
    const k = e.keystroke ?? e.key;
    if (k === "down") this.historyMove(1, cx);
    else if (k === "up") this.historyMove(-1, cx);
    else if (k === "enter") this.historyEnter(cx);
    else if (k === "cmd-enter") this.historyAct("worktree", cx);
    else return;
    cx.stop_propagation();
  },

  historyEnter(cx) {
    this.historyAct(this.historyPicked()?.live ? "jump" : "resume", cx);
  },

  historyPicked() {
    const hw = this.hw;
    const row = hw.rows.find((r) => r.id === hw.picked) ?? null;
    return row && hw.previewFor === row.id ? row : null;
  },

  historyAct(kind, cx) {
    const hw = this.hw, row = this.historyPicked();
    if (hw.done || !row) return;
    if (kind === "copyId") { this.historyCopy(row, cx); return; }
    if (kind === "jump" && row.live?.tab) {
      hw.done = true;
      this.pick({ id: row.id, tab: row.live.tab });
      return;
    }
    if (!STARTS.has(kind) || row.live || (kind === "resume" && !hw.preview.canResume)) return;
    hw.done = true;
    setShared(HISTORY_START, { at: Date.now(), kind, agent: row.agent, id: row.id, cwd: row.cwd,
      name: row.title, task: row.task ?? null, projectId: row.projectId ?? null });
    closeOverlay(props().overlay);
  },

  historyCopy(row, cx) {
    const id = knownId(row.id);
    if (!id) return;
    cx.write_to_clipboard(id);
    Object.assign(this.hw, { copiedFor: row.id, copiedAt: Date.now() });
    cx.notify();
    cx.timer.after(COPIED_MS, (cx) => cx.notify());
  },

  historyClear(cx) {
    const hw = this.hw;
    hw.input.set_value("");
    hw.input.focus();
    this.historyTyped(cx);
  },

  historyEscape(cx) {
    if (this.hw.input.value()) this.historyClear(cx);
    else closeOverlay(props().overlay);
  },

  historyHandlers() {
    const hw = this.hw;
    return {
      key: (e, cx) => this.historyKey(e, cx),
      find: () => hw.input.focus(),
      escape: (cx) => this.historyEscape(cx),
      clear: (cx) => this.historyClear(cx),
      scope: (v, cx) => { Object.assign(hw, { scope: v, wanted: PAGE }); this.historyRefilter(cx); this.historyFill(cx); },
      seen: (end) => { hw.seenEnd = end; },
      wheel: (cx) => this.historyNear(hw.seenEnd, cx),
      pick: (id, cx) => { hw.want = null; this.historyPick(id, cx); },
      resume: (cx) => this.historyAct("resume", cx),
      worktree: (cx) => this.historyAct("worktree", cx),
      jump: (cx) => this.historyAct("jump", cx),
      copyId: (cx) => this.historyAct("copyId", cx),
      close: () => closeOverlay(props().overlay),
    };
  },

  renderHistory() {
    const hw = this.hw, now = Date.now();
    const lang = this.config?.language ?? hw.lang;
    const tk = tok(isDark(this.config?.theme, settings()?.dark ?? hw.dark), this.config?.density ?? hw.density);
    const copied = hw.copiedFor === hw.picked && now - hw.copiedAt < COPIED_MS;
    const preview = hw.preview && hw.previewFor === hw.picked ? { ...hw.preview, copied } : null;
    return historyView({ lang, now, query: hw.input.value(), input: hw.input, scroll: hw.scroll, handle: hw.handle,
      scope: this.historyScope(), project: projectOf(this.config, hw.projectId), rows: hw.rows, picked: hw.picked, preview,
      state: this.historyPhase(), more: this.historyHasMore(), programs: hw.programs }, tk, (k, p) => t(lang, k, p), this.historyHandlers());
  },
};
