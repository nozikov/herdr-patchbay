import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 16, 12);
const LATE = 2000, MAIL_LOOK_MS = 900, SAFETY = 30000;
const CMD = "patchbay.cmd", MENU_ACT = "patchbay.menu.act", WT_REQ = "patchbay.worktrees.request";
const FINISH_DONE = "patchbay.finish.done", VIEW_ACT = "patchbay.view.act", CONFIG_SIGNAL = "patchbay.config";
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
beforeEach(() => resetHost());

function sidebarCopy() {
  const v = Object.create(Patchbay.prototype);
  v.role = "sidebar";
  const timers = [], spawned = [], calls = [];
  const cx = { spawn: (f) => { spawned.push(f); }, notify() {}, timer: { every: (ms, f) => timers.push([ms, f]), after() {} } };
  v.initSidebar(cx);
  for (const name of ["next", "menuAct", "openWorktrees", "finished", "viewAct", "launchTick", "followEpics", "loadKnown", "reloadConfig", "request"]) {
    v[name] = (...a) => { calls.push([name, ...a.filter((x) => x !== cx)]); };
  }
  spawned.length = 0;
  const handovers = () => { for (const [ms, f] of timers) if (ms === MAIL_LOOK_MS) f(cx); };
  const safety = () => { for (const [ms, f] of timers) if (ms === SAFETY) f(cx); };
  return { v, cx, calls, spawned, handovers, safety };
}

const named = (calls, ...names) => calls.filter(([n]) => names.includes(n));

test("what was handed over before the sidebar started is old news: a command, a menu choice, a worktree ask, a finished session, a view", () => {
  H.shared[CMD] = { name: "next", at: NOW - 10 };
  H.shared[MENU_ACT] = { name: "pin", id: "s1", at: NOW - 10 };
  H.shared[WT_REQ] = { projectId: "p", at: NOW - 10 };
  H.shared[FINISH_DONE] = { id: "s1", at: NOW - 10 };
  H.shared[VIEW_ACT] = { id: "s1", addr: "a1", view: "chat", at: NOW - 10 };
  const { v, calls, handovers } = sidebarCopy();
  v.loaded = true;
  handovers();
  assert.deepEqual(named(calls, "next", "menuAct", "openWorktrees", "finished", "viewAct"), []);
});

test("a command or a menu choice handed over while the sidebar loads waits for it, unless it is older than LATE, then it is dropped", () => {
  const { v, calls, handovers } = sidebarCopy();
  H.shared[CMD] = { name: "next", at: NOW };
  H.shared[MENU_ACT] = { name: "pin", id: "s1", at: NOW };
  handovers();
  assert.deepEqual(named(calls, "next", "menuAct"), [], "still loading");
  v.loaded = true;
  handovers();
  assert.deepEqual(named(calls, "next", "menuAct").map(([n]) => n), ["next", "menuAct"], "taken once loaded");
  handovers();
  assert.equal(named(calls, "next", "menuAct").length, 2, "taken once");
  const late = sidebarCopy();
  H.shared[CMD] = { name: "next", at: NOW + 1 };
  H.shared[MENU_ACT] = { name: "pin", id: "s1", at: NOW + 1 };
  mock.timers.setTime(NOW + 1 + LATE + 1);
  late.handovers();
  late.v.loaded = true;
  late.handovers();
  mock.timers.setTime(NOW);
  assert.deepEqual(named(late.calls, "next", "menuAct"), [], "too late to act on");
});

test("next is the one command handed over to the sidebar; another name is only marked as taken", () => {
  const { v, calls, handovers } = sidebarCopy();
  v.loaded = true;
  H.shared[CMD] = { name: "jump", at: NOW + 1 };
  handovers();
  assert.deepEqual(named(calls, "next"), []);
  assert.equal(v.cmdAt, NOW + 1);
  H.shared[CMD] = { name: "next", at: NOW + 2 };
  handovers();
  assert.equal(named(calls, "next").length, 1);
});

test("a worktree list asked for while loading or after LATE is never opened, nor later; a fresh ask once loaded opens the project's", () => {
  const { v, calls, handovers } = sidebarCopy();
  H.shared[WT_REQ] = { projectId: "p", at: NOW + 1 };
  handovers();
  v.loaded = true;
  handovers();
  assert.deepEqual(named(calls, "openWorktrees"), [], "asked while loading: marked, not opened");
  H.shared[WT_REQ] = { projectId: "p", at: NOW + 2 };
  mock.timers.setTime(NOW + 2 + LATE + 1);
  handovers();
  mock.timers.setTime(NOW);
  assert.deepEqual(named(calls, "openWorktrees"), [], "too late");
  H.shared[WT_REQ] = { projectId: "q", at: NOW + 3 };
  mock.timers.setTime(NOW + 3);
  handovers();
  mock.timers.setTime(NOW);
  assert.deepEqual(named(calls, "openWorktrees"), [["openWorktrees", "q"]]);
});

test("a session the Finish window closed is archived once the sidebar is loaded; while loading it waits, until LATE, then it is dropped", () => {
  const { v, calls, handovers } = sidebarCopy();
  H.shared[FINISH_DONE] = { id: "s1", at: NOW + 1 };
  handovers();
  assert.deepEqual(named(calls, "finished"), []);
  v.loaded = true;
  handovers();
  handovers();
  assert.deepEqual(named(calls, "finished"), [["finished", "s1"]]);
  const late = sidebarCopy();
  H.shared[FINISH_DONE] = { id: "s2", at: NOW + 5 };
  mock.timers.setTime(NOW + 5 + LATE + 1);
  late.handovers();
  late.v.loaded = true;
  late.handovers();
  mock.timers.setTime(NOW);
  assert.deepEqual(named(late.calls, "finished"), []);
});

test("config.json written: read again at once, not at the next safety pass; a signal posted while loading waits and is taken once the first read is done; marked before the read, so one signal is read once", async () => {
  const { v, calls, spawned, handovers } = sidebarCopy();
  H.shared[CONFIG_SIGNAL] = { at: NOW + 1 };
  handovers();
  assert.equal(spawned.length, 0, "while loading");
  v.loaded = true;
  handovers();
  handovers();
  assert.equal(spawned.length, 1, "one read for one signal, though the read is still to run");
  assert.equal(v.configAt, NOW + 1);
  await spawned[0]({});
  assert.deepEqual(named(calls, "loadKnown", "reloadConfig").map(([n]) => n), ["loadKnown", "reloadConfig"]);
});

test("every SAFETY: the pids are asked again and config.json is read again; the logs are not all looked at, each has its own time (rereadEvery)", async () => {
  const { v, calls, spawned, safety } = sidebarCopy();
  v.needPids = false;
  v.pidsTried.add(42);
  v.live = [{ id: "s1" }, { id: "s2" }];
  safety();
  await spawned[0]({});
  assert.equal(v.needPids, true);
  assert.equal(v.pidsTried.size, 0);
  assert.deepEqual(named(calls, "reloadConfig", "request").map(([n, ...a]) => [n, ...a.filter((x) => typeof x === "string")]),
    [["reloadConfig"]]);
});

test("reloadConfig: reads can overlap (the signal and the safety pass), so a read overtaken by a later one is dropped", async () => {
  const v = Object.create(Patchbay.prototype);
  let published = 0;
  v.publish = () => { published++; };
  v.config = "kept";
  const reading = v.reloadConfig({ notify() {} });
  v.configGen++;
  await reading;
  assert.equal(v.config, "kept");
  assert.equal(published, 0);
  await v.reloadConfig({ notify() {} });
  assert.notEqual(v.config, "kept");
  assert.equal(published, 1);
});
