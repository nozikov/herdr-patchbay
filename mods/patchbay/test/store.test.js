import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { tabsShare } from "../lib/tabs.js";
import { sessionRows } from "../lib/jump.js";
import {
  parseStore, serializeStore, relink, ensureRecords, markSeen, dismiss, unpinAutoRecords, rename, moveTo, pruneRecords,
  setView, markShown, markUnread, markRead, isUnread,
} from "../lib/store.js";
import { mergeSessions } from "../lib/session-merge.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "root", name: "Eastley", type: "code-product", folder: "~/IdeaProjects/Eastley" },
    { id: "backend", name: "backend", type: "code-product", folder: "~/IdeaProjects/Eastley/Eastley-backend",
      worktreeRoots: ["~/.herdr-worktrees/Eastley-backend/"] } ] },
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC",
      repos: ["~/IdeaProjects/Ashdown/patrons-SVC"], worktreeRoots: ["~/orca/workspaces/patrons-OPC"] } ] } ] }), HOME);

const EMPTY = { version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [] } };
const FACTS = { id: "s1", agent: "claude", cwd: "/Users/a/IdeaProjects/Ashdown/patrons-OPC", branch: "feature/AB-2040-x",
  title: "Анализ SHELF_CODE", firstAt: 10, lastAt: 100, lastAssistantText: "Сделал.", lastAssistantAt: 100, lastUserAt: 50,
  pendingAsk: false, turns: 1 };

test("corrupted store falls back to backup, then to empty", () => {
  const good = serializeStore({ version: 1, records: { s1: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, name: "X" } } });
  assert.equal(parseStore("{oops", good).records.s1.name, "X");
  assert.deepEqual(parseStore("", "{oops"), EMPTY);
  assert.deepEqual(parseStore(null, null), EMPTY);
});
test("sessions come from logs even with an empty store", () => {
  const s = mergeSessions([FACTS], { version: 1, records: {} }, {}, { config: CFG, exists: () => true });
  assert.equal(s.length, 1); assert.equal(s[0].state, "sleeping"); assert.equal(s[0].position, "asleep");
  assert.equal(s[0].task, "AB-2040"); assert.equal(s[0].projectId, "patrons"); assert.equal(s[0].name, "Анализ SHELF_CODE");
});
test("manual task and name win over guessed", () => {
  const s = mergeSessions([FACTS], { version: 1, records: { s1: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, task: "AB-9", name: "Мой" } } }, {}, { config: CFG, exists: () => true });
  assert.equal(s[0].task, "AB-9"); assert.equal(s[0].name, "Мой");
});
test("deleted worktree keeps the session", () => assert.equal(mergeSessions([FACTS], { version: 1, records: {} }, {}, { config: CFG, exists: () => false })[0].cwdExists, false));
test("record without a log is kept as lost", () => {
  const s = mergeSessions([], { version: 1, records: { gone: { position: "asleep", archived: false, seenAt: 0, dismissedAt: 0, name: "Old" } } }, {}, { config: CFG, exists: () => true });
  assert.equal(s[0].state, "lost"); assert.equal(s[0].name, "Old");
});
test("relink moves a record to the new session id", () => {
  const r = relink({ version: 1, records: { a: { position: "tab", archived: false, seenAt: 1, dismissedAt: 0, name: "N" } } }, "a", "b");
  assert.equal(r.records.b.name, "N"); assert.equal(r.records.a, undefined);
});
const REC = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
const LIVE = { s1: { status: "done", terminal: "t", tab: "b", space: "w", children: [] } };
test("stale record projectId (not in config) falls back to the cwd, so the session stays visible", () => {
  const s = mergeSessions([FACTS], { version: 1, records: { s1: { ...REC, projectId: "nope" } } }, {}, { config: CFG, exists: () => true });
  assert.equal(s[0].worldId, "sh"); assert.equal(s[0].projectId, "patrons");
  const lost = mergeSessions([], { version: 1, records: { gone: { ...REC, projectId: "nope" } } }, {}, { config: CFG, exists: () => true });
  assert.equal(lost[0].worldId, null); assert.equal(lost[0].projectId, null);
});
test("question is the last paragraph of the reply", () => {
  const s = mergeSessions([{ ...FACTS, lastAssistantText: "Длинный отчёт о проделанной работе.\n\nКоммитить?" }], { version: 1, records: {} }, LIVE, { config: CFG, exists: () => true });
  assert.equal(s[0].state, "waiting"); assert.equal(s[0].question, "Коммитить?");
});
test("long question keeps its end", () => {
  const s = mergeSessions([{ ...FACTS, lastAssistantText: `Отчёт.\n\n${"а".repeat(199)}?` }], { version: 1, records: {} }, LIVE, { config: CFG, exists: () => true });
  const q = [...s[0].question];
  assert.equal(q.length, 120); assert.equal(q[0], "…"); assert.equal(q[119], "?");
});
test("record ids that look like prototype members are plain ids", () => {
  const s = mergeSessions([{ ...FACTS, id: "constructor" }], { version: 1, records: {} }, {}, { config: CFG, exists: () => true });
  assert.equal(s[0].position, "asleep"); assert.equal(s[0].state, "sleeping");
});

const SESS = (id, over = {}) => ({ id, agent: "claude", projectId: "patrons", ...over });

test("ensureRecords adds a record for a live session without one and keeps existing ones", () => {
  const old = { ...REC, position: "background", seenAt: 5, name: "Mine", projectId: "root" };
  const store = { version: 1, records: { s1: old }, ui: { collapsedWorlds: [], collapsedProjects: [] } };
  const out = ensureRecords(store, [SESS("s1"), SESS("s2", { agent: "codex" }), SESS("s3", { projectId: null })], 777);
  assert.deepEqual(out.records.s1, old);
  assert.deepEqual(out.records.s2, { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, agent: "codex", firstSeenAt: 777 });
  assert.equal(out.records.s3.projectId, undefined); assert.equal(out.records.s3.firstSeenAt, 777);
  assert.equal(store.records.s2, undefined, "the input is not changed");
  assert.equal(ensureRecords(out, [SESS("s1")], 999), out, "nothing new: the same store");
});

test("markSeen sets seenAt; dismiss sets dismissedAt and seenAt", () => {
  const store = { version: 1, records: { s1: { ...REC, name: "N" } } };
  const seen = markSeen(store, "s1", 50);
  assert.equal(seen.records.s1.seenAt, 50); assert.equal(seen.records.s1.dismissedAt, 0); assert.equal(seen.records.s1.name, "N");
  const d = dismiss(store, "s1", 60);
  assert.equal(d.records.s1.seenAt, 60); assert.equal(d.records.s1.dismissedAt, 60);
  assert.equal(store.records.s1.seenAt, 0);
  assert.equal(markSeen(store, "new", 70).records.new.seenAt, 70, "a click before ensureRecords still counts");
});

test("parseStore rejects other versions: backup, then empty", () => {
  const v2 = JSON.stringify({ version: 2, records: { s1: { ...REC, name: "Future" } } });
  const good = serializeStore({ version: 1, records: { s1: { ...REC, name: "Backup" } } });
  assert.equal(parseStore(v2, good).records.s1.name, "Backup");
  assert.deepEqual(parseStore(v2, v2), EMPTY);
  assert.deepEqual(parseStore(JSON.stringify({ records: {} }), null), EMPTY);
});

test("parseStore keeps agent, firstSeenAt and normalises ui", () => {
  const text = JSON.stringify({ version: 1, records: { s1: { ...REC, agent: "codex", firstSeenAt: 9 }, s2: { ...REC, agent: 3, firstSeenAt: "x" } },
    ui: { collapsedWorlds: ["sh", 4], collapsedProjects: "nope" } });
  const s = parseStore(text, null);
  assert.equal(s.records.s1.agent, "codex"); assert.equal(s.records.s1.firstSeenAt, 9);
  assert.ok(!("agent" in s.records.s2)); assert.ok(!("firstSeenAt" in s.records.s2));
  assert.deepEqual(s.ui, { collapsedWorlds: ["sh"], collapsedProjects: [] });
  assert.deepEqual(parseStore(serializeStore(s), null), s);
});

test("ui.tab survives parse and serialize when it is a known tab; anything else is dropped", () => {
  const ui = (tab) => parseStore(JSON.stringify({ version: 1, records: {}, ui: { tab } }), null).ui;
  for (const tab of ["worlds", "status"]) {
    assert.deepEqual(ui(tab), { collapsedWorlds: [], collapsedProjects: [], tab });
    assert.equal(parseStore(serializeStore(parseStore(JSON.stringify({ version: 1, records: {}, ui: { tab } }), null)), null).ui.tab, tab);
  }
  for (const bad of ["last", "queue", "", 3, null, ["status"]]) assert.deepEqual(ui(bad), { collapsedWorlds: [], collapsedProjects: [] }, String(bad));
});

test("ui.statusView survives parse and serialize when it is state or project; anything else is dropped", () => {
  const ui = (statusView) => parseStore(JSON.stringify({ version: 1, records: {}, ui: { statusView } }), null).ui;
  for (const view of ["state", "project"]) {
    assert.deepEqual(ui(view), { collapsedWorlds: [], collapsedProjects: [], statusView: view });
    assert.equal(parseStore(serializeStore(parseStore(JSON.stringify({ version: 1, records: {}, ui: { statusView: view } }), null)), null).ui.statusView, view);
  }
  for (const bad of ["worlds", "", 3, null, ["project"]]) assert.deepEqual(ui(bad), { collapsedWorlds: [], collapsedProjects: [] }, String(bad));
});

test("ui.tab \"agents\" (the removed view) is read as status", () => {
  const ui = parseStore(JSON.stringify({ version: 1, records: {}, ui: { tab: "agents" } }), null).ui;
  assert.equal(ui.tab, "status");
});

test("relink into an existing record fills only what it lacks", () => {
  const store = { version: 1, records: {
    a: { ...REC, name: "Old", task: "AB-1", seenAt: 1 },
    b: { ...REC, name: "New", seenAt: 2 } } };
  const r = relink(store, "a", "b");
  assert.equal(r.records.b.name, "New"); assert.equal(r.records.b.task, "AB-1"); assert.equal(r.records.b.seenAt, 2);
  assert.equal(r.records.a, undefined);
});

test("records keep movedAt", () => {
  const s = parseStore(JSON.stringify({ version: 1, records: { a: { ...REC, movedAt: 4 }, b: { ...REC, movedAt: "x" } } }), null);
  assert.equal(s.records.a.movedAt, 4); assert.ok(!("movedAt" in s.records.b));
});

test("unpinAutoRecords drops projectId from auto records (made before ensureRecords stopped writing one: a guess, not the owner's move), keeps it when moved or without firstSeenAt", () => {
  const store = { version: 1, records: {
    auto: { ...REC, projectId: "patrons", agent: "claude", firstSeenAt: 7 },
    moved: { ...REC, projectId: "root", firstSeenAt: 7, movedAt: 9 },
    old: { ...REC, projectId: "backend" } }, ui: { collapsedWorlds: [], collapsedProjects: [] } };
  const out = unpinAutoRecords(store);
  assert.ok(!("projectId" in out.records.auto)); assert.equal(out.records.auto.firstSeenAt, 7);
  assert.equal(out.records.moved.projectId, "root"); assert.equal(out.records.old.projectId, "backend");
  assert.equal(store.records.auto.projectId, "patrons", "the input is not changed");
  assert.equal(unpinAutoRecords(out), out, "nothing to drop: the same store");
});

test("rename trims and sets the name; an empty name leaves the store as it is", () => {
  const store = { version: 1, records: { a: { ...REC, name: "Old", firstSeenAt: 3 } }, ui: { collapsedWorlds: [], collapsedProjects: [] } };
  const out = rename(store, "a", "  New name  ");
  assert.equal(out.records.a.name, "New name"); assert.equal(out.records.a.firstSeenAt, 3);
  assert.equal(store.records.a.name, "Old", "the input is not changed");
  assert.equal(rename(store, "a", ""), store); assert.equal(rename(store, "a", "   "), store);
  assert.equal(rename(store, "a", null), store);
  assert.equal(rename(store, "b", "Fresh").records.b.name, "Fresh", "a session without a record gets one");
  const merged = mergeSessions([FACTS], rename(EMPTY, "s1", "Мой"), {}, { config: CFG, exists: () => true });
  assert.equal(merged[0].name, "Мой");
});

test("moveTo sets projectId with movedAt, so unpinAutoRecords keeps it", () => {
  const store = { version: 1, records: { a: { ...REC, agent: "claude", firstSeenAt: 7 } }, ui: { collapsedWorlds: [], collapsedProjects: [] } };
  const out = moveTo(store, "a", "root", 50);
  assert.equal(out.records.a.projectId, "root"); assert.equal(out.records.a.movedAt, 50);
  assert.equal(unpinAutoRecords(out).records.a.projectId, "root");
  assert.equal(moveTo(store, "a", "", 50), store); assert.equal(moveTo(store, "a", null, 50), store);
  const merged = mergeSessions([{ ...FACTS, id: "a" }], out, {}, { config: CFG, exists: () => true });
  assert.equal(merged[0].projectId, "root"); assert.equal(merged[0].worldId, "fw");
});

const DAY = 86400000;
test("pruneRecords stamps live records and drops auto records (nothing the owner set) not live for 7 days; a record with no time is stamped, so it goes a week later, not at once", () => {
  const now = 100 * DAY;
  const store = { version: 1, records: {
    live: { ...REC, agent: "claude", firstSeenAt: 1 },
    stale: { ...REC, agent: "claude", firstSeenAt: now - 8 * DAY, seenAt: 5 },
    staleLive: { ...REC, firstSeenAt: 1, liveAt: now - 8 * DAY },
    recent: { ...REC, firstSeenAt: 1, liveAt: now - 6 * DAY },
    named: { ...REC, name: "Mine", firstSeenAt: 1 },
    tasked: { ...REC, task: "AB-1", firstSeenAt: 1 },
    moved: { ...REC, projectId: "root", movedAt: 2, firstSeenAt: 1 },
    bare: { ...REC } }, ui: { collapsedWorlds: ["sh"], collapsedProjects: [] } };
  const out = pruneRecords(store, ["live"], now);
  assert.deepEqual(Object.keys(out.records).sort(), ["bare", "live", "moved", "named", "recent", "tasked"]);
  assert.equal(out.records.live.liveAt, now);
  assert.equal(out.records.bare.liveAt, now, "a record with no time at all is stamped now");
  assert.equal(out.records.recent.liveAt, now - 6 * DAY);
  assert.deepEqual(out.ui, store.ui);
  assert.ok("stale" in store.records, "the input is not changed");
  assert.equal(pruneRecords(out, ["live"], now), out, "nothing to do: the same store");
  assert.equal(pruneRecords(out, ["live", "nope"], now), out, "a live id without a record is left to ensureRecords");
  const later = pruneRecords(out, [], now + 8 * DAY);
  assert.deepEqual(Object.keys(later.records).sort(), ["moved", "named", "tasked"]);
});

test("parseStore keeps liveAt", () => {
  const s = parseStore(JSON.stringify({ version: 1, records: { a: { ...REC, liveAt: 4 }, b: { ...REC, liveAt: "x" } } }), null);
  assert.equal(s.records.a.liveAt, 4); assert.ok(!("liveAt" in s.records.b));
});

test("why a session waits: a formal ask, then a permission, then a subagent", () => {
  const run = (facts, live) => mergeSessions([{ ...FACTS, ...facts }], { version: 1, records: {} }, { s1: { ...LIVE.s1, ...live } }, { config: CFG, exists: () => true })[0];
  const ask = run({ pendingAsk: true, askText: "Какую схему?", pendingTool: null }, { status: "blocked" });
  assert.equal(ask.waitingFor, "ask"); assert.equal(ask.question, "Какую схему?"); assert.equal(ask.command, null);
  const perm = run({ pendingTool: "git push origin x", lastAssistantText: "Пушу?" }, { status: "blocked" });
  assert.equal(perm.waitingFor, "permission"); assert.equal(perm.command, "git push origin x"); assert.equal(perm.question, null);
  assert.equal(run({}, { status: "blocked" }).command, null);
  const sub = run({ lastAssistantText: "Жду?" }, { status: "working", childBlocked: true });
  assert.equal(sub.state, "waiting"); assert.equal(sub.waitingFor, "subagent"); assert.equal(sub.question, null);
  const guess = run({ lastAssistantText: "Коммитить?" }, {});
  assert.equal(guess.waitingFor, null); assert.equal(guess.question, "Коммитить?");
  assert.equal(run({ pendingAsk: true, askText: null, lastAssistantText: "Выбери?" }, { status: "blocked" }).question, "Выбери?");
});
test("a done session's outcome is its reply's last paragraph", () => {
  const s = mergeSessions([{ ...FACTS, lastAssistantText: "Сделал всё.\n\nPR ready, CI green" }], { version: 1, records: {} }, LIVE, { config: CFG, exists: () => true })[0];
  assert.equal(s.state, "done"); assert.equal(s.outcome, "PR ready, CI green"); assert.equal(s.question, null);
  const idle = mergeSessions([FACTS], { version: 1, records: {} }, { s1: { ...LIVE.s1, status: "idle" } }, { config: CFG, exists: () => true })[0];
  assert.equal(idle.state, "idle"); assert.equal(idle.outcome, "Сделал.", "an idle session keeps what it said last");
  const working = mergeSessions([FACTS], { version: 1, records: {} }, { s1: { ...LIVE.s1, status: "working" } }, { config: CFG, exists: () => true })[0];
  assert.equal(working.outcome, null);
});

test("a renamed and moved session shows so in the tabs bar's share and the ⌘K rows", () => {
  let store = { version: 1, records: { a: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, firstSeenAt: 1 } } };
  store = moveTo(rename(store, "a", " Renamed "), "a", "patrons", 5);
  const facts = [{ id: "a", agent: "claude", cwd: "/tmp", title: "Log title", lastAt: 1 }];
  const sessions = mergeSessions(facts, store, { a: { status: "idle", tab: "tb1" } }, { config: CFG, exists: () => true });
  assert.equal(tabsShare(sessions, CFG, () => "#000").tb1.name, "Renamed");
  const row = sessionRows(sessions, [{ id: "a", address: "t1" }], CFG).find((r) => r.id === "a");
  assert.equal(row.name, "Renamed"); assert.equal(row.world, "Ashdown"); assert.equal(row.projectId, "patrons");
});

const VREC = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, firstSeenAt: 1 };

test("view survives parseStore/serializeStore; an unknown view is dropped", () => {
  const store = { version: 1, records: { a: { ...VREC, view: "chat" }, b: { ...VREC, view: "terminal" }, c: { ...VREC, view: "split" } },
    ui: { collapsedWorlds: [], collapsedProjects: [] } };
  const back = parseStore(serializeStore(store));
  assert.equal(back.records.a.view, "chat");
  assert.equal(back.records.b.view, "terminal");
  assert.equal("view" in back.records.c, false);
});

test("setView writes the view (terminal too); unknown or unchanged: the same store", () => {
  const store = { version: 1, records: { a: { ...VREC } } };
  const chat = setView(store, "a", "chat");
  assert.equal(chat.records.a.view, "chat");
  assert.equal(chat.records.a.firstSeenAt, 1);
  assert.equal(store.records.a.view, undefined, "not changed in place");
  assert.equal(setView(chat, "a", "chat"), chat);
  assert.equal(setView(chat, "a", "terminal").records.a.view, "terminal");
  assert.equal(setView(store, "a", "split"), store);
  assert.equal(setView(store, "a", null), store);
  assert.equal(setView(store, "", "chat"), store);
});

test("view moves with relink and stays through unpinAutoRecords", () => {
  const store = { version: 1, records: { a: { ...VREC, projectId: "root", view: "chat" } } };
  assert.equal(relink(store, "a", "b").records.b.view, "chat");
  const out = unpinAutoRecords(store);
  assert.equal(out.records.a.projectId, undefined);
  assert.equal(out.records.a.view, "chat");
});

test("sessions and the published rows carry the view, null without one (the default view then applies)", () => {
  const store = { version: 1, records: { a: { ...VREC, view: "chat" } } };
  const facts = [{ id: "a", agent: "claude", cwd: "/tmp", lastAt: 2 }, { id: "b", agent: "claude", cwd: "/tmp", lastAt: 1 }];
  const sessions = mergeSessions(facts, store, { a: { status: "idle", tab: "tb1" }, b: { status: "idle", tab: "tb2" } }, { config: CFG, exists: () => true });
  assert.equal(sessions.find((s) => s.id === "a").view, "chat");
  assert.equal(sessions.find((s) => s.id === "b").view, null);
  const rows = sessionRows(sessions, [{ id: "a", address: "t1" }, { id: "b", address: "t2" }], CFG);
  assert.equal(rows.find((r) => r.id === "a").view, "chat");
  assert.equal(rows.find((r) => r.id === "b").view, null);
});


test("shownAt: kept by the store, set by markShown, given to sessions (0 when never shown)", () => {
  const st = markShown({ version: 1, records: {} }, "s1", 500);
  assert.equal(st.records.s1.shownAt, 500);
  assert.equal(parseStore(serializeStore(st)).records.s1.shownAt, 500);
  assert.equal(mergeSessions([FACTS], st, {}, { config: CFG, exists: () => true })[0].shownAt, 500);
  assert.equal(mergeSessions([FACTS], { version: 1, records: {} }, {}, { config: CFG, exists: () => true })[0].shownAt, 0);
});

test("mergeSessions passes the log's activity through; none is null", () => {
  const activity = { key: "read", params: { name: "tree.js" } };
  const s = mergeSessions([{ ...FACTS, activity }], { version: 1, records: {} }, {}, { config: CFG, exists: () => true });
  assert.deepEqual(s[0].activity, activity);
  assert.equal(mergeSessions([FACTS], { version: 1, records: {} }, {}, { config: CFG, exists: () => true })[0].activity, null);
});

test("a record keeps idea and ideaAt through load and claim, and the session carries them", async () => {
  const { claimRecord } = await import("../lib/store.js");
  const claimed = claimRecord({ version: 1, records: {}, ui: EMPTY.ui }, "s1", { name: "N", idea: "i1" }, 9);
  assert.equal(claimed.records.s1.idea, "i1");
  assert.equal(claimed.records.s1.ideaAt, 9);
  const loaded = parseStore(serializeStore(claimed));
  assert.equal(loaded.records.s1.idea, "i1", "kept through a load");
  assert.equal(loaded.records.s1.ideaAt, 9);
  assert.equal(parseStore(serializeStore({ ...claimed, records: { s1: { ...claimed.records.s1, idea: 5, ideaAt: "x" } } })).records.s1.idea, undefined);
  assert.equal(parseStore(serializeStore({ ...claimed, records: { s1: { ...claimed.records.s1, ideaAt: "x" } } })).records.s1.ideaAt, undefined);
  assert.equal(claimRecord(claimed, "s1", { idea: "" }, 10).records.s1.idea, "i1", "an empty one changes nothing");
  assert.equal(claimRecord(claimed, "s1", { idea: "i".repeat(65) }, 10).records.s1.ideaAt, 9, "nor a too long one");
  const [s] = mergeSessions([FACTS], loaded, { s1: { tab: "t1", status: "working" } }, { config: CFG, exists: () => true });
  assert.equal(s.idea, "i1");
  assert.equal(s.ideaAt, 9);
  const [plain] = mergeSessions([FACTS], { version: 1, records: {} }, { s1: { tab: "t1", status: "working" } }, { config: CFG, exists: () => true });
  assert.equal(plain.idea, null);
  assert.equal(plain.ideaAt, 0);
});

test("a record keeps review through load and claim, and the session row carries it", async () => {
  const { claimRecord } = await import("../lib/store.js");
  const claimed = claimRecord({ version: 1, records: {}, ui: EMPTY.ui }, "s1", { name: "Review !1236", task: "AB-2038", projectId: "patrons",
    review: "gitlab:shop/svc!1236" }, 9);
  assert.equal(claimed.records.s1.review, "gitlab:shop/svc!1236");
  const loaded = parseStore(serializeStore(claimed));
  assert.equal(loaded.records.s1.review, "gitlab:shop/svc!1236", "kept through a load");
  assert.equal(parseStore(serializeStore({ ...claimed, records: { s1: { ...claimed.records.s1, review: 5 } } })).records.s1.review, undefined,
    "a non-string is dropped");
  assert.equal(claimRecord(claimed, "s1", { review: "" }, 10).records.s1.review, "gitlab:shop/svc!1236", "an empty one changes nothing");
  assert.equal(claimRecord(claimed, "s1", { review: "r".repeat(201) }, 10).records.s1.review, "gitlab:shop/svc!1236", "nor a too long one");
  assert.equal(parseStore(serializeStore({ ...claimed, records: { s1: { ...claimed.records.s1, review: "r".repeat(201) } } })).records.s1.review,
    undefined, "a too long one is dropped on load");
  const [s] = mergeSessions([FACTS], loaded, { s1: { tab: "t1", status: "working" } }, { config: CFG, exists: () => true });
  assert.equal(s.review, "gitlab:shop/svc!1236");
  const row = sessionRows([s], [{ id: "s1", address: "t1" }], CFG)[0];
  assert.equal(row.review, "gitlab:shop/svc!1236");
  const [plain] = mergeSessions([FACTS], { version: 1, records: {} }, { s1: { tab: "t1", status: "working" } }, { config: CFG, exists: () => true });
  assert.equal(plain.review, null);
  assert.ok(!("review" in sessionRows([plain], [], CFG)[0]), "a row without a review has no such field");
});

test("pin and unpin: pinnedAt on the record, kept through a save, on the session", async () => {
  const { pin, unpin } = await import("../lib/store.js");
  const pinned = pin(EMPTY, "s1", 77);
  assert.equal(pinned.records.s1.pinnedAt, 77);
  assert.equal(parseStore(serializeStore(pinned)).records.s1.pinnedAt, 77);
  assert.equal(mergeSessions([FACTS], pinned, {}, { config: CFG, exists: () => true })[0].pinnedAt, 77);
  assert.equal(mergeSessions([FACTS], unpin(pinned, "s1"), {}, { config: CFG, exists: () => true })[0].pinnedAt, 0);
  assert.equal(mergeSessions([FACTS], EMPTY, {}, { config: CFG, exists: () => true })[0].pinnedAt, 0);
});

test("markUnread then markRead", () => {
  let s = markSeen(parseStore(""), "a", 5);
  s = markUnread(s, "a", 10);
  assert.equal(isUnread(s.records.a), true);
  assert.equal(parseStore(JSON.stringify(s)).records.a.unreadAt, 10);
  s = markRead(s, "a", 20);
  assert.equal(isUnread(s.records.a), false);
  assert.equal(s.records.a.seenAt, 20);
  assert.equal(s.records.a.unreadAt, 0);
});

test("a session keeps the whole last reply as said and the person's last message time as turnAt; neither is published to other mods", () => {
  const long = `${"Первый абзац ответа без вопроса, ".repeat(6)}конец.\n\n${"Второй абзац с вопросом в конце, ".repeat(4)}берём?`;
  const live = { s1: { status: "idle", tab: "t1" } };
  const [s] = mergeSessions([{ ...FACTS, lastAssistantText: long }], { version: 1, records: {} }, live, { config: CFG, exists: () => true, now: 200 });
  assert.equal(s.said, long);
  assert.equal(s.turnAt, 50);
  assert.ok(s.question.length <= 120);
  const [bare] = mergeSessions([{ ...FACTS, lastUserAt: undefined }], { version: 1, records: {} }, {}, { config: CFG, exists: () => true });
  assert.equal(bare.turnAt, 0);
  const [row] = sessionRows([s], [], CFG);
  assert.ok(!("said" in row) && !("turnAt" in row));
});
