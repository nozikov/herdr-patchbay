import { hold, isHeld } from "../lib/hold.js";
import { folderTaskOf } from "../lib/task.js";
import { shared } from "herdr";
import { repoIndex, buildBoard, markSeen as markTasksSeen } from "../lib/tasks.js";
import {
  SOURCES, emptySnapshot, refreshDue, mergeFetch, remoteFolders, remotesDue, stateOf, dropSource, failSources,
} from "../lib/tasks-store.js";
import { fetchTrackers, repoRemotes, readToken, readTasks, writeTasks } from "../io.js";
import { TASKS_STATE, TASKS_REFRESH, TASKS_SEEN, TASKS_HELLO, newerAt, windowShown } from "./shared.js";
import { since } from "./keys.js";
import { readEpics, epicsAfter } from "./epics-refresh.js";

const FETCH = "fetch tasks", CHECK = "check tasks";
const FETCH_HELD_MS = 180000;
const CHECK_HELD_MS = 60000;
const READ_HELD_MS = 10000;
const WRITE_STUCK_MS = 15000;

function takeSeen(view, cx) {
  const seen = shared(TASKS_SEEN);
  if (!newerAt(seen, view.tasksSeenAt)) return;
  view.tasksSeenAt = seen.at;
  view.tasks = { ...view.tasks, seen: markTasksSeen(view.tasks, seen.at) };
  cx.spawn(() => view.saveTasks());
  view.publishTasks();
}

function takeRefresh(view, cx) {
  const shown = shared(TASKS_REFRESH);
  const req = newerAt(shown, view.tasksReqStart) ? shown : null;
  if (req && req.at > view.tasksReqAt) {
    view.tasksReqAt = req.at;
    if (req.at > view.tasks.at) { view.checkTasks(cx, { github: true }); return { req, checkStarted: true }; }
  }
  return { req, checkStarted: false };
}

async function askRemotes(view, now, folders) {
  try {
    return { at: now, map: await (view.tasksRemotesFn ?? repoRemotes)(folders), key: folders.join("\n") };
  } catch {
    return view.tasks.remotes;
  }
}

async function fetchOnce(view, cx) {
  const now = Date.now(), busy = hold(view, FETCH, FETCH_HELD_MS);
  if (!busy) return;
  try {
    const folders = remoteFolders(view.config);
    const remotes = remotesDue(view.tasks.remotes, folders, now) ? await askRemotes(view, now, folders) : view.tasks.remotes;
    const sleep = (ms) => cx.sleep(ms);
    const [result, epics] = await Promise.all([fetchTrackers(view.config, { now, sleep }), readEpics(view, now, sleep)]);
    if (!busy.held()) return;
    for (const k of SOURCES) if (result.sources[k]) view.tasksConn[k] = result.sources[k].connected === true;
    view.tasks = { ...view.tasks, at: now, ...mergeFetch(view.tasks, result), remotes, epics: epicsAfter(view, epics) };
    const answered = SOURCES.some((k) => result.sources[k]?.connected === true && result.sources[k].error == null);
    const firstAnswer = view.tasks.seen?.at == null && answered;
    if (firstAnswer) view.tasks = { ...view.tasks, seen: markTasksSeen(view.tasks, now) };
    await view.saveTasks();
  } catch {
    if (!busy.held()) return;
    view.tasks = failSources(view.tasks, SOURCES.filter((k) => view.tasksConn[k]), now);
  }
  if (!busy.held()) return;
  busy.free();
  view.tasksBusy = false;
  view.publishTasks();
}

function giveUpLost(view, cx) {
  if (view.tasksChecking && !isHeld(view, CHECK)) view.checkTasks(cx);
  if (!view.tasksBusy || isHeld(view, FETCH)) return;
  view.tasksBusy = false;
  view.tasksAgain = true;
}

function boardBadge(view) {
  try {
    const rows = view.keysRows().rows;
    const sessions = rows.map((r, i) => ({ id: r.id, tab: r.tab, task: r.task, folderTask: folderTaskOf(r), review: r.review, state: r.state,
      ...(r.program ? { program: r.program } : {}), projectId: r.projectId ?? null, lastAt: rows.length - i }));
    return buildBoard(view.tasks, { config: view.config, index: repoIndex(view.config, view.tasks.remotes.map), sessions, now: Date.now() }).badge;
  } catch { return 0; }
}

function startingTasksState() {
  const requestsSince = since(TASKS_REFRESH);
  return {
    tasks: emptySnapshot(),
    tasksHelloAt: 0,
    tasksPub: null,
    tasksLoaded: false,
    tasksInit: false,
    tasksChecked: false,
    tasksChecking: false,
    tasksDirty: false,
    tasksBusy: false,
    tasksAgain: false,
    tasksConn: { jira: false, gitlab: false, github: true },
    tasksCfgKey: null,
    tasksReqStart: requestsSince,
    tasksReqAt: requestsSince,
    tasksWrite: Promise.resolve(),
    tasksSeenAt: since(TASKS_SEEN),
  };
}

export const tasksRefreshMethods = {
  initTasks(cx) {
    Object.assign(this, startingTasksState());
    this.loadTasks(cx);
  },

  loadTasks(cx) {
    if (!hold(this, "read tasks", READ_HELD_MS)) return;
    cx.spawn(async () => {
      let read = this.tasks;
      try { read = await readTasks(); } catch {}
      if (this.tasksLoaded) return;
      this.tasks = read;
      this.tasksConn.github = read.sources.github?.connected !== false;
      this.tasksLoaded = true;
    });
  },

  tasksAny() { return SOURCES.some((k) => this.tasksConn[k]); },

  checkTasks(cx, { github: forgetGhRefusal = false } = {}) {
    this.tasksChecking = true;
    this.tasksChecked = false;
    this.holds?.delete(CHECK);
    const checking = hold(this, CHECK, CHECK_HELD_MS);
    cx.spawn(async () => {
      try {
        const tr = this.config?.trackers ?? {};
        this.tasksCfgKey = JSON.stringify(tr);
        for (const k of ["jira", "gitlab"]) {
          const connected = Boolean(tr[k]?.url) && (await readToken(k)) != null;
          if (!checking.held()) return;
          this.tasksConn[k] = connected;
          if (!this.tasksConn[k] && this.tasks.sources[k]?.connected !== false) {
            this.tasks = dropSource(this.tasks, k, Date.now());
            this.tasksDirty = true;
          }
        }
        if (forgetGhRefusal) this.tasksConn.github = true;
        if (this.tasksDirty) { this.tasksDirty = false; await this.saveTasks(); }
      } catch {}
      if (!checking.held()) return;
      checking.free();
      this.tasksChecking = false;
      this.tasksChecked = true;
      this.publishTasks();
    });
  },

  tasksConfigRead(cx) {
    if (!this.tasksChecked || this.tasksChecking || this.tasksBusy || !this.config) return false;
    if (JSON.stringify(this.config.trackers ?? {}) === this.tasksCfgKey) return false;
    this.tasksAgain = true;
    this.checkTasks(cx, { github: true });
    return true;
  },

  tasksTick(cx) {
    if (!this.tasksLoaded) this.loadTasks(cx);
    if (!this.keysReady || !this.tasksLoaded || !this.config) return;
    giveUpLost(this, cx);
    this.tasksHelloTick();
    if (!this.tasksInit) { this.tasksInit = true; this.checkTasks(cx); return; }
    if (!this.tasksChecked) return;
    takeSeen(this, cx);
    if (this.tasksBusy) return;
    if (this.tasksConfigRead(cx)) return;
    const { req, checkStarted } = takeRefresh(this, cx);
    if (checkStarted) return;
    if (!this.tasksAny()) return;
    const again = this.tasksAgain;
    this.tasksAgain = false;
    if (again || refreshDue(this.tasks, this.config, Date.now(), req, windowShown())) this.refreshTasks(cx);
  },

  refreshTasks(cx) {
    this.tasksBusy = true;
    this.publishTasks();
    cx.spawn((cx) => fetchOnce(this, cx));
  },

  saveTasks() {
    const stuck = this.tasksWriting && Date.now() - this.tasksWriting.at >= WRITE_STUCK_MS;
    this.tasksWrite = (stuck ? Promise.resolve() : this.tasksWrite).then(async () => {
      const mine = this.tasksWriting = { at: Date.now() };
      try { await writeTasks(this.tasks); } catch {}
      if (this.tasksWriting === mine) this.tasksWriting = null;
    });
    return this.tasksWrite;
  },

  tasksHelloTick() {
    const hello = shared(TASKS_HELLO);
    if (!newerAt(hello, this.tasksHelloAt) || !this.config) return;
    this.tasksHelloAt = hello.at;
    this.tasksPub = Date.now();
    this.publishTasks();
  },

  publishTasks() {
    if (!this.config) return;
    const badge = boardBadge(this);
    const st = stateOf(this.tasks, { boot: this.keysStart, busy: this.tasksBusy, connected: this.tasksConn, badge });
    this.share(TASKS_STATE, this.tasksPub == null ? st : { ...st, pub: this.tasksPub });
  },
};
