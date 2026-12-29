import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { canSleep, sleepItem, dueToSleep, hasCompany, commandRuns, boxOf, resumeFolder, refusal } from "../lib/sleep-rules.js";
import { fallAsleep, forgetSleep, wakeLive, isAsleepRecord, parkedWhileAsleep } from "../lib/asleep-store.js";
import { asleepSessions, withAsleep } from "../lib/asleep.js";
import { archive, parseStore, serializeStore, pruneRecords, markUnread } from "../lib/store.js";
import { park } from "../lib/parked-store.js";
import { boardCards, resumeRequestOf } from "../lib/parked.js";
import { parseConfig } from "../lib/config.js";

const DAY = 86400000;
const NOW = 100 * DAY;
const ID = "0a1b2c3d-2222-4222-8333-444455556666";
const CONFIG = parseConfig(JSON.stringify({ worlds: [{ id: "w1", name: "W", projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h");
const S = (over = {}) => ({ id: ID, name: "Отчёт", agent: "claude", state: "idle", address: "t1", tab: "tab1", shown: false, pinnedAt: 0,
  lastAt: NOW - 4 * DAY, cwd: "/h/p1", projectId: "p1", worldId: "w1", branch: "ab-7", said: "Готово.", ...over });
const EMPTY = { version: 1, records: {} };
const due = (over, { after = "d3", read = () => true, store = EMPTY, rest = [] } = {}) => dueToSleep([S(over), ...rest], store, { after, read, now: NOW }).map((s) => s.id);

test("a session untouched for the chosen days is due; a fresher one or «never» is not", () => {
  assert.deepEqual(due(), [ID]);
  assert.deepEqual([due({ lastAt: NOW - 2 * DAY }), due({}, { after: "d7" }), due({}, { after: "never" }), due({}, { after: null })], [[], [], [], []]);
});

test("the hour terms count hours: four quiet hours put a session to sleep, three do not", () => {
  const HOUR = DAY / 24;
  assert.deepEqual([due({ lastAt: NOW - 4 * HOUR }, { after: "h4" }), due({ lastAt: NOW - 3 * HOUR }, { after: "h4" }), due({ lastAt: NOW - HOUR }, { after: "h1" })], [[ID], [], [ID]]);
});

test("opening a session counts as touching it, though the agent said nothing new", () => {
  assert.deepEqual(due({}, { store: { version: 1, records: { [ID]: { shownAt: NOW - DAY } } } }), []);
});

test("right after Herdr starts no log is read yet and every session looks old: an unread log is never due", () => {
  assert.deepEqual(due({ lastAt: 0 }, { read: () => false }), []);
});

test("working, waiting, unseen answer, open now, pinned, a coordinator, another machine, no id, a parent of a live session: never due", () => {
  for (const over of [{ state: "working" }, { state: "waiting" }, { state: "done" }, { shown: true }, { pinnedAt: 5 }, { coordinates: "w1" }, { address: "vps/t1" },
    { id: "t-w1_t9-4242" }, { agent: "hermes" }, { asleep: { at: 1 } }]) assert.deepEqual(due(over), [], JSON.stringify(over));
  assert.deepEqual(due({}, { rest: [S({ id: "other", startedFrom: ID, lastAt: NOW })] }), []);
});

test("by hand a session with an unseen answer may sleep, a busy one may not; an asleep one offers to wake", () => {
  assert.deepEqual([canSleep(S({ state: "done" })), canSleep(S({ state: "working" }))], [true, false]);
  assert.deepEqual([sleepItem(S()), sleepItem(S({ asleep: { at: 1 } })), sleepItem(S({ state: "waiting" })), sleepItem(null)], ["sleep", "wake", null, null]);
});

test("another live terminal in the tab or started by the session is company: closing the tab would end it too", () => {
  const own = { address: "t1", labels: { "herdr.tab": "tab1" } };
  assert.equal(hasCompany([own], "t1"), false);
  assert.equal(hasCompany([own, { address: "t2", parent: "t1" }], "t1"), true);
  assert.equal(hasCompany([own, { address: "t2", labels: { "herdr.tab": "tab1" } }], "t1"), true);
  assert.equal(hasCompany([own, { address: "t2", parent: "t1", state: "exited" }], "t1"), false);
});

test("a background command of Claude is a shell under its process; servers it started are not; an unknown process is unknown", () => {
  const ps = ["  10 1 claude --name x", "  11 10 /usr/bin/java -jar mcp.jar", "  12 10 /bin/sh -c mcp-server"].join("\n");
  assert.equal(commandRuns(ps, 10, "claude"), false);
  assert.equal(commandRuns(`${ps}\n 13 11 /bin/zsh -c source /h/.claude/shell-snapshots/snapshot-zsh-1.sh && sleep 900`, 10, "claude"), true);
  assert.equal(commandRuns(ps, 10, "codex"), true);
  assert.equal(commandRuns("", 10, "claude"), null);
});

test("the input box is empty only when it was read as empty", () => {
  const rule = "─".repeat(20);
  const screen = (words) => ["ответ", rule, words, rule, "  ? for shortcuts"].join("\n");
  assert.deepEqual([boxOf("claude", screen("❯ ")), boxOf("claude", screen("❯ не забыть")), boxOf("claude", "пусто"), boxOf("claude", null), boxOf("pi", screen("❯ "))],
    ["empty", "typed", "unreadable", "unreadable", "unreadable"]);
});

test("Claude resumes only from the folder its log is kept under: another folder of the session does not count", () => {
  const log = "/h/.claude/projects/-h-p1/x.jsonl";
  assert.equal(resumeFolder("claude", log, ["/h/p1/sub", "/h/p1"]), "/h/p1");
  assert.equal(resumeFolder("claude", log, ["/h/p2", "/h"]), null);
});

test("a Claude session that went down into a subfolder with cd resumes from the folder it started in, above it", () => {
  const log = "/h/.claude/projects/-h-IdeaProjects-Ashdown-patrons-OPC/x.jsonl";
  assert.equal(resumeFolder("claude", log, ["/h/IdeaProjects/Ashdown/patrons-OPC/.dev-scratch/AB-2043"]), "/h/IdeaProjects/Ashdown/patrons-OPC");
  assert.equal(resumeFolder("codex", null, [null, "/h/p1"]), "/h/p1");
});

test("anything unknown keeps the session open; by hand only an unreadable box is let through", () => {
  const fine = { cwd: "/h/p1", draft: false, box: "empty", commands: false, company: false };
  assert.equal(refusal(fine, false), null);
  assert.deepEqual([{ cwd: null }, { draft: true }, { box: "typed" }, { company: true }, { commands: true }, { commands: null }].map((x) => refusal({ ...fine, ...x }, true)),
    ["folder", "typed", "typed", "company", "commands", "commands"]);
  assert.deepEqual([refusal({ ...fine, box: "unreadable" }, false), refusal({ ...fine, box: "unreadable" }, true)], ["unreadable", null]);
});

const slept = () => fallAsleep({ version: 1, records: { [ID]: { position: "tab", archived: false, seenAt: 5, dismissedAt: 0, pinnedAt: 9 } } }, S(), { cwd: "/h/p1" }, NOW);

test("a sleeping session survives a save, a prune and stays a row with its words, place and age", () => {
  const store = pruneRecords(pruneRecords(parseStore(serializeStore(slept())), [], NOW), [], NOW + 60 * DAY);
  const [row] = asleepSessions(store, [], CONFIG);
  assert.deepEqual([row.id, row.name, row.projectId, row.worldId, row.state, row.tab, row.said, row.lastAt, row.pinnedAt, row.asleep],
    [ID, "Отчёт", "p1", "w1", "idle", null, "Готово.", NOW - 4 * DAY, 9, { at: NOW }]);
});

test("while the terminal lives there is one row, not two; also while a resumed one has no id yet", () => {
  assert.deepEqual(withAsleep([S()], slept(), CONFIG).length, 1);
  const bare = { ...slept().records, "t-a-1": { parkedFrom: ID } };
  assert.deepEqual(withAsleep([S({ id: "t-a-1" })], { version: 1, records: bare }, CONFIG).map((s) => s.id), ["t-a-1"]);
});

test("a live session wakes its record and counts as touched; one still closing does not", () => {
  const woken = wakeLive(slept(), [{ id: ID }], new Set(), NOW + 1);
  assert.deepEqual([isAsleepRecord(woken.records[ID]), woken.records[ID].shownAt], [false, NOW + 1]);
  assert.equal(isAsleepRecord(wakeLive(slept(), [{ id: ID }], new Set([ID]), NOW + 1).records[ID]), true);
});

test("«Удалить» on a sleeping session removes the row for good", () => {
  assert.deepEqual(asleepSessions(archive(slept(), ID, NOW), [], CONFIG), []);
  assert.equal(isAsleepRecord(forgetSleep(slept(), ID).records[ID]), false);
});

test("a sleeping session marked unread is unread", () => {
  assert.equal(asleepSessions(markUnread(slept(), ID, NOW), [], CONFIG)[0].state, "done");
});

test("waking resumes the same conversation in its folder and does not freeze its own title into a given name", () => {
  assert.deepEqual(resumeRequestOf(ID, slept().records[ID]),
    { kind: "resume", agent: "claude", id: ID, cwd: "/h/p1", name: null, task: null, projectId: null, parkedFrom: ID });
});

test("on the «Сессии» board it is one card that can be continued, blocked or not", () => {
  const cards = (store) => boardCards(store, [], CONFIG, (k) => k, asleepSessions(store, [], CONFIG)).map((c) => [c.id, c.column, c.closed, c.resumable, c.slept === true]);
  assert.deepEqual(cards(slept()), [[ID, "idle", true, true, true]]);
  assert.deepEqual(cards(park(parkedWhileAsleep(slept(), ID, NOW), ID, "ждём", NOW)), [[ID, "others", true, true, false]]);
});

test("the term comes from the settings, four hours unless chosen", () => {
  assert.deepEqual([parseConfig("{}", "/h").sleepAfter, parseConfig('{"sleepAfter":"never"}', "/h").sleepAfter, parseConfig('{"sleepAfter":"x"}', "/h").sleepAfter], ["h4", "never", "h4"]);
});
