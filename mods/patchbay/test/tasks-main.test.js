import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { parseTasks, failSources } from "../lib/tasks-store.js";
import { until } from "./until.mjs";

const { default: Patchbay } = await import("../main.js");

const dir = mkdtempSync(join(tmpdir(), "pb-tasks-"));
const file = join(dir, "data", "patchbay", "tasks.json");
after(() => rmSync(dir, { recursive: true }));

let spawned = [];
const never = () => new Promise(() => {});
const cx = { spawn: (f) => { const p = f(cx); spawned.push(p); return p; }, timer: { every() {}, after() {} }, notify() {}, sleep: never };
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }

const CONFIG = parseConfig(JSON.stringify({ worlds: [], trackers: { jira: { url: "https://jira.x.com" } } }), "/h");
const issue = (key, status = "In Progress") => ({ key, fields: { summary: `s ${key}`, status: { name: status }, issuetype: { name: "Task" },
  updated: new Date().toISOString(), created: new Date().toISOString() } });
const reply = (status, body) => ({ status, ok: status < 300, text: async () => JSON.stringify(body), json: async () => body });

let jiraAnswer, token, fetched, CONFIG_NOW = CONFIG;
const KEYCHAIN_ITEM_NOT_FOUND = 44;
const keychainAnswerForTheStoredToken = () => (token ? { code: 0, stdout: `${token}\n`, stderr: "" } : { code: KEYCHAIN_ITEM_NOT_FOUND, stdout: "", stderr: "" });
beforeEach(() => {
  CONFIG_NOW = CONFIG;
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  token = "tok-jira-secret";
  fetched = [];
  jiraAnswer = () => reply(200, { issues: [issue("AB-1")] });
  globalThis.fetch = async (url, init) => { fetched.push([url, init]); return jiraAnswer(); };
  resetHost({ appHome: dir, home: "/Users/me", shared: { "patchbay.sessions": { boot: Date.now(), rows: [] } },
    exec: (cmd) => (cmd === "security" ? keychainAnswerForTheStoredToken() : { code: 127, stdout: "", stderr: "not found" }) });
});

async function readyKeysCopy(snapshot) {
  if (snapshot) writeFileSync(file, JSON.stringify(snapshot));
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: CONFIG_NOW, keysReady: true, keysStart: Date.now(), pids: {}, store: null, published: {} });
  k.initTasks(cx);
  await settle();
  k.tick = async () => { k.tasksTick(cx); await settle(); };
  await k.tick();
  return k;
}
const state = () => H.shared["patchbay.tasks.state"];
const saved = () => parseTasks(readFileSync(file, "utf8"));
const recent = (o = {}) => ({ version: 1, at: Date.now() - 5000, sources: {}, issues: [], mrs: [], remotes: { at: Date.now(), map: {}, key: "" },
  seen: { at: 1000, mrs: {}, issues: [] }, ...o });
const askAfterTheLastRefreshBegan = async (k) => {
  await new Promise((r) => setTimeout(r, 3));
  H.shared["patchbay.tasks.refresh"] = { at: Date.now() };
  return k.tick();
};

test("the keys copy refreshes on a request, writes tasks.json and publishes the badge", async () => {
  const k = await readyKeysCopy(recent());
  assert.equal(fetched.length, 0, "no refresh before it is due or asked");
  assert.deepEqual(state().sources, { jira: { connected: true, error: null }, gitlab: { connected: false, error: null }, github: { connected: true, error: null } });
  assert.equal(state().badge, 0);
  await askAfterTheLastRefreshBegan(k);
  await k.tick();
  assert.equal(fetched.length, 1, "a request makes one refresh");
  assert.equal(fetched[0][1].headers.Authorization, "Bearer tok-jira-secret");
  const snap = saved();
  assert.deepEqual(snap.issues.map((i) => i.key), ["AB-1"]);
  assert.equal(snap.sources.jira.connected, true); assert.equal(snap.sources.github.connected, false);
  assert.equal(snap.seen.at, 1000);
  assert.equal(state().badge, 1, "a new task since the last close");
  assert.equal(state().busy, false); assert.equal(typeof state().boot, "number"); assert.equal(state().at, snap.at);
  assert.ok(!JSON.stringify(H.shared).includes("secret"), "no token in a shared value");
  assert.ok(!readFileSync(file, "utf8").includes("secret"), "nor in the file");
  assert.equal(state().sources.github.connected, false, "gh said it is not there");
  await k.tick(); await k.tick();
  assert.equal(fetched.length, 1, "one request answered once");
});

test("the keys copy's tick answers a footer's hello by publishing the state again, stamped", async () => {
  const k = await readyKeysCopy(recent());
  assert.equal(state().pub, undefined, "no footer asked yet");
  H.shared["patchbay.tasks.hello"] = { at: Date.now() };
  await k.tick();
  assert.ok(state().pub >= H.shared["patchbay.tasks.hello"].at);
});

test("a failed source keeps the previous items of that source", async () => {
  const k = await readyKeysCopy(recent());
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(saved().issues.length, 1);
  jiraAnswer = () => reply(503, { message: "down" });
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 2);
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-1"]);
  assert.match(state().sources.jira.error, /503|down|unavail/i);
  assert.equal(state().badge, 1);
  assert.equal(typeof saved().sources.jira.okAt, "number", "when it last answered");
  jiraAnswer = () => reply(200, { issues: [issue("AB-2")] });
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-2"], "an answering source replaces its items");
  assert.equal(state().sources.jira.error, null);
});

test("a failed source is not asked again before the next interval, then the timer asks it", async () => {
  const k = await readyKeysCopy(recent());
  jiraAnswer = () => reply(503, { message: "down" });
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 1);
  await k.tick(); await k.tick();
  assert.equal(fetched.length, 1);
  const realNow = Date.now;
  const later = realNow() + 15 * 60000 + 1000;
  Date.now = () => later;
  try { await k.tick(); } finally { Date.now = realNow; }
  assert.equal(fetched.length, 2);
});

test("closing the window marks everything seen and the badge drops to 0", async () => {
  const k = await readyKeysCopy(recent());
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(state().badge, 1);
  H.shared["patchbay.tasks.seen"] = { at: Date.now() + 10 };
  await k.tick();
  assert.equal(state().badge, 0);
  assert.deepEqual(saved().seen.issues, ["AB-1"]);
  assert.equal(saved().seen.at, H.shared["patchbay.tasks.seen"].at);
  assert.equal(saved().issues.length, 1, "the snapshot itself is kept");
});

test("no refresh while no source is connected; a token stored later is noticed on a request", async () => {
  token = null;
  const k = await readyKeysCopy({ ...recent({ at: 1 }), sources: { github: { at: 1, error: "gh not found", connected: false } } });
  await k.tick(); await k.tick();
  assert.equal(fetched.length, 0);
  assert.deepEqual(state().sources.jira, { connected: false, error: null });
  assert.equal(state().sources.github.connected, false);
  token = "tok-jira-secret";
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 1);
  assert.equal(state().sources.jira.connected, true);
});

test("a source that lost its address drops its items; a missing or broken file starts empty", async () => {
  const k = await readyKeysCopy(recent({ issues: [{ source: "jira", key: "AB-9", title: "t", status: "Backlog" }], sources: { jira: { at: 1, error: null, connected: true } } }));
  assert.equal(state().sources.jira.connected, true);
  k.config = parseConfig(JSON.stringify({ worlds: [], trackers: {} }), "/h");
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.deepEqual(saved().issues, [], "no address: no cards");
  assert.equal(state().sources.jira.connected, false);
  rmSync(file, { force: true });
  writeFileSync(file, "{ truncated");
  fetched.length = 0;
  const k2 = await readyKeysCopy();
  await k2.tick();
  assert.equal(fetched.length, 1, "a broken file: nothing known yet, so a refresh is due at once");
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-1"]);
  assert.equal(typeof state().boot, "number");
});

const GH_OFF = { github: { at: 1, error: "gh not found", connected: false } };

test("a footer's hello posted before the keys copy started is answered too", async () => {
  H.shared["patchbay.tasks.hello"] = { at: Date.now() - 10000 };
  await readyKeysCopy(recent());
  assert.ok(state().pub >= H.shared["patchbay.tasks.hello"].at);
});

test("a Tasks window closed before the keys copy started is old news: the seen mark stays", async () => {
  H.shared["patchbay.tasks.seen"] = { at: Date.now() - 10000 };
  const k = await readyKeysCopy(recent());
  await k.tick();
  assert.equal(k.tasks.seen.at, 1000);
});

test("a request asks gh again, forgetting an earlier \"gh is not there\"", async () => {
  const k = await readyKeysCopy(recent({ sources: GH_OFF }));
  assert.equal(state().sources.github.connected, false);
  await askAfterTheLastRefreshBegan(k);
  assert.equal(state().sources.github.connected, true);
});

test("a change of the trackers' part of the config asks gh again too, forgetting an earlier \"gh is not there\"", async () => {
  const k = await readyKeysCopy(recent({ sources: GH_OFF }));
  assert.equal(state().sources.github.connected, false);
  k.config = parseConfig(JSON.stringify({ worlds: [], trackers: { jira: { url: "https://other.x.com" } } }), "/h");
  k.tasksConfigRead(cx);
  await settle();
  assert.equal(state().sources.github.connected, true);
});

test("the footer's badge is 0 while the sidebar's rows cannot be made yet", async () => {
  const k = await readyKeysCopy(recent());
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(state().badge, 1);
  k.keysRows = () => { throw new Error("no rows yet"); };
  k.publishTasks();
  assert.equal(state().badge, 0);
});

test("two writes at once: the newest state lands last, the file is whole", async () => {
  const k = await readyKeysCopy(recent());
  k.tasks = { ...k.tasks, issues: [{ source: "jira", key: "AB-1" }] };
  const a = k.saveTasks();
  k.tasks = { ...k.tasks, issues: [{ source: "jira", key: "AB-2" }], seen: { at: 77, mrs: {}, issues: ["AB-2"] } };
  const b = k.saveTasks();
  await Promise.all([a, b]);
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-2"]);
  assert.equal(saved().seen.at, 77);
});

test("a failing git does not stop the fetch; the old remotes stay", async () => {
  const cfg = parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "W", projects: [{ id: "p", name: "p", folder: "/r/p" }] }],
    trackers: { jira: { url: "https://jira.x.com" } } }), "/h");
  const old = { at: Date.now() - 2 * 3600000, map: { "/r/p": "h/g/p" }, key: "/r/p" };
  writeFileSync(file, JSON.stringify(recent({ remotes: old, at: Date.now() - 5000 })));
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: cfg, keysReady: true, keysStart: Date.now(), pids: {}, store: null, published: {} });
  k.initTasks(cx); await settle();
  k.tasksRemotesFn = async () => { throw new Error("git exploded"); };
  k.tick = async () => { k.tasksTick(cx); await settle(); };
  await k.tick(); await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 1, "fetched anyway");
  assert.deepEqual(saved().remotes.map, { "/r/p": "h/g/p" });
});

test("idle: a URL without a token costs one keychain call, not one per safety read", async () => {
  token = null;
  const k = await readyKeysCopy(recent({ sources: GH_OFF }));
  const calls = () => H.execs.filter(([c]) => c === "security").length;
  assert.ok(calls() >= 1);
  H.execs.length = 0;
  for (let i = 0; i < 3; i++) { k.tasksConfigRead(cx); await settle(); await k.tick(); }
  assert.equal(H.execs.length, 0, "no exec at all");
  k.config = parseConfig(JSON.stringify({ worlds: [], trackers: { jira: { url: "https://other.x.com" } } }), "/h");
  k.tasksConfigRead(cx); await settle();
  assert.ok(calls() >= 1, "a change of the trackers looks again");
});

test("a request during a refresh neither pauses seen handling nor is lost", async () => {
  const k = await readyKeysCopy(recent());
  let release;
  jiraAnswer = () => new Promise((r) => { release = () => r(reply(200, { issues: [issue("AB-1")] })); });
  await askAfterTheLastRefreshBegan(k); k.tasksTick(cx);
  await until(() => release, "the connections checked and the fetch out, waiting for its answer");
  const refreshBeganBy = Date.now();
  await until(() => Date.now() > refreshBeganBy, "the clock past the refresh's start, so a request made now is newer");
  k.tasksTick(cx);
  assert.equal(state().busy, true);
  H.shared["patchbay.tasks.refresh"] = { at: Date.now() };
  H.shared["patchbay.tasks.seen"] = { at: Date.now() + 10 };
  k.tasksTick(cx);
  await until(() => k.tasksChecked && k.tasks.seen.at === H.shared["patchbay.tasks.seen"].at, "the seen mark handled while the refresh is out");
  assert.equal(k.tasksChecked, true);
  assert.equal(k.tasks.seen.at, H.shared["patchbay.tasks.seen"].at, "seen handled while busy");
  jiraAnswer = () => reply(200, { issues: [issue("AB-1")] });
  release(); await settle();
  assert.equal(saved().seen.at, H.shared["patchbay.tasks.seen"].at, "a refresh finishing after the seen write keeps the mark");
  assert.equal(state().badge, 1, "AB-1 came after the mark: new");
  await k.tick(); await k.tick();
  assert.equal(fetched.length, 2, "the request made meanwhile is honoured after");
});

test("a refresh that throws as a whole: a fixed error text for the sources asked (never the error, which could hold a token), their items stay", async () => {
  const k = await readyKeysCopy(recent({ issues: [{ source: "jira", key: "AB-9", title: "t", status: "Backlog" }], sources: { jira: { at: 1, error: null, connected: true, okAt: 1 } } }));
  k.config = { ...CONFIG, get worlds() { throw new Error("boom tok-jira-secret"); } };
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(state().sources.jira.error, "refresh failed");
  assert.ok(!JSON.stringify(H.shared).includes("secret"));
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-9"]);
  assert.equal(failSources({ sources: {}, at: 0 }, ["jira"], 5).sources.jira.connected, true);
});

test("the very first snapshot gives badge 0 and is the point of comparison at once, so what comes later is new before the window was ever opened", async () => {
  const k = await readyKeysCopy();
  await k.tick();
  assert.equal(fetched.length, 1);
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-1"]);
  assert.equal(state().badge, 0, "no file, nothing seen yet: the very first snapshot gives 0");
  assert.equal(typeof saved().seen.at, "number", "the first answer is the point of comparison at once, before the window was ever opened");
  assert.deepEqual(saved().seen.issues, ["AB-1"]);
  jiraAnswer = () => reply(200, { issues: [issue("AB-1"), issue("AB-2")] });
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 2);
  assert.equal(state().badge, 1, "one new task since the first refresh");
});

test("a first refresh that got no answer does not set the point of comparison", async () => {
  jiraAnswer = () => reply(500, {});
  const k = await readyKeysCopy();
  await k.tick();
  assert.equal(fetched.length, 1);
  assert.equal(saved().seen.at, null);
});

test("refresh 0: nothing without a request; 15 minutes: the timer runs it", async () => {
  const old = recent({ at: Date.now() - 3600000 });
  const manual = parseConfig(JSON.stringify({ worlds: [], trackers: { jira: { url: "https://jira.x.com" }, refresh: 0 } }), "/h");
  assert.equal(manual.trackers.refresh, 0);
  CONFIG_NOW = manual;
  const k = await readyKeysCopy(old);
  await k.tick(); await k.tick();
  assert.equal(fetched.length, 0, "manual: the timer does nothing");
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 1, "manual: a request does");
  CONFIG_NOW = CONFIG;
  const k2 = await readyKeysCopy(old);
  await k2.tick();
  assert.equal(fetched.length, 2, "15 min: due by the timer");
});

test("a window the owner cannot see does not poll the trackers; a pressed «Обновить» still does, and the timer catches up once it is seen", async () => {
  const old = recent({ at: Date.now() - 3600000 });
  H.window = { visible: false };
  const k = await readyKeysCopy(old);
  await k.tick(); await k.tick();
  assert.equal(fetched.length, 0, "hidden: the timer waits");
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(fetched.length, 1, "hidden: a request goes");
  H.window = { visible: true };
  const k2 = await readyKeysCopy(old);
  await k2.tick();
  assert.equal(fetched.length, 2, "seen again: due by the timer");
  H.window = null;
});

test("an unchanged state is not published again; a request from before the start is ignored", async () => {
  H.shared["patchbay.tasks.refresh"] = { at: Date.now() - 10000 };
  const manual = parseConfig(JSON.stringify({ worlds: [], trackers: { jira: { url: "https://jira.x.com" }, refresh: 0 } }), "/h");
  CONFIG_NOW = manual;
  const k = await readyKeysCopy(recent({ at: 1 }));
  for (let i = 0; i < 3; i++) await k.tick();
  assert.equal(fetched.length, 0, "an old request does not refresh");
  const first = state();
  assert.ok(first);
  for (let i = 0; i < 3; i++) { k.publishTasks(); await k.tick(); }
  assert.equal(state(), first, "the same object: setShared was not called again");
  CONFIG_NOW = CONFIG;
});

test("an address saved in settings: the request arrives before the new config is read, so the check and the refresh start on the old config and the new one is read while that refresh runs; the source still connects", async () => {
  CONFIG_NOW = parseConfig(JSON.stringify({ worlds: [] }), "/h");
  const k = await readyKeysCopy(recent());
  assert.equal(state().sources.jira.connected, false, "no address yet");
  await new Promise((r) => setTimeout(r, 3));
  H.shared["patchbay.tasks.refresh"] = { at: Date.now() };
  k.tasksTick(cx);
  await settle();
  k.tasksTick(cx);
  k.config = CONFIG;
  k.tasksConfigRead(cx);
  await settle();
  await k.tick();
  await k.tick();
  assert.equal(state().sources.jira.connected, true, "the config read during a refresh is not lost");
  assert.equal(fetched.length, 1, "and Jira is asked");
});

const EPICS_CONFIG = (epics) => parseConfig(JSON.stringify({ worlds: [], trackers: { jira: { url: "https://jira.x.com" }, epics } }), "/h");
const cachedEpic = (ref, title = "old") => ({ ref, source: "jira", key: ref.slice(5), title, url: "", at: 1, error: null, items: [{ key: "AB-50" }] });

test("the refresh reads the pinned epics beside the board and writes them to tasks.json, dropping an epic no longer pinned", async () => {
  CONFIG_NOW = EPICS_CONFIG(["jira:AB-7"]);
  const k = await readyKeysCopy(recent({ epics: { "jira:AB-7": cachedEpic("jira:AB-7"), "jira:AB-8": cachedEpic("jira:AB-8") } }));
  const asked = [];
  k.tasksEpicsFn = async (config, o) => { asked.push([config.trackers.epics, o.prev, typeof o.sleep, o.now]); return { "jira:AB-7": cachedEpic("jira:AB-7", "new") }; };
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0][0], ["jira:AB-7"]);
  assert.deepEqual(Object.keys(asked[0][1]).sort(), ["jira:AB-7", "jira:AB-8"], "the previous epics go in, so a failure keeps them");
  assert.equal(asked[0][2], "function");
  assert.equal(asked[0][3], saved().at);
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-1"]);
  assert.deepEqual(Object.keys(saved().epics), ["jira:AB-7"]);
  assert.equal(saved().epics["jira:AB-7"].title, "new");
  CONFIG_NOW = CONFIG;
});

test("when reading the epics throws, the board is still saved and the previous epics are kept", async () => {
  CONFIG_NOW = EPICS_CONFIG(["jira:AB-7"]);
  const k = await readyKeysCopy(recent({ epics: { "jira:AB-7": cachedEpic("jira:AB-7") } }));
  k.tasksEpicsFn = async () => { throw new Error("epics exploded"); };
  await askAfterTheLastRefreshBegan(k); await k.tick();
  assert.deepEqual(saved().issues.map((i) => i.key), ["AB-1"]);
  assert.equal(saved().sources.jira.error, null);
  assert.deepEqual(saved().epics, { "jira:AB-7": cachedEpic("jira:AB-7") });
  CONFIG_NOW = CONFIG;
});

test("a change of the pinned epics refreshes again", async () => {
  CONFIG_NOW = EPICS_CONFIG(["jira:AB-7"]);
  const k = await readyKeysCopy(recent());
  let calls = 0;
  k.tasksEpicsFn = async () => { calls += 1; return {}; };
  await k.tick(); await k.tick();
  assert.equal(calls, 0, "nothing is due yet");
  k.config = EPICS_CONFIG(["jira:AB-7", "jira:AB-8"]);
  await k.tick(); await k.tick(); await k.tick();
  assert.equal(calls, 1, "the new pinned list is read");
  CONFIG_NOW = CONFIG;
});
