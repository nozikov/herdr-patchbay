import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { isHeld } from "../lib/hold.js";
import { FIRST, FIRST_RETRY } from "../lib/first-message.js";
const { default: Patchbay } = await import("../main.js");
const text = "Сделай ревью\nвторая строка";
let now, tasks, clipboard;
const realNow = Date.now;
const cx = { spawn(f) { const p = f(cx); tasks.push(p); return p; }, notify() {},
  write_to_clipboard(value) { clipboard = value; } };
const settle = async () => { while (tasks.length) { const batch = tasks; tasks = []; await Promise.all(batch); } };
const STUBBED_AROUND_THE_REAL_TICK = ["followIds", "claimPending", "publish"];
function sidebar(role = "sidebar") {
  const v = Object.create(Patchbay.prototype);
  Object.assign(v, { role, loaded: true, config: { language: "ru" }, firstState: new Map(),
    live: [], counts: { ticks: 0 }, statuses: new Map(), pids: {}, pidsTried: new Set() });
  for (const key of STUBBED_AROUND_THE_REAL_TICK) v[key] = () => {};
  v.snapshot = () => [];
  return v;
}
beforeEach(() => {
  now = 100000; Date.now = () => now; tasks = []; clipboard = undefined;
  resetHost({ shared: { [FIRST]: [{ at: now, text, cwd: "/w/a", space: "s1", tab: "tb2" }] },
    spaces: [{ id: "s1", tabs: [{ id: "tb2" }] }],
    terminals: [{ address: "t2", state: "live", status: "idle", cwd: "/w/a",
      labels: { "herdr.tab": "tb2", "herdr.space": "s1" } }],
    hcResult: { code: 0, stdout: '{"started":true}' } });
});
afterEach(() => { Date.now = realNow; });

test("idle: sent once, the entry goes", async () => {
  const v = sidebar(); v.tick(cx); await settle();
  assert.deepEqual(H.hcs, [["send", "t2", "--json", "--", text]]);
  assert.deepEqual(H.shared[FIRST], []);
  assert.equal(v.firstState.size, 0);
  v.tick(cx); await settle(); assert.equal(H.hcs.length, 1);
});
test("blocked, then idle", async () => {
  const v = sidebar(); H.terminals[0].status = "blocked";
  v.tick(cx); v.tick(cx); await settle(); assert.equal(H.hcs.length, 0);
  H.terminals[0].status = "idle"; v.tick(cx); await settle(); assert.equal(H.hcs.length, 1);
});
test("started: false is tried again, not twice at once", async () => {
  H.hcResult = () => ({ code: 0, stdout: JSON.stringify({ started: H.hcs.length > 1 }) });
  const v = sidebar(); v.tick(cx); await settle();
  assert.equal(H.hcs.length, 1); assert.equal(H.shared[FIRST].length, 1);
  now += FIRST_RETRY - 1; v.tick(cx); await settle(); assert.equal(H.hcs.length, 1);
  now++; v.tick(cx); await settle(); assert.equal(H.hcs.length, 2); assert.deepEqual(H.shared[FIRST], []);
});
test("a tick during the send does not send again", async () => {
  let release; H.hcResult = () => new Promise((r) => { release = r; });
  const v = sidebar(); v.tick(cx); v.tick(cx); assert.equal(H.hcs.length, 1);
  release({ code: 0, stdout: '{"started":true}' }); await settle();
  assert.deepEqual(H.shared[FIRST], []);
});
test("the tab is closed", async () => {
  H.spaces[0].tabs = []; const v = sidebar(); v.tick(cx); await settle();
  assert.deepEqual(H.shared[FIRST], []); assert.deepEqual(H.hcs, []); assert.deepEqual(H.notified, []);
});
test("60 s without delivery", async () => {
  H.shared[FIRST][0].at = now - 60000; H.terminals[0].status = "blocked";
  const v = sidebar(); v.tick(cx); await settle();
  assert.deepEqual(H.shared[FIRST], []); assert.equal(clipboard, text);
  assert.equal(H.notified.at(-1).title, "Первое сообщение не доставлено");
  assert.equal(H.notified.at(-1).level, "warning"); assert.deepEqual(H.hcs, []);
});
test("only the sidebar delivers", async () => {
  const v = sidebar("new"); v.tick(cx); await settle();
  assert.deepEqual(H.hcs, []); assert.equal(H.shared[FIRST].length, 1);
});
test("success preserves entries appended while the send was in flight", async () => {
  let release; H.hcResult = () => new Promise((r) => { release = r; });
  const v = sidebar(); v.tick(cx);
  const later = { ...H.shared[FIRST][0], at: now + 1, text: "later" };
  H.shared[FIRST] = [...H.shared[FIRST], later];
  release({ code: 0, stdout: '{"started":true}' }); await settle();
  assert.deepEqual(H.shared[FIRST], [later]);
});
test("a thrown send waits for the retry interval", async () => {
  H.hcResult = () => { throw new Error("unavailable"); };
  const v = sidebar(); v.tick(cx); await settle();
  assert.equal(H.shared[FIRST].length, 1); assert.equal(isHeld(v, `first ${now}`), false);
  assert.equal("out" in H.shared[FIRST][0], false);
  v.tick(cx); await settle(); assert.equal(H.hcs.length, 1);
  now += FIRST_RETRY; v.tick(cx); await settle(); assert.equal(H.hcs.length, 2);
});
test("fallback entries keep their own terminal after another entry succeeds: a fallback match takes its terminal's tab, kept across ticks", async () => {
  H.spaces[0].tabs.push({ id: "tb3" });
  H.terminals.push({ ...H.terminals[0], address: "t3", labels: { "herdr.tab": "tb3", "herdr.space": "s1" } });
  H.shared[FIRST] = [
    { at: now, text: "first", cwd: "/w/a", space: "s1", before: [] },
    { at: now + 1, text: "second", cwd: "/w/a", space: "s1", before: [] },
  ];
  let refused = false;
  H.hcResult = (args) => {
    if (args[1] === "t3" && !refused) { refused = true; return { code: 0, stdout: '{"started":false}' }; }
    return { code: 0, stdout: '{"started":true}' };
  };
  const v = sidebar(); v.tick(cx); await settle();
  assert.equal(H.shared[FIRST].length, 1);
  assert.equal(H.shared[FIRST][0].tab, "tb3");
  assert.ok(!("before" in H.shared[FIRST][0]));
  now += FIRST_RETRY; v.tick(cx); await settle();
  assert.deepEqual(H.hcs.map((a) => [a[1], a.at(-1)]), [["t2", "first"], ["t3", "second"], ["t3", "second"]]);
  assert.deepEqual(H.shared[FIRST], []);
});
test("a fallback whose terminal appears later cannot reuse a delivered entry's tab: the reservations of entries still waiting for their first match are kept in FIRST", async () => {
  H.shared[FIRST] = [
    { at: now, text: "first", cwd: "/w/a", space: "s1", before: [] },
    { at: now + 1, text: "second", cwd: "/w/a", space: "s1", before: [] },
  ];
  const v = sidebar(); v.tick(cx); await settle();
  assert.equal(H.hcs.length, 1);
  assert.deepEqual(H.shared[FIRST].map((e) => e.before), [["tb2"]]);
  H.spaces[0].tabs.push({ id: "tb3" });
  H.terminals.push({ ...H.terminals[0], address: "t3", labels: { "herdr.tab": "tb3", "herdr.space": "s1" } });
  now++; v.tick(cx); await settle();
  assert.deepEqual(H.hcs.map((a) => [a[1], a.at(-1)]), [["t2", "first"], ["t3", "second"]]);
});

test("no status at all: sent after FIRST_BARE, once, and a shell in front is never typed into", async () => {
  const { FIRST_BARE } = await import("../lib/first-message.js");
  H.terminals[0].status = null; H.terminals[0].foreground = { argv: ["/bin/zsh"], name: "zsh" };
  H.hcResult = { code: 0, stdout: '{"started":null,"status":null,"turn":0}' };
  const v = sidebar();
  v.tick(cx); now += FIRST_BARE + 1000; v.tick(cx); await settle();
  assert.equal(H.hcs.length, 0, "a shell");
  H.terminals[0].foreground = { argv: ["opencode"], name: "opencode.exe" };
  v.tick(cx); now += FIRST_BARE - 1; v.tick(cx); await settle();
  assert.equal(H.hcs.length, 0, "not yet");
  now += 1; v.tick(cx); await settle();
  assert.equal(H.hcs.length, 1);
  assert.deepEqual(H.shared[FIRST], []);
  v.tick(cx); await settle();
  assert.equal(H.hcs.length, 1);
});

const fromTheQueue = () => { H.shared[FIRST][0] = { ...H.shared[FIRST][0], startedBy: "fw", name: "Signs in" }; };
test("a task from the queue is held while the agent asks to sign in, the owner is told once, and it goes when the agent is ready", async () => {
  fromTheQueue(); H.terminals[0].status = "blocked";
  const v = sidebar();
  for (let i = 0; i < 6; i += 1) { now += 60000; v.tick(cx); await settle(); }
  assert.deepEqual([H.hcs, H.notified.length, clipboard], [[], 1, undefined]);
  assert.ok(H.shared[FIRST][0].heldAt);
  H.terminals[0].status = null; H.terminals[0].foreground = { argv: ["claude"], name: "claude" };
  for (let i = 0; i < 5; i += 1) { now += 10000; v.tick(cx); await settle(); }
  assert.deepEqual(H.hcs, [], "a held one is not typed into a screen without a state");
  H.terminals[0].status = "idle"; v.tick(cx); await settle();
  assert.equal(H.hcs.length, 1); assert.deepEqual(H.shared[FIRST], []);
});
test("a task from the queue whose tab is gone is marked for the queue, not dropped", async () => {
  fromTheQueue(); H.spaces[0].tabs = [];
  const v = sidebar(); v.tick(cx); await settle(); v.tick(cx); await settle();
  assert.deepEqual(H.shared[FIRST].map((entry) => entry.lost), ["closed"]);
});
test("the ninth message does not push out a task that is held", async () => {
  const { queueFirst } = await import("../roles/new-create.js");
  fromTheQueue();
  for (let i = 0; i < 9; i += 1) queueFirst({ firstMessage: `m${i}` }, { at: now + i + 1, cwd: "/w", tab: `x${i}` }, new Set());
  assert.equal(H.shared[FIRST].some((entry) => entry.name === "Signs in"), true);
});
