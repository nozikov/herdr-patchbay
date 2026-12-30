import { settings, shared, setShared } from "herdr";
import { terminals, agents, spaces } from "./now.js";
import { bareId, isBareId, idResolvesItself, liveAgents, liveShells, copyTabs, placeForSpace, logAgentOf, addressIds, idChanges } from "../lib/live.js";
import { stampBare, claimRecord, relink } from "../lib/store.js";
import { isParkedRecord, claimParked, settleParkedFrom } from "../lib/parked-store.js";
import { wakeLive, forgetSleep } from "../lib/asleep-store.js";
import { withFormer } from "../lib/record-base.js";
import { withAsks } from "../lib/owner-asks-count.js";
import { asleepSessions, inTheirTabs, namedBack, withoutLeft } from "../lib/asleep.js";
import { BINDINGS, bindingFor } from "../lib/binding.js";
import { matchPending } from "../lib/new-session.js";
import { lookDue, rereadEvery } from "../lib/created.js";
import { isDark } from "../lib/tokens.js";
import { tabsShare, tabsUi, tabPlaces } from "../lib/tabs.js";
import { sessionRows } from "../lib/jump.js";
import { boardCards } from "../lib/parked.js";
import { boardShare } from "../lib/board-said.js";
import { unopened } from "../lib/update-left.js";
import { slatesShare } from "../lib/clean-slate.js";
import { talksShare } from "../lib/talks.js";
import { ideaWork } from "../lib/ideas.js";
import { t } from "../lib/i18n.js";
import { epicsCached, EPICS } from "../lib/epics-share.js";
import { IDEAS_WORK, claudeDir, codexDir } from "../io.js";
import { updatesFor } from "./update-versions.js";
import { placedTerminals } from "./placed.js";
import { tok, SAFETY, ROWS, SESSIONS_BOARD, SESSION_SAID, SESSION_SAID_ASK, PENDING, TABS, TALKS, OWNER_ASKS } from "./shared.js";

const CODE_TABS = "patchbay.code.tabs";

function shareFullSaid(view, full) {
  if (full == null && view.published?.[SESSION_SAID] == null) return;
  view.share(SESSION_SAID, full);
  if (full == null) delete view.published[SESSION_SAID];
}

const TALKS_LEFT_BEHIND_MS = 60000;

function shareTalks(view, cards, asks) {
  const timesOf = (id) => {
    const facts = view.logs.get(id)?.facts;
    return { ownerAt: facts?.ownerAt, ownChatAt: facts?.ownChatAt, turnAt: facts?.lastUserAt };
  };
  const worlds = talksShare(cards, asks, timesOf), now = Date.now();
  if (Object.keys(worlds).length) view.talksAt = now;
  else if (now - (view.talksAt ??= now) > TALKS_LEFT_BEHIND_MS) return;
  if (Object.keys(worlds).length || shared(TALKS)) view.share(TALKS, { worlds });
}

function stampStore(view) {
  if (!view.store) return;
  const stamped = stampBare(wakeLive(view.store, view.live, view.closing, Date.now()), view.live, Date.now());
  if (stamped !== view.store) { view.store = stamped; view.dirty = true; view.flush(); }
}

const WATCHED_FOLDER_OF = new Map([["claude", claudeDir], ["codex", codexDir]]);

const STATUS_TELLS_OF_WRITES = new Set(["antigravity"]);

function folderWatched(view, agent) {
  if (STATUS_TELLS_OF_WRITES.has(agent)) return true;
  const folder = WATCHED_FOLDER_OF.get(agent);
  return Boolean(folder) && view.watching.has(folder());
}

function lookAgain(view, a, now) {
  const log = view.logs.get(a.id);
  if (!log || view.due.has(a.id)) return false;
  if (!log.path) return lookDue(log, now, SAFETY);
  const every = rereadEvery({ status: a.status, turnState: log.facts?.turnState, watched: folderWatched(view, log.agent) }, SAFETY);
  return now - (view.last.get(a.id) ?? 0) >= every;
}

function scanLive(view, now) {
  const ids = new Set();
  for (const a of view.live) {
    if (ids.has(a.id)) continue;
    ids.add(a.id);
    if (view.statuses.get(a.id) !== a.status) { view.counts.statusChanges++; view.statuses.set(a.id, a.status); view.request(a.id); }
    if (lookAgain(view, a, now)) view.request(a.id);
  }
  return ids;
}

function forgetGone(view, ids) {
  for (const id of [...view.statuses.keys()]) {
    if (!ids.has(id)) { view.statuses.delete(id); view.due.delete(id); view.logs.delete(id); view.last.delete(id); }
  }
}

function askPids(view) {
  for (const term of terminals()) {
    const pid = term.foreground?.pid;
    if (!term.parent && pid && !term.labels?.["revive.session"] && !(pid in view.pids) && !view.pidsTried.has(pid)
      && logAgentOf(term)) { view.pidsTried.add(pid); view.needPids = true; }
  }
}

function bareMoves(view, live) {
  const previous = new Map();
  for (const a of live) {
    if (a.bare || !Number.isInteger(a.pid)) continue;
    const id = bareId(a.address, a.pid);
    if (Object.hasOwn(view.store?.records ?? {}, id)) previous.set(a.address, { id, agent: a.agent });
  }
  return previous;
}

function claimed(store, a, entry, now) {
  const waitsForId = isBareId(a.id) && idResolvesItself(a.agent);
  const next = claimParked(claimRecord(store, a.id, entry, now), a.id, entry.parkedFrom, { waitsForId, agent: a.agent });
  return withFormer(next, a.id, entry.parkedFrom, store);
}

function settled(store, from, to) {
  const wokenFrom = store.records?.[from]?.parkedFrom;
  const linked = withFormer(relink(store, from, to), to, from, store);
  if (isBareId(to)) return linked;
  const next = withFormer(settleParkedFrom(linked, to), to, wokenFrom, store);
  return wokenFrom && wokenFrom !== to ? forgetSleep(next, wokenFrom) : next;
}

const boundInTheChat = (term) => bindingFor(shared(BINDINGS), term, shared(ROWS)?.boot);

export const liveMethods = {
  snapshot() {
    return liveAgents(placedTerminals(), { agents: agents(), spaces: spaces(), pids: this.pids, boundTo: boundInTheChat, known: this.knownKeys });
  },

  tick(cx) {
    if (!this.loaded) return;
    this.live = this.snapshot();
    this.followIds(this.live);
    this.dropBare(this.live);
    if (cx && this.launchDone) this.markShown(cx);
    this.claimPending();
    stampStore(this);
    if (this.role === "sidebar" && cx) this.deliverFirst(cx);
    this.counts.ticks++;
    const ids = scanLive(this, Date.now());
    forgetGone(this, ids);
    if (cx && this.editing?.kind === "session" && !ids.has(this.editing.id)) this.endRename(cx);
    this.watchStopped(cx);
    askPids(this);
    this.publish(this.live, cx);
  },

  dropBare(live) {
    if (!this.store || this.agentsUnnamed) return;
    const ids = new Set(live.map(a => a.id));
    const records = { ...this.store.records };
    let changed = false;
    for (const id of Object.keys(records)) if (isBareId(id) && !ids.has(id) && !isParkedRecord(records[id])) { delete records[id]; changed = true; }
    if (changed) { this.store = { ...this.store, records }; this.dirty = true; this.flush(); }
  },

  followIds(live) {
    const previous = this.addressIds || bareMoves(this, live);
    const changes = idChanges(previous, live, this.store?.records);
    this.addressIds = addressIds(live);
    if (!changes.length) return;
    for (const [from, to] of changes) this.store = settled(this.store, from, to);
    this.dirty = true;
    this.flush();
  },

  claimPending() {
    const entries = shared(PENDING);
    if (!Array.isArray(entries) || !entries.length) return;
    const now = Date.now();
    const { claims, keep } = matchPending(entries, this.live, spaces(), now);
    if (!claims.length && keep.length === entries.length) return;
    for (const { entry, sessionId } of claims) this.store = claimed(this.store, this.live.find((a) => a.id === sessionId), entry, now);
    if (claims.length) { this.dirty = true; this.flush(); }
    setShared(PENDING, keep);
  },

  publish(live, cx = null) {
    if (this.role !== "sidebar" || !this.loaded || !this.config) return;
    const dark = isDark(this.config.theme, settings()?.dark);
    const tk = tok(dark, this.config.density);
    const sessions = this.sessions(live), asks = shared(OWNER_ASKS)?.worlds;
    const asleep = asleepSessions(this.store, sessions, this.config), tabbed = [...sessions, ...inTheirTabs(asleep)];
    const shells = withoutLeft(liveShells(placedTerminals(), spaces(), this.knownKeys), asleep).map((sh) => ({ ...sh, ...placeForSpace(this.config, sh.spaceName, sh.cwd) }));
    const codeTabs = Object.values(shared(CODE_TABS) ?? {}).map((e) => ({ tab: e?.tab, cwd: e?.root, ...placeForSpace(this.config, null, e?.root) }));
    this.share(TABS, { boot: this.boot, tabs: tabsShare(withAsks(tabbed, asks), this.config, tk.channel),
      places: tabPlaces(tabbed, [...copyTabs(sessions, this.live), ...shells, ...codeTabs], this.config) });
    this.share("patchbay.ui", tabsUi(tk, dark, this.config.language, this.config));
    const rows = sessionRows(sessions, namedBack(this.live, this.store), this.config, updatesFor(this, sessions));
    this.share(ROWS, { boot: this.boot, rows });
    this.share(EPICS, epicsCached(this.epicsCache ??= {}, this.epicSnap, { config: this.config, rows, boot: this.boot }));
    const say = (k, p) => t(this.config.language, k, p);
    this.forgetResumed(sessions.map((s) => s.id));
    const board = boardShare(boardCards(this.store, sessions, this.config, say, asleep), shared(SESSION_SAID_ASK));
    this.share(SESSIONS_BOARD, { boot: this.boot, cards: board.cards, ...slatesShare(this.cleanSlates, unopened(this.store)) });
    shareFullSaid(this, board.full);
    shareTalks(this, board.cards, asks);
    this.share(IDEAS_WORK, { boot: this.boot, work: ideaWork(sessions, (k, p) => t(this.config.language, k, p)) });
    if (cx) this.takeSessionActs(cx);
  },
};
