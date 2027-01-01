import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { isAsleepRecord } from "../lib/asleep-store.js";

const { default: Patchbay } = await import("../main.js");
const { HISTORY_START } = await import("../roles/shared.js");

const DAY = 86400000;
const ids = [1, 2, 3, 4, 5].map((n) => `0a1b2c3d-2222-4222-8333-44445555666${n}`);
const ID = ids[0];
const LONG_AGO = Date.now() - 9 * DAY;
const app = mkdtempSync(join(tmpdir(), "pb-sleep-"));
after(() => rmSync(app, { recursive: true, force: true }));
const rule = "─".repeat(20);
const screen = (words) => ["готово", rule, `❯ ${words}`, rule].join("\n");
const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "w1", name: "W", projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h");
const address = (id) => `t${ids.indexOf(id) + 1}`;
const pidOf = (id) => 10 + ids.indexOf(id);
const session = (id) => ({ id, name: "Отчёт", agent: "claude", state: "idle", address: address(id), tab: `tab-${address(id)}`, shown: false, pinnedAt: 0,
  lastAt: LONG_AGO, cwd: "/h/p1", projectId: "p1", worldId: "w1", said: "Готово.", children: [] });

let words, processes, closes, saved;
beforeEach(() => {
  [words, processes, closes, saved] = ["", ids.map((id) => `${pidOf(id)} 1 claude`).join("\n"), true, []];
  resetHost({ home: "/h", appHome: app });
  mkdirSync(join(app, "data/patchbay/chat-drafts"), { recursive: true });
  H.hcResult = () => ({ code: 0, stdout: screen(words) });
  H.exec = (command) => ({ code: 0, stdout: command === "ps" ? processes : "", stderr: "" });
  H.onRun = (name, args) => { if (name === "tab.close" && closes) H.terminals = H.terminals.filter((t) => t.labels["herdr.tab"] !== args.id); };
});

function sidebar(which = [ID]) {
  H.terminals = which.map((id) => ({ address: address(id), state: "live", labels: { "herdr.tab": `tab-${address(id)}` } }));
  const alive = (id) => H.terminals.some((t) => t.address === address(id));
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records: {} }, pidsOk: true,
    live: which.map((id) => ({ id, address: address(id), pid: pidOf(id), cwd: "/h/p1", dir: "/h/p1" })), dirty: false, saving: false,
    logs: new Map(which.map((id) => [id, { path: `/h/.claude/projects/-h-p1/${id}.jsonl`, read: true, facts: {} }])) });
  v.sessions = () => which.filter(alive).map(session);
  v.tick = () => {};
  v.flush = async () => { saved.push([H.runs.length, isAsleepRecord(v.store.records[ID])]); v.dirty = false; };
  const cx = { notify() {}, sleep: async () => {}, spawn: (f) => f(cx) };
  return { v, cx };
}

test("the record is saved before the tab is closed, and the row stays in its place", async () => {
  const { v, cx } = sidebar();
  assert.equal(await v.putToSleep(ID, cx, true), true);
  assert.deepEqual(saved[0], [0, true]);
  assert.deepEqual(H.runs, [["tab.close", { id: "tab-t1", confirmed: true }]]);
  assert.deepEqual(v.listed().map((s) => [s.id, s.name, Boolean(s.asleep), s.tab]), [[ID, "Отчёт", true, null]]);
});

test("a store that does not save closes nothing", async () => {
  const { v, cx } = sidebar();
  v.flush = async () => {};
  assert.equal(await v.putToSleep(ID, cx, true), false);
  assert.deepEqual([H.runs, isAsleepRecord(v.store.records[ID])], [[], false]);
});

test("unsent words in the terminal, a draft in the chat or a running command keep it open and say why", async () => {
  const { v, cx } = sidebar();
  words = "не забыть";
  await v.putToSleep(ID, cx, true);
  words = "";
  const draft = join(app, `data/patchbay/chat-drafts/${ID}.json`);
  writeFileSync(draft, "{}");
  await v.putToSleep(ID, cx, true);
  rmSync(draft);
  processes += `\n99 ${pidOf(ID)} /bin/zsh -c source /h/.claude/shell-snapshots/s.sh && sleep 900`;
  await v.putToSleep(ID, cx, true);
  assert.deepEqual([H.runs.length, H.notified.map((n) => n.title.slice(0, 21))], [0, ["There is unsent text ", "There is unsent text ", "A background command "]]);
});

test("a session that started working while it was being checked stays open", async () => {
  const { v, cx } = sidebar();
  H.hcResult = () => { v.sessions = () => [{ ...session(ID), state: "working" }]; return { code: 0, stdout: screen("") }; };
  assert.equal(await v.putToSleep(ID, cx), false);
  assert.deepEqual(H.runs, []);
});

test("a tab that refuses to close leaves a live session, not a sleeping one", async () => {
  const { v, cx } = sidebar();
  closes = false;
  assert.equal(await v.putToSleep(ID, cx, true), false);
  assert.deepEqual([isAsleepRecord(v.store.records[ID]), H.notified.length], [false, 1]);
});

test("a pass puts at most three to sleep, silently, and none before the process ids are known", async () => {
  const { v, cx } = sidebar(ids);
  v.pidsOk = false;
  await v.sleepPass(cx);
  assert.equal(H.runs.length, 0);
  v.pidsOk = true;
  await v.sleepPass(cx);
  assert.deepEqual([H.runs.length, H.notified.length], [3, 0]);
});

test("a pass lists processes once, and a session it was refused is not looked at again until touched or an hour later; the key is not pressed again for the same words", async () => {
  const { v, cx } = sidebar(ids);
  H.hcResult = () => ({ code: 0, stdout: screen("не забыть") });
  const keys = () => H.hcs.filter(([verb]) => verb === "keys").length;
  const looks = () => new Set(H.hcs.filter(([verb]) => verb !== "exec").map((args) => args[1])).size;
  const lists = () => H.execs.filter(([command]) => command === "ps").length;
  await v.sleepPass(cx);
  assert.deepEqual([H.runs.length, lists(), looks(), keys()], [0, 1, 5, 10]);
  await v.sleepPass(cx);
  assert.deepEqual([lists(), keys()], [1, 10]);
  v.store = { version: 1, records: { [ID]: { shownAt: Date.now() - 2 * DAY } } };
  await v.sleepPass(cx);
  assert.deepEqual([lists(), keys()], [2, 12]);
  for (const was of v.sleepRefused.values()) was.at -= 3600000;
  await v.sleepPass(cx);
  assert.deepEqual([lists(), keys()], [3, 12]);
});

test("a click on the sleeping row resumes the conversation once, however often it is clicked", async () => {
  const { v, cx } = sidebar();
  await v.putToSleep(ID, cx);
  await v.open({ id: ID, tab: null }, cx);
  await new Promise((r) => setImmediate(r));
  const first = H.shared[HISTORY_START];
  assert.deepEqual([first.kind, first.id, first.cwd], ["resume", ID, "/h/p1"]);
  H.shared[HISTORY_START] = null;
  await v.open({ id: ID, tab: null }, cx);
  assert.equal(H.shared[HISTORY_START], null);
});
