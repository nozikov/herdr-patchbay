import { shared, setShared, notify } from "herdr";
import { focused, layout, run, agents, spaces, machines, inOneTick } from "./now.js";
import { isAsleepRecord } from "../lib/asleep-store.js";
import { showTab } from "./open-tab.js";
import { takeAct, stackActive, childFor, flip, wantedView, actForTab, actSession, resendView, restartHold, hasChatAgent, chatless, hasStartScreen, START, STACK } from "../lib/view.js";
import { VIEWS } from "../lib/store.js";
import { currentRow, isStale, staleBoot } from "../lib/jump.js";
import { openedTab, OPENING_LATE_MS, OPENED_HOLD_MS } from "../lib/opening.js";
import { t } from "../lib/i18n.js";
import { VIEW_ACT, ROWS, SESSIONS_BOARD, OPENING, LATE, LAYOUT_SELECT, CHAT_RESTARTS, newerAt } from "./shared.js";

const RESEND_UNKEPT_MS = 1500;
const VIEW_DEBUG = "patchbay.view.debug";

function viewMemo(view, f) {
  let rows;
  const all = () => (rows ??= view.config ? view.keysRows().rows : []);
  return { f, rows: all, shown: () => currentRow(all(), f) };
}

function takeViewAct(view, take, memo) {
  const { f } = memo;
  const row = memo.shown();
  const id = actSession(take, memo.rows()) ?? take.id;
  if (id) {
    view.views.set(id, take.view);
    view.unsaved.set(id, { view: take.view, addr: take.addr ?? null, at: take.at, tries: 0 });
  }
  if (!actForTab(take, f?.tab, agents(), row) && (take.view !== "terminal" || row)) return;
  view.opened?.delete(f?.tab);
  view.selectView(chatless(row) ? "terminal" : take.view);
}

function openedView(view, tab) {
  const opened = view.opened?.get(tab);
  return opened && Date.now() < opened.until ? opened.view : null;
}

const canSettle = (view) => Boolean(view.config) && (view.keysReady || !isStale(shared(ROWS), view.keysStart));

function showOpened(view) {
  const opening = shared(OPENING), now = Date.now();
  if (!newerAt(opening, view.openingAt)) return;
  const tab = openedTab(spaces(), opening, now);
  view.awaitsOpened = !tab && now - opening.at < OPENING_LATE_MS;
  if (view.awaitsOpened) return;
  view.openingAt = opening.at;
  if (!tab) return;
  view.opened.set(tab, { view: opening.view, until: now + OPENED_HOLD_MS });
  showTab(tab, opening.view);
}

function chatOrphaned(view, active, memo) {
  const tab = memo.f?.tab;
  return active === childFor("chat") && view.keysReady && view.config && !memo.shown()
    && !hasChatAgent(tab, agents()) && !openedView(view, tab)
    && !restartHold(shared(CHAT_RESTARTS), tab, Date.now());
}

function coordinatorViewReady(row) {
  return row?.program?.coordinator === true && VIEWS.includes(row.view);
}

function settleTab(view, row, tab, coordinatorReady) {
  if (!canSettle(view)) return;
  view.viewTab = tab;
  view.coordinatorViewTab = coordinatorReady ? tab : null;
  view.selectView(openedView(view, tab) ?? wantedView(row, view.views, view.config.chat?.defaultView));
}

function settleView(view, active, memo) {
  const tab = memo.f?.tab;
  const row = memo.shown();
  const coordinatorReady = coordinatorViewReady(row);
  if (chatless(row) && !openedView(view, tab) && active === childFor("chat")) {
    view.selectView("terminal");
  } else if (tab !== view.viewTab || (coordinatorReady && view.coordinatorViewTab !== tab)) {
    settleTab(view, row, tab, coordinatorReady);
  } else if (chatOrphaned(view, active, memo)) {
    view.selectView("terminal");
  }
}

const hereReady = () => machines().find((m) => m.name === null)?.layout === "ready";

const isSession = (card) => !card.closed || card.slept === true || card.sleeping === true;

function noSessions(view) {
  if (spaces().length || !hereReady()) return false;
  const board = shared(SESSIONS_BOARD);
  if (Array.isArray(board?.cards) && !staleBoot(board, view.keysStart)) return !board.cards.some(isSession);
  return Boolean(view.store) && !Object.values(view.store.records ?? {}).some(isAsleepRecord);
}

function startScreen(view, active) {
  const bare = hasStartScreen(layout()) && noSessions(view);
  if (!bare && active !== START) return false;
  view.viewTab = undefined;
  const child = bare ? START : childFor("terminal");
  if (active !== child) run(LAYOUT_SELECT, { stack: STACK, child });
  return true;
}

function resendUnsaved(view, memo) {
  if (!view.unsaved.size || !view.config) return;
  const { act } = resendView(view.unsaved, { fresh: !isStale(shared(ROWS), view.keysStart), rows: memo.rows() }, Date.now(), RESEND_UNKEPT_MS);
  if (act) { view.viewAt = act.at; setShared(VIEW_ACT, act); }
}

function publishShown(view, tab, active) {
  const seen = JSON.stringify([tab, active]);
  if (seen === view.viewDebug) return;
  const leftChat = active !== childFor("chat") && view.shownActive !== active;
  view.viewDebug = seen;
  view.shownActive = active;
  if (leftChat) view.awayCount = (view.awayCount ?? 0) + 1;
  setShared(VIEW_DEBUG, { tab, active, away: `${view.keysStart}:${view.awayCount ?? 0}` });
}

export const viewMethods = {
  selectView(view) {
    const active = stackActive(layout(), STACK);
    if (active === null) return false;
    const want = childFor(view);
    if (active !== want) run(LAYOUT_SELECT, { stack: STACK, child: want });
    return true;
  },

  keysView(cx) {
    const active = stackActive(layout(), STACK);
    if (active === null) return;
    const f = focused();
    const row = this.shownRow(f);
    const next = flip(active === childFor("chat") ? "chat" : "terminal");
    if (next === "chat" && (chatless(row) || (!row && !hasChatAgent(f?.tab, agents())))) {
      if (this.config) notify({ title: t(this.config.language, "view.noAgent"), level: "info", timeout: 2500 });
      return;
    }
    this.selectView(next);
    this.viewTab = f?.tab;
    this.coordinatorViewTab = f?.tab;
    this.opened.delete(f?.tab);
    if (next === "chat") cx.timer.after(150, () => run("patchbay-chat.focus"));
    if (!row) return;
    this.postView({ id: row.id, addr: row.address ?? null, view: next, at: Date.now() });
  },

  postView(act) {
    this.views.set(act.id, act.view);
    this.unsaved.set(act.id, { view: act.view, addr: act.addr, at: act.at, tries: 0 });
    this.viewAt = act.at;
    setShared(VIEW_ACT, act);
  },

  viewFor(tab) {
    const row = this.keysRows().rows.find((r) => r.tab === tab);
    return openedView(this, tab) ?? wantedView(row, this.views, this.config?.chat?.defaultView);
  },

  viewOnRedraw() {
    const awaited = newerAt(shared(OPENING), this.openingAt);
    if (!awaited && focused()?.tab === this.viewTab) return;
    inOneTick(() => {
      const active = stackActive(layout(), STACK);
      if (active === null || startScreen(this, active)) return;
      if (awaited) showOpened(this);
      settleView(this, active, viewMemo(this, focused()));
    });
  },

  viewTick() {
    const active = stackActive(layout(), STACK);
    if (active === null || startScreen(this, active)) return;
    if (this.awaitsOpened) showOpened(this);
    const f = focused();
    const memo = viewMemo(this, f);
    const { take, at } = takeAct(shared(VIEW_ACT), this.viewAt, { now: Date.now(), ready: true, late: LATE });
    this.viewAt = at;
    if (take) takeViewAct(this, take, memo); else settleView(this, active, memo);
    resendUnsaved(this, memo);
    publishShown(this, f?.tab ?? null, stackActive(layout(), STACK));
  },
};
