import { watchFolder, shared } from "herdr";
import { watchBatch } from "../lib/live.js";
import { takeAct } from "../lib/view.js";
import { freshRequest } from "../lib/new-session.js";
import { configDue, configStart } from "../lib/settings.js";
import { loadConfig, writePerf, claudeDir, codexDir, CONFIG_SIGNAL, askProgramsAgain } from "../io.js";
import { pulse, lookOnRedraw } from "./pulse.js";
import { inOneTick } from "./now.js";
import { SLEEP_PASS_MS } from "./sleep.js";
import { SAFETY, STATUS_TICK, CMD, LATE, MENU_ACT, VIEW_ACT, WT_REQ, FINISH_DONE, PARK_REQ, PERF, newerAt } from "./shared.js";
import { startSidebar } from "./sidebar-start.js";

const NOT_READ = -1;

function sidebarFields(view) {
  view.config = null;
  view.store = null;
  view.loaded = false;
  view.pids = {};
  view.pidsTried = new Set();
  view.needPids = true;
  view.knownKeys = new Set();
  view.live = [];
  view.addressIds = null;
  view.logs = new Map();
  view.cleanSlates = new Map();
  view.firstState = new Map();
  view.statuses = new Map();
  view.due = new Map();
  view.last = new Map();
  view.reading = new Map();
  view.watching = new Set();
  view.perf = [];
  view.dirty = false;
  view.saving = false;
  view.epicSnap = null;
  view.epicsAt = NOT_READ;
}

function sidebarLook(view) {
  view.opened = { openedWorlds: [], openedProjects: [] };
  view.follow = null;
  view.width = 0;
  view.tab = "worlds";
  view.hovered = null;
  view.hoveredProject = null;
  view.over = null;
  view.openChildren = new Set();
  view.besideSeen = new Set();
  view.published = {};
}

function sidebarMarks(view) {
  view.cmdAt = shared(CMD)?.at ?? 0;
  view.menuAt = shared(MENU_ACT)?.at ?? 0;
  view.wtReqAt = shared(WT_REQ)?.at ?? 0;
  view.finishAt = shared(FINISH_DONE)?.at ?? 0;
  view.parkReqAt = shared(PARK_REQ)?.at ?? 0;
  view.viewAt = shared(VIEW_ACT)?.at ?? 0;
  view.configAt = configStart(shared(CONFIG_SIGNAL));
  view.editing = null;
  view.drag = null;
  view.pidsOk = false;
  view.prunedAt = 0;
  view.boot = Date.now();
  view.counts = { ticks: 0, statusChanges: 0, watchBatches: 0, watchHits: 0, requests: 0, refreshes: 0, failures: 0 };
}

async function watchLog(view, dir, cx) {
  for (;;) {
    const paths = await watchFolder(dir);
    await cx.sleep(0);
    cx.spawn(async () => view.changed(dir, watchBatch(dir, paths)));
  }
}

function watchLogs(view, cx) {
  for (const dir of [claudeDir(), codexDir()]) {
    if (view.watching.has(dir)) continue;
    cx.spawn(async (cx) => {
      view.watching.add(dir);
      try { await watchLog(view, dir, cx); } catch {} finally { view.watching.delete(dir); }
    });
  }
}

function takeCommand(view, cx) {
  const c = shared(CMD);
  if (!c?.at || c.at <= view.cmdAt) return;
  if (!view.loaded) { if (Date.now() - c.at > LATE) view.cmdAt = c.at; return; }
  view.cmdAt = c.at;
  if (c.name === "next") view.next(cx);
}

function takeMenuAct(view, cx) {
  const a = shared(MENU_ACT);
  if (!a?.at || a.at <= view.menuAt) return;
  if (!view.loaded) { if (Date.now() - a.at > LATE) view.menuAt = a.at; return; }
  view.menuAt = a.at;
  view.menuAct(a, cx);
}

function takeWorktreeAsk(view, cx) {
  const req = freshRequest(shared(WT_REQ), view.wtReqAt);
  if (req) {
    view.wtReqAt = req.at;
    if (view.loaded && Date.now() - req.at <= LATE) view.openWorktrees(req.projectId);
  }
  const done = freshRequest(shared(FINISH_DONE), view.finishAt);
  if (done && view.loaded) { view.finishAt = done.at; for (const id of done.ids ?? [done.id]) view.finished(id, cx); }
  else if (done && Date.now() - done.at > LATE) view.finishAt = done.at;
}

function takeParkRequest(view, cx) {
  const req = shared(PARK_REQ);
  if (!newerAt(req, view.parkReqAt)) return;
  if (view.loaded) view.parkRequest(req, cx);
  else if (Date.now() - req.at > LATE) view.parkReqAt = req.at;
}

function takeViewChoice(view, cx) {
  const { take, at } = takeAct(shared(VIEW_ACT), view.viewAt, { now: Date.now(), ready: view.loaded, late: LATE });
  view.viewAt = at;
  if (take) view.viewAct(take, cx);
}

function takeConfigSignal(view, cx) {
  const due = configDue(shared(CONFIG_SIGNAL), view.configAt);
  if (!due.reload || !view.loaded) return;
  view.configAt = due.at;
  askProgramsAgain();
  cx.spawn(async (cx) => { await view.loadKnown(); await view.reloadConfig(cx); });
}

function safetyPass(view) {
  return async (cx) => {
    view.needPids = true;
    view.pidsTried.clear();
    await view.reloadConfig(cx);
    view.updateTick(cx);
  };
}

function sessionsOf(item) {
  return item.kind === "session" ? [item.session] : item.sessions ?? [];
}

function projectLines(world, project) {
  return project.items.flatMap(sessionsOf).map((x) => `${world.id ?? "other"}/${project.id ?? "-"}: ${x.state} ${x.name}`);
}

function perfDump(view) {
  const sidebar = view.loaded
    ? view.model().sidebar.flatMap((w) => w.projects.flatMap((p) => projectLines(w, p)))
    : null;
  return JSON.stringify({ at: Date.now(), counts: view.counts, refreshes: view.perf, sidebar }, null, 1);
}

const sidebarPulse = pulse("sidebar", [
  { name: "command", step: takeCommand },
  { name: "menu act", step: takeMenuAct },
  { name: "worktree ask", step: takeWorktreeAsk },
  { name: "park request", step: takeParkRequest },
  { name: "view choice", step: takeViewChoice },
  { name: "config signal", step: takeConfigSignal },
  { name: "epics", step: (view, cx) => view.followEpics(cx) },
  { name: "launch", step: (view, cx) => view.launchTick(cx) },
]);

export const sidebarInitMethods = {
  initSidebar(cx) {
    sidebarFields(this);
    sidebarLook(this);
    sidebarMarks(this);
    startSidebar(this, cx);
    watchLogs(this, cx);
    if (this.role === "sidebar") {
      lookOnRedraw(this, cx, sidebarPulse);
      cx.timer.every(SLEEP_PASS_MS, (cx) => {
        cx.spawn((cx) => this.sleepPass(cx));
        cx.spawn((cx) => this.cleanSlatePass(cx));
        cx.spawn((cx) => this.updatePass(cx));
      });
    }
    this.readCx = cx;
    cx.timer.every(STATUS_TICK, (cx) => { inOneTick(() => this.tick(cx)); this.readDue(cx); if (this.saving) this.flush(); });
    this.launchDone = false;
    this.appAgeAtBoot = undefined;
    this.shownId = null;
    this.hold = null;
    cx.timer.every(SAFETY, (cx) => cx.spawn(safetyPass(this)));
    cx.timer.every(SAFETY, (cx) => watchLogs(this, cx));
    if (PERF) cx.timer.every(10000, (cx) => cx.spawn(async () => writePerf(perfDump(this))));
  },

  async reloadConfig(cx) {
    const gen = this.configGen = (this.configGen ?? 0) + 1;
    let config;
    try { config = await loadConfig(); } catch { return; }
    if (gen !== this.configGen) return;
    this.config = config;
    this.publish();
    cx.notify();
  },
};
