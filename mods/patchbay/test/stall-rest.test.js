import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { emptySnapshot } from "../lib/tasks-store.js";
import { fallAsleep, isAsleepRecord } from "../lib/asleep-store.js";

const { default: Patchbay } = await import("../main.js");
const { SLEEP_PASS_MS } = await import("../roles/sleep.js");

const NOW = Date.UTC(2026, 11, 25, 9), MINUTE = 60000;
mock.timers.enable({ apis: ["Date"], now: NOW });
const app = mkdtempSync(join(tmpdir(), "pb-rest-"));
after(() => { mock.timers.reset(); rmSync(app, { recursive: true, force: true }); });
beforeEach(() => { mock.timers.setTime(NOW); resetHost({ appHome: app, home: "/h" }); });

const never = () => new Promise(() => {});
const cx = { sleep: async () => {}, notify() {}, timer: { every() {}, after() {} }, spawn(f) { Promise.resolve().then(() => f(cx)).catch(() => {}); } };
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };
const later = (ms) => mock.timers.setTime(Date.now() + ms);
const role = (fields) => Object.assign(Object.create(Patchbay.prototype), fields);

function tasksView() {
  const k = role({ config: { worlds: [], trackers: { refresh: 15 } }, keysReady: true, keysStart: NOW, published: {}, share() {}, publishTasks() {} });
  k.initTasks(cx);
  Object.assign(k, { tasksLoaded: true, tasksInit: true, tasksChecked: true, tasksCfgKey: JSON.stringify(k.config.trackers), tasks: { ...emptySnapshot(), at: NOW } });
  return k;
}

test("tasks: a refresh Herdr stopped halfway is given up by the clock and made again, or the board would say «refreshing» until a reload", async () => {
  const k = tasksView();
  await settle();
  let asked = 0;
  k.refreshTasks = (cx) => { asked++; Patchbay.prototype.refreshTasks.call(k, cx); };
  k.tasksRemotesFn = never;
  k.config.worlds = [{ id: "w", projects: [{ id: "p", folder: "/r" }] }];
  k.tasks.remotes = { at: 0, map: {}, key: "" };
  k.refreshTasks(cx);
  await settle();
  k.tasksTick(cx);
  assert.equal(asked, 1);
  assert.equal(k.tasksBusy, true);
  later(3 * MINUTE);
  k.tasksTick(cx);
  assert.equal(asked, 2);
});

test("tasks: a check of the trackers that was stopped is made again", async () => {
  const k = tasksView();
  await settle();
  k.config.trackers = { jira: { url: "https://j" } };
  let checks = 0;
  H.exec = () => { checks++; return never(); };
  k.checkTasks(cx);
  await settle();
  k.tasksTick(cx);
  assert.equal(checks, 1);
  later(MINUTE);
  k.tasksTick(cx);
  await settle();
  assert.equal(checks, 2);
});

test("tasks: a first read of the file that never comes back is made again", async () => {
  const k = role({ config: null, keysReady: true, published: {} });
  let reads = 0;
  const waiting = { spawn() { reads++; } };
  k.initTasks(waiting);
  k.tasksTick(waiting);
  assert.equal(reads, 1);
  later(10000);
  k.tasksTick(waiting);
  assert.equal(reads, 2);
});

test("sleep: a pass Herdr stopped halfway does not end sleeping for good, and does not let two passes run at once", async () => {
  const v = role({ loaded: true, config: {}, pidsOk: true, store: { records: {} }, logs: new Map() });
  let looked = 0;
  v.sessions = () => { looked++; return []; };
  v.holds = new Map([["sleep pass", { until: NOW + SLEEP_PASS_MS - 1000 }]]);
  await v.sleepPass(cx);
  assert.equal(looked, 0);
  later(SLEEP_PASS_MS);
  await v.sleepPass(cx);
  assert.equal(looked, 1);
});

test("sleep: a session whose closing was stopped halfway and that still lives is shown awake again", async () => {
  const { HeldSet } = await import("../lib/hold.js");
  const { wakeLive } = await import("../lib/asleep-store.js");
  const closing = new HeldSet(3 * MINUTE).add("s1");
  const store = fallAsleep({ version: 1, records: { s1: {} } }, { id: "s1", agent: "claude" }, { cwd: "/h", flags: [] }, NOW);
  assert.equal(isAsleepRecord(wakeLive(store, [{ id: "s1" }], closing, NOW).records.s1), true);
  later(3 * MINUTE);
  assert.equal(isAsleepRecord(wakeLive(store, [{ id: "s1" }], closing, Date.now()).records.s1), false);
});

test("keys: a command whose work never ends or throws leaves the keys working", async () => {
  const k = role({});
  const seen = [];
  Object.assign(k, { initTasks() {}, initIdeas() {}, initAgentAsks() {}, initSecretAsks() {}, followConfig: () => async () => {} });
  k.keysNext = () => { seen.push("next"); throw new Error("broke"); };
  k.openIdeas = () => { seen.push("ideas"); };
  H.commands = ["next", "ideas"];
  const spawned = [];
  k.initKeys({ ...cx, spawn: (f) => { spawned.push(f); } });
  spawned.at(-1)(cx);
  await settle();
  assert.deepEqual(seen, ["next", "ideas"]);
});

test("the watch of the logs' folder goes on after a batch whose handling was stopped", async () => {
  const batches = [["/a.jsonl"], ["/b.jsonl"]];
  H.watchFolder = (dir) => (dir.includes(".claude") && batches.length ? Promise.resolve(batches.shift()) : never());
  const v = role({ role: "other" });
  const seen = [];
  v.changed = (_dir, paths) => { seen.push(paths); throw new Error("stopped"); };
  v.initSidebar(cx);
  await settle();
  assert.equal(seen.length, 2);
});
