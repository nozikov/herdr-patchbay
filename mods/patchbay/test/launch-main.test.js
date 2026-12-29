import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { LAUNCH } from "../lib/startup.js";

const { default: Patchbay } = await import("../main.js");
const dir = mkdtempSync(join(tmpdir(), "pb-launch-"));
after(() => rmSync(dir, { recursive: true }));

let tasks = [];
const cx = { spawn: (f) => { const p = f(cx); tasks.push(p); return p; }, notify() {}, timer: { every() {}, after() {} } };
const settle = async () => { while (tasks.length) { const now = tasks; tasks = []; await Promise.all(now); } };
const QUESTION = { agent: "claude", cwd: "/x", title: "T", lastAssistantText: "Shall I go on?", lastAssistantAt: 100, lastUserAt: 50, lastAt: 100 };
const tabSelects = () => H.runs.filter(([n]) => n === "tab.select");

function sidebar(startup = "waiting", over = {}) {
  const v = Object.create(Patchbay.prototype);
  Object.assign(v, {
    role: "sidebar", loaded: true, config: parseConfig(JSON.stringify({ startup }), "/h"),
    store: { version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [] } },
    pids: {}, pidsOk: false, live: [], last: new Map(), logs: new Map(), boot: Date.now(), appAgeAtBoot: 2,
    launchDone: false, dirty: false, saving: false, shownId: null, ...over,
  });
  v.live = v.snapshot();
  return v;
}
const finishedRefresh = (v, id, facts = QUESTION) => { v.logs.set(id, { facts: { ...facts, id }, read: true }); v.last.set(id, Date.now()); };

beforeEach(() => {
  resetHost({ appHome: dir,
    spaces: [{ id: "sp", active: true, tabs: [{ id: "t1", active: true }, { id: "t2" }, { id: "t3" }] }],
    terminals: [
      { address: "a1", labels: { "herdr.space": "sp", "herdr.tab": "t1" }, program: { key: "claude", agent: true }, foreground: { argv: ["claude"], pid: 11 } },
      { address: "a2", labels: { "herdr.space": "sp", "herdr.tab": "t2", "revive.session": "s2" }, program: { key: "claude", agent: true }, foreground: { argv: ["claude"], pid: 12 } },
      { address: "a3", labels: { "herdr.space": "sp", "herdr.tab": "t3" }, foreground: { argv: ["/bin/zsh"], pid: 13 } },
    ],
    agents: [{ address: "a2", status: "idle" }],
  });
  tasks = [];
});

test("a focused tab with a pid-only Claude: nothing selected, even with a session waiting", async () => {
  H.focused = { tab: "t1" };
  const v = sidebar();
  v.pidsOk = true;
  finishedRefresh(v, "s2");
  v.launchTick(cx);
  await settle();
  assert.equal(v.launchDone, true);
  assert.deepEqual(tabSelects(), []);
});

test("from a shell tab: waits until the ids and the log are read, then opens the session waiting on a question", async () => {
  H.focused = { tab: "t3" };
  const v = sidebar();
  v.launchTick(cx);
  assert.equal(v.launchDone, false, "Claude's ids not read yet");
  v.pidsOk = true;
  v.launchTick(cx);
  assert.equal(v.launchDone, false, "s2's log not read yet");
  finishedRefresh(v, "s2");
  v.launchTick(cx);
  await settle();
  assert.deepEqual(tabSelects(), [["tab.select", { id: "t2" }]]);
  assert.equal(v.launchDone, true);
  v.launchTick(cx);
  assert.equal(tabSelects().length, 1, "once");
});

test("not a launch (Herdr older than LAUNCH.appAge), Herdr's age unknown, or too late: skipped; an unknown age is asked first, then decided", async () => {
  H.focused = { tab: "t3" };
  for (const over of [{ appAgeAtBoot: LAUNCH.appAge + 5 }, { appAgeAtBoot: undefined }, { boot: Date.now() - LAUNCH.wait - 1 }]) {
    const v = sidebar("waiting", over);
    v.pidsOk = true;
    finishedRefresh(v, "s2");
    const execsBefore = H.execs.length;
    v.launchTick(cx);
    await settle();
    if ("appAgeAtBoot" in over && over.appAgeAtBoot === undefined) {
      const askedPs = H.execs.slice(execsBefore).some(([c, a]) => c === "/bin/sh" && a.join(" ").includes("ps -o etime"));
      assert.ok(askedPs, "an unknown age is asked of ps first");
      assert.equal(v.appAgeAtBoot, null, "then decided (exec fails here: null)");
    }
    v.launchTick(cx);
    assert.equal(v.launchDone, true, JSON.stringify(over));
  }
  assert.deepEqual(tabSelects(), []);
});

test("\"last\": the session shown last (shownAt), recorded while its tab shows after the launch", async () => {
  H.focused = { tab: "t3" };
  const v = sidebar("last");
  v.pidsOk = true;
  finishedRefresh(v, "s2", { ...QUESTION, lastAssistantText: "Done." });
  v.store.records.s2 = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, shownAt: 50 };
  v.launchTick(cx);
  await settle();
  assert.deepEqual(tabSelects(), [["tab.select", { id: "t2" }]]);
  H.spaces[0].tabs = [{ id: "t1" }, { id: "t2", active: true }, { id: "t3" }];
  v.live = v.snapshot();
  const before = v.store.records.s2.shownAt;
  v.markShown(cx);
  await settle();
  assert.ok(v.store.records.s2.shownAt > before);
});

test("a refresh started (last set, as work() sets it before the refresh's awaits) but not finished: waits; a log found to be missing counts as read", async () => {
  H.focused = { tab: "t3" };
  const v = sidebar();
  v.pidsOk = true;
  v.last.set("s2", Date.now());
  v.logs.set("s2", { facts: null, read: false });
  v.launchTick(cx);
  assert.equal(v.launchDone, false);
  v.logs.get("s2").read = true;
  v.launchTick(cx);
  await settle();
  assert.equal(v.launchDone, true);
  assert.deepEqual(tabSelects(), [], "no facts: s2 is not waiting on anything known");
});

test("Herdr's age when ps itself throws is unknown (null), and an unknown age is never a launch", async () => {
  H.focused = { tab: "t3" };
  H.exec = async () => { throw new Error("no ps"); };
  const v = sidebar("waiting", { appAgeAtBoot: undefined });
  v.pidsOk = true;
  finishedRefresh(v, "s2");
  v.launchTick(cx);
  await settle();
  assert.equal(v.appAgeAtBoot, null);
  v.launchTick(cx);
  assert.equal(v.launchDone, true);
  assert.deepEqual(tabSelects(), []);
});

test("current: the focused terminal's session first, else the session in the focused tab, else none", () => {
  const v = sidebar();
  v.live = [{ id: "s1", address: "a1", tab: "t1" }, { id: "s2", address: "a2", tab: "t1" }];
  const sessions = [{ id: "s1", tab: "t1" }, { id: "s2", tab: "t1" }];
  assert.equal(v.current(sessions, { tab: "t1", terminal: "a2" }).id, "s2");
  assert.equal(v.current(sessions, { tab: "t1", terminal: "shell" }).id, "s1");
  assert.equal(v.current(sessions, { tab: "t9" }), null);
  assert.equal(v.current(sessions, null), null);
});

const showTab = (v, tab) => {
  H.spaces[0].tabs = H.spaces[0].tabs.map((x) => ({ id: x.id, ...(x.id === tab ? { active: true } : {}) }));
  v.live = v.snapshot();
  v.markShown(cx);
};

test("opening a session does not read it; leaving it does, and the hold moves to the session shown now", async () => {
  const v = sidebar("nothing", { launchDone: true });
  finishedRefresh(v, "s2");
  v.store.records.s2 = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
  showTab(v, "t2");
  await settle();
  assert.equal(v.store.records.s2.seenAt, 0);
  assert.equal(v.hold.id, "s2");
  assert.equal(v.hold.group, "waiting");
  showTab(v, "t1");
  await settle();
  assert.ok(v.store.records.s2.seenAt >= v.hold.openedAt);
  assert.notEqual(v.hold.id, "s2");
  assert.equal(v.hold.group, null);
});

test("the first session shown has nothing to leave; a mark made while it is open survives the leave", async () => {
  const v = sidebar("nothing", { launchDone: true });
  v.store.records.s2 = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
  showTab(v, "t2");
  await settle();
  assert.deepEqual(Object.keys(v.store.records).sort(), ["s2"]);
  const markedAt = v.hold.openedAt + 1;
  v.store.records.s2 = { ...v.store.records.s2, unreadAt: markedAt };
  showTab(v, "t1");
  await settle();
  assert.equal(v.store.records.s2.seenAt, 0);
  assert.equal(v.store.records.s2.unreadAt, markedAt);
});

test("an unfolded «Свободны» is a peek: going to any session folds every project back; the fold is never stored", async () => {
  const v = sidebar("nothing", { launchDone: true });
  finishedRefresh(v, "s2");
  const ui = { stop_propagation() {}, notify() {} };
  v.toggleFold("shop", ui);
  v.toggleFold("be", ui);
  assert.deepEqual(v.unfolded, ["shop", "be"]);
  v.toggleFold("be", ui);
  assert.deepEqual(v.unfolded, ["shop"]);
  assert.equal("unfoldedProjects" in (v.store.ui ?? {}), false);
  showTab(v, "t2");
  await settle();
  assert.deepEqual(v.unfolded, []);
});

test("an open day in «Свободны» is remembered: going to another session keeps it, and it is stored", async () => {
  const v = sidebar("nothing", { launchDone: true });
  finishedRefresh(v, "s2");
  v.toggleFold("day:yesterday", cx);
  v.toggleFold("shop", cx);
  assert.deepEqual(v.store.ui.toggledDays, ["day:yesterday"]);
  assert.deepEqual(v.unfolded, ["shop"]);
  showTab(v, "t2");
  await settle();
  assert.deepEqual(v.unfolded, []);
  assert.deepEqual(v.store.ui.toggledDays, ["day:yesterday"]);
  v.toggleFold("day:yesterday", cx);
  assert.deepEqual(v.store.ui.toggledDays, []);
});
