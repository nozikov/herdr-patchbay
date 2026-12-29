import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { bareId } = await import("../lib/live.js");

const dir = mkdtempSync(join(tmpdir(), "pb-sbst-"));
after(() => rmSync(dir, { recursive: true }));
const NOT_A_FOLDER = join(dir, "plain-file");
writeFileSync(NOT_A_FOLDER, "");
const DAY = 86400000;
const cx = { spawn: (f) => f(cx), notify() {} };
const storeOnDisk = () => JSON.parse(readFileSync(join(dir, "data", "patchbay", "sessions.json"), "utf8"));

beforeEach(() => resetHost({ appHome: dir }));

function sidebar(over = {}) {
  const v = Object.create(Patchbay.prototype);
  const calls = { request: [], endRename: 0, shared: [] };
  Object.assign(v, { role: "sidebar", loaded: true, live: [], store: { version: 1, records: {} }, dirty: false,
    counts: { ticks: 0, statusChanges: 0 }, statuses: new Map(), due: new Map(), logs: new Map(), last: new Map(),
    pids: {}, pidsTried: new Set(), needPids: false, knownKeys: new Set(), editing: null, addressIds: null, prunedAt: 0, pidsOk: false });
  Object.assign(v, {
    snapshot: () => v.nextLive ?? [], claimPending() {}, publish() {}, deliverFirst() {}, markShown() {},
    request: (id) => calls.request.push(id), endRename: () => { calls.endRename++; },
    sessions: () => [], flush: async () => {},
  }, over);
  return { v, calls };
}

test("tick: only a changed Herdr status asks for a session's log to be looked at again", () => {
  const { v, calls } = sidebar();
  v.nextLive = [{ id: "a", status: "idle" }];
  v.tick(cx);
  v.tick(cx);
  assert.deepEqual(calls.request, ["a"]);
  v.nextLive = [{ id: "a", status: "working" }];
  v.tick(cx);
  assert.deepEqual(calls.request, ["a", "a"]);
});

test("tick: a new session's log not found yet is looked for again soon (lookDue), not only by the safety pass, unless a refresh is already due", () => {
  const { v, calls } = sidebar();
  v.nextLive = [{ id: "a", status: "idle" }];
  v.statuses.set("a", "idle");
  v.logs.set("a", { path: null, since: Date.now() - 10000, lookedAt: Date.now() - 4000 });
  v.due.set("a", Date.now() + 1000);
  v.tick(cx);
  assert.deepEqual(calls.request, []);
  v.due.clear();
  v.tick(cx);
  assert.deepEqual(calls.request, ["a"]);
});

test("tick: a found log is read again every safety pass even when nothing announced a change, since a folder watch can miss a write and a session that never reports a status has nothing else to wake it", () => {
  const { v, calls } = sidebar();
  v.nextLive = [{ id: "a", status: "idle" }];
  v.statuses.set("a", "idle");
  v.logs.set("a", { path: "/x/a.jsonl", since: 0, lookedAt: 1 });
  v.last.set("a", Date.now() - 5000);
  v.tick(cx);
  assert.deepEqual(calls.request, []);
  v.last.set("a", Date.now() - 31000);
  v.due.set("a", Date.now() + 1000);
  v.tick(cx);
  assert.deepEqual(calls.request, []);
  v.due.clear();
  v.tick(cx);
  assert.deepEqual(calls.request, ["a"]);
});

test("tick: a session gone from Herdr has its status, due refresh, log state and last refresh forgotten", () => {
  const { v } = sidebar();
  for (const m of [v.statuses, v.due, v.logs, v.last]) { m.set("gone", 1); m.set("a", 1); }
  v.statuses.set("a", "idle");
  v.nextLive = [{ id: "a", status: "idle" }];
  v.tick(cx);
  for (const m of [v.statuses, v.due, v.logs, v.last]) {
    assert.equal(m.has("gone"), false);
    assert.equal(m.has("a"), true);
  }
});

test("tick: a Claude or Codex terminal with no revive label and no known pid has the agents' pid files asked again, once per pid; a child terminal never", () => {
  const { v } = sidebar();
  const term = (pid, argv0, extra = {}) => ({ state: "live", foreground: { pid, argv: [argv0] }, labels: {}, ...extra });
  H.terminals = [term(1, "claude"), term(2, "codex"), term(3, "zsh"), term(4, "claude", { parent: "x" }),
    term(5, "claude", { labels: { "revive.session": "s" } }), term(6, "claude")];
  v.pids = { 6: "known" };
  v.tick(cx);
  assert.deepEqual([...v.pidsTried].sort(), [1, 2]);
  assert.equal(v.needPids, true);
  v.needPids = false;
  v.tick(cx);
  assert.equal(v.needPids, false);
});

test("tick: a world's or a project's rename is never ended by a tick (their ids are not sessions); a session's ends once its session is gone", () => {
  const { v, calls } = sidebar();
  v.nextLive = [{ id: "a", status: "idle" }];
  v.editing = { kind: "world", id: "w1" };
  v.tick(cx);
  v.editing = { kind: "project", id: "p1" };
  v.tick(cx);
  v.editing = { kind: "session", id: "a" };
  v.tick(cx);
  assert.equal(calls.endRename, 0);
  v.editing = { kind: "session", id: "gone" };
  v.tick();
  assert.equal(calls.endRename, 0, "only with the timer's cx");
  v.tick(cx);
  assert.equal(calls.endRename, 1);
});

test("claimPending: a started session that showed up gets the window's name, task and project; entries not claimed yet stay shared", () => {
  const { v } = sidebar();
  delete v.claimPending;
  v.dirty = false;
  const now = Date.now();
  H.spaces = [{ id: "sp", tabs: [{ id: "t1" }, { id: "t2" }] }];
  H.shared["patchbay.pending"] = [{ at: now, cwd: "/w", tab: "t1", name: "Mine", task: "AB-1", projectId: "p" },
    { at: now, cwd: "/w", tab: "t2", name: "Later" }];
  v.live = [{ id: "s1", tab: "t1", space: "sp", cwd: "/w" }];
  v.claimPending();
  assert.equal(v.store.records.s1.name, "Mine");
  assert.equal(v.store.records.s1.projectId, "p");
  assert.equal(v.dirty, true);
  assert.deepEqual(H.shared["patchbay.pending"].map((e) => e.name), ["Later"]);
  const kept = H.shared["patchbay.pending"];
  v.claimPending();
  assert.equal(H.shared["patchbay.pending"], kept, "nothing claimed and nothing dropped: the value is not posted again");
});

test("publish: only the sidebar copy publishes what the other mods read, and only once it is loaded with a config", () => {
  const shared = [];
  const { v } = sidebar({ share: (k) => shared.push(k), config: null });
  delete v.publish;
  v.role = "keys";
  v.config = { theme: "dark", density: "normal", language: "en", worlds: [] };
  v.publish();
  v.role = "sidebar";
  v.loaded = false;
  v.publish();
  v.loaded = true;
  v.config = null;
  v.publish();
  assert.deepEqual(shared, []);
});

test("keepRecords follows a session's new id itself (the work loop may see it before the status tick), so its record moves instead of a new empty one", async () => {
  const { v } = sidebar();
  v.store = { version: 1, records: { old: { name: "Kept", task: "AB-1" } } };
  v.addressIds = new Map([["addr", { id: "old", agent: "claude" }]]);
  v.nextLive = [{ id: "new", address: "addr", agent: "claude" }];
  v.sessions = () => [{ id: "new" }];
  await v.keepRecords();
  assert.equal(v.store.records.new.name, "Kept");
  assert.equal(v.store.records.old, undefined);
});

test("keepRecords prunes the records of long-gone sessions only once the agents' pid files have been read (pidsOk), then at most every PRUNE_EVERY_MS", async () => {
  const old = Date.now() - 30 * DAY;
  const gone = () => ({ version: 1, records: { gone: { liveAt: old } } });
  const { v } = sidebar();
  v.store = gone();
  await v.keepRecords();
  assert.ok(v.store.records.gone, "a live Claude session is not taken for a gone one before its id is known");
  v.pidsOk = true;
  await v.keepRecords();
  assert.equal(v.store.records.gone, undefined);
  const prunedAt = v.prunedAt;
  v.store = gone();
  await v.keepRecords();
  assert.ok(v.store.records.gone);
  assert.equal(v.prunedAt, prunedAt);
  v.prunedAt -= DAY;
  await v.keepRecords();
  assert.equal(v.store.records.gone, undefined);
});

test("flush writes the latest store one write at a time, so a change made during a write is written after it", async () => {
  const { v } = sidebar();
  delete v.flush;
  v.store = { version: 1, records: { a: { name: "first" } } };
  v.dirty = true;
  const writing = v.flush();
  v.store = { version: 1, records: { a: { name: "second" } } };
  v.dirty = true;
  await v.flush();
  await writing;
  assert.equal(v.dirty, false);
  assert.equal(v.saving, false);
  assert.equal(storeOnDisk().records.a.name, "second");
});

test("flush: a write that fails keeps the change dirty, so the next refresh writes it", async () => {
  const { v } = sidebar();
  delete v.flush;
  v.store = { version: 1, records: { a: { name: "kept" } } };
  v.dirty = true;
  H.appHome = NOT_A_FOLDER;
  await v.flush();
  assert.equal(v.dirty, true);
  H.appHome = dir;
  await v.flush();
  assert.equal(v.dirty, false);
  assert.equal(storeOnDisk().records.a.name, "kept");
});

test("a click on a row only shows its tab: the session is read when it is left, not when it is opened", () => {
  const { v } = sidebar();
  v.open({ id: "sh", tab: "t1" }, cx);
  v.open({ id: "s1", tab: "t2", state: "idle" }, cx);
  v.open({ id: "s2", state: "idle" }, cx);
  assert.deepEqual(H.runs, [["tab.select", { id: "t1" }], ["tab.select", { id: "t2" }]]);
  assert.deepEqual(v.store.records, {});
  assert.equal(v.dirty, false);
});

test("hover: the next row's enter may come before this one's leave, so a leave clears only its own row", () => {
  const { v } = sidebar();
  v.hovered = null;
  v.hover("a", true, cx);
  v.hover("b", true, cx);
  v.hover("a", false, cx);
  assert.equal(v.hovered, "b");
  v.hover("b", false, cx);
  assert.equal(v.hovered, null);
  v.hover("p", true, cx, "hoveredProject");
  assert.equal(v.hoveredProject, "p");
  assert.equal(v.hovered, null);
});

test("dismiss puts a Status row away without opening its session, and a pointer on it no longer lights it", () => {
  const { v } = sidebar();
  v.store = { version: 1, records: { s1: {} } };
  v.hovered = "s1";
  v.dismiss("s1", cx);
  assert.equal(v.hovered, null);
  assert.equal(v.dirty, true);
  assert.deepEqual(H.runs, []);
});

test("dismissing the shown session lets go of its hold, so the row leaves «Готово» at once", () => {
  const { v } = sidebar();
  v.store = { version: 1, records: { s1: {} } };
  v.hold = { id: "s1", group: "done", openedAt: 1 };
  v.dismiss("s1", cx);
  assert.deepEqual(v.hold, { id: "s1", group: null, openedAt: 1 });
  v.hold = { id: "s2", group: "done", openedAt: 1 };
  v.dismiss("s1", cx);
  assert.equal(v.hold.group, "done");
});

test("marking the shown session read lets go of its hold, so the row leaves «Готово» at once", () => {
  const { v } = sidebar();
  v.store = { version: 1, records: { s1: {} } };
  v.hold = { id: "s1", group: "done", openedAt: 1 };
  v.menuAct({ name: "markRead", id: "s1" }, cx);
  assert.deepEqual(v.hold, { id: "s1", group: null, openedAt: 1 });
  v.hold = { id: "s2", group: "done", openedAt: 1 };
  v.menuAct({ name: "markRead", id: "s1" }, cx);
  assert.equal(v.hold.group, "done");
});

test("tick: followIds runs before dropBare, so a bare session's record moves to its real id instead of being dropped as gone", () => {
  const { v } = sidebar();
  const temp = bareId("addr", 42);
  v.store = { version: 1, records: { [temp]: { name: "Named early" } } };
  v.addressIds = new Map([["addr", { id: temp, agent: "codex" }]]);
  v.nextLive = [{ id: "real", address: "addr", agent: "codex", pid: 42, status: "idle" }];
  v.tick(cx);
  assert.equal(v.store.records.real?.name, "Named early");
  assert.equal(v.store.records[temp], undefined);
});
