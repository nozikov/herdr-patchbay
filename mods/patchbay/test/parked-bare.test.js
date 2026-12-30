import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { park, unpark, addNote, snapParked, isParkedRecord } from "../lib/parked-store.js";
import { boardCards, closedCards, resumeRequestOf } from "../lib/parked.js";

const { default: Patchbay } = await import("../main.js");
const { PENDING } = await import("../roles/shared.js");
const { sessionIdSure } = await import("../io.js");

const NOW = Date.UTC(2026, 10, 19, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "w1", name: "W", hue: 10, projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h");
const OLD = "t-t7-1111";
const NEW = "t-t9-2222";
const CONV = "ses_abc123";
const agentRow = (id, address, pid, over = {}) => ({ id, address, pid, agent: "opencode", bare: true, tab: address, space: "s", cwd: "/h/p1", ...over });
const session = (id, over = {}) => ({ id, bare: true, name: "Опрос", projectId: "p1", worldId: "w1", agent: "opencode", cwd: "/h/p1", state: "idle", ...over });
const term = (address, argv) => ({ address, foreground: { pid: 1, argv, cwd: "/h/p1" }, cwd: "/h/p1" });

beforeEach(() => {
  resetHost({ home: "/h" });
  H.exec = () => ({ code: 1, stdout: "", stderr: "" });
});

function sidebar(store, live, sessions) {
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store, live, knownKeys: new Set(),
    logs: new Map(), dirty: false, saving: false, boot: NOW - 1000, parkReqAt: 0, pidsOk: false });
  v.sessions = () => sessions;
  v.publish = () => {};
  v.flush = async () => {};
  v.snapshot = () => v.live;
  v.followIds = () => {};
  v.dropBare = () => {};
  return v;
}
const cx = { notify() {}, spawn: (f) => f() };
const settle = () => new Promise((r) => setImmediate(r));

function closedOld({ conv = null, agent = "opencode" } = {}) {
  let store = addNote(park({ version: 1, records: {} }, OLD, "ждём ответ", NOW - 60000), OLD, "спросил", NOW - 50000);
  store = snapParked(store, [session(OLD, { agent })], new Map([[OLD, conv]]), NOW - 40000);
  return store;
}

test("blocking a bare session applies the block at once and writes its conversation id when the lookup answers", async () => {
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  const v = sidebar({ version: 1, records: {} }, [agentRow(OLD, "t7", 1111)], [session(OLD)]);
  v.parkRequest({ at: NOW, id: OLD, kind: "park", reason: "ждём ответ" }, cx);
  assert.equal(isParkedRecord(v.store.records[OLD]), true, "the block is there before the lookup answers");
  assert.equal(v.store.records[OLD].parkedSnap?.conv ?? null, null);
  await settle();
  assert.equal(v.store.records[OLD].parkedSnap.conv, CONV);
  const [card] = closedCards(v.store, [], CONFIG);
  assert.equal(card.resumable, true);
  assert.deepEqual(resumeRequestOf(OLD, v.store.records[OLD]), { kind: "resume", agent: "opencode", id: CONV, cwd: "/h/p1", name: "Опрос",
    task: null, projectId: "p1", parkedFrom: OLD, flags: [] });
});

test("a lookup that finds nothing leaves the card not reopenable; the next refresh at rest tries once more, never twice", async () => {
  H.terminals = [term("t7", ["opencode"])];
  const v = sidebar(closedOld(), [agentRow(OLD, "t7", 1111)], [session(OLD)]);
  v.parkRequest({ at: NOW, id: OLD, kind: "note", text: "x" }, cx);
  await v.keepRecords();
  await settle();
  assert.equal(closedCards(v.store, [], CONFIG)[0].resumable, false);
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  await v.keepRecords();
  await settle();
  assert.equal(v.store.records[OLD].parkedSnap.conv, null, "tried once already this run");
  const fresh = sidebar(closedOld(), [agentRow(OLD, "t7", 1111)], [session(OLD)]);
  await fresh.keepRecords();
  await settle();
  assert.equal(fresh.store.records[OLD].parkedSnap.conv, CONV, "a blocked session without an id gets one try at rest");
});

test("no retry while the session works", async () => {
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  const v = sidebar(closedOld(), [agentRow(OLD, "t7", 1111)], [session(OLD, { state: "working" })]);
  await v.keepRecords();
  await settle();
  assert.equal(v.store.records[OLD].parkedSnap.conv, null);
});

function reopenClaim(store) {
  H.spaces = [{ id: "s", tabs: [{ id: "t9" }] }];
  H.shared[PENDING] = [{ at: NOW, tab: "t9", cwd: "/h/p1", name: "Опрос", task: null, projectId: "p1", parkedFrom: OLD }];
  const v = { store, live: [agentRow(NEW, "t9", 2222, { agent: "nosuchagent" })], dirty: false, flush() {} };
  Patchbay.prototype.claimPending.call(v);
  return v.store;
}

test("an agent whose id never resolves by itself: the reopened bare terminal takes the block at once, one live card, old record gone, the snapshot carried", () => {
  const store = reopenClaim(closedOld({ conv: CONV, agent: "nosuchagent" }));
  assert.equal(Object.hasOwn(store.records, OLD), false);
  const r = store.records[NEW];
  assert.deepEqual([isParkedRecord(r), r.parkedReason, r.notes.map((n) => n.text), r.parkedSnap.conv, "parkedFrom" in r],
    [true, "ждём ответ", ["спросил"], CONV, false]);
  const cards = boardCards(store, [session(NEW, { parked: { at: r.parkedAt, reason: r.parkedReason } })], CONFIG);
  assert.deepEqual(cards.map((c) => [c.id, c.closed, c.parked?.reason]), [[NEW, false, "ждём ответ"]]);
  const closedAgain = snapParked(store, [session(NEW)], new Map([[NEW, null]]), NOW);
  const [card] = boardCards(closedAgain, [], CONFIG);
  assert.deepEqual([card.id, card.closed, card.resumable], [NEW, true, true], "closed again, it can be reopened again");
  assert.equal(resumeRequestOf(NEW, closedAgain.records[NEW]).id, CONV);
});

test("an agent whose id resolves by itself still waits for it: the bare claim only marks where the block comes from", () => {
  H.spaces = [{ id: "s", tabs: [{ id: "t9" }] }];
  H.shared[PENDING] = [{ at: NOW, tab: "t9", cwd: "/h/p1", parkedFrom: OLD }];
  const v = { store: closedOld({ conv: CONV }), live: [{ ...agentRow(NEW, "t9", 2222), agent: "claude" }], dirty: false, flush() {} };
  Patchbay.prototype.claimPending.call(v);
  assert.equal(v.store.records[NEW].parkedFrom, OLD);
  assert.equal(isParkedRecord(v.store.records[OLD]), true);
});

test("a session with a known conversation id is never looked up", () => {
  const ID = "0a1b2c3d-2222-4222-8333-444455556666";
  H.terminals = [term("t1", ["opencode", "--session", CONV])];
  const v = sidebar({ version: 1, records: {} }, [{ ...agentRow(ID, "t1", 5), bare: false }], []);
  assert.equal(v.lookupParkedConv(ID), null);
  assert.equal(v.convPending.size, 0);
});

const B_START = Date.UTC(2026, 10, 19, 10, 5);
const row = (id, at) => ({ id, directory: "/h/p1", updated: at });
function hostWith(rows) {
  H.exec = (command, args) => {
    if (command === "env") return { code: 0, stdout: "Thu Nov 19 10:05:00 2026\n", stderr: "" };
    if (command === "sqlite3" && args[3].includes("sqlite_master")) return { code: 0, stdout: '[{"name":"session"}]', stderr: "" };
    if (command === "sqlite3") return { code: 0, stdout: JSON.stringify(rows), stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
}

test("for a block an id is stored only when it is certain: another conversation active in the folder meanwhile gives none", async () => {
  H.terminals = [term("t7", ["opencode"])];
  hostWith([row("ses_B", B_START + 60000), row("ses_A", B_START + 25 * 60000)]);
  assert.equal(await sessionIdSure(agentRow(OLD, "t7", 1111)), null, "tab A's later chat must not be taken for B's");
  hostWith([row("ses_B", B_START + 60000), row("ses_old", B_START - 60000)]);
  assert.equal(await sessionIdSure(agentRow(OLD, "t7", 1111)), "ses_B", "exactly one conversation since this process started");
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  hostWith([row("ses_B", B_START + 60000), row("ses_A", B_START + 25 * 60000)]);
  assert.equal(await sessionIdSure(agentRow(OLD, "t7", 1111)), CONV, "the terminal's own command line wins");
});

function lookupHeld(store, sessions = [session(OLD)]) {
  let answer;
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  const v = sidebar(store, [agentRow(OLD, "t7", 1111)], sessions);
  let saves = 0;
  v.flush = async () => { saves++; };
  v.parkRequest({ at: NOW, id: OLD, kind: "park", reason: "ждём ответ" }, cx);
  return { v, saves: () => saves, answer: () => { answer = settle(); return answer; } };
}

test("unblocked before the lookup answers: nothing is written and the block does not come back", async () => {
  const { v, answer } = lookupHeld({ version: 1, records: {} });
  v.store = unpark(v.store, OLD);
  await answer();
  assert.equal(isParkedRecord(v.store.records[OLD]), false);
  assert.equal(v.store.records[OLD].parkedSnap, undefined);
});

test("closed or moved before the answer: a moved record does not come back; the answer lands on the store as it is then, with one save", async () => {
  const { v, answer, saves } = lookupHeld({ version: 1, records: {} });
  v.store = { ...v.store, records: {} };
  await answer();
  assert.equal(Object.hasOwn(v.store.records, OLD), false);
  const held = lookupHeld({ version: 1, records: {} });
  const before = held.saves();
  held.v.store = addNote(held.v.store, OLD, "другая запись", NOW);
  await held.answer();
  assert.deepEqual([held.v.store.records[OLD].parkedSnap.conv, held.v.store.records[OLD].notes.map((n) => n.text)], [CONV, ["другая запись"]]);
  assert.equal(held.saves() - before, 1);
  assert.equal(saves() >= 1, true);
});

test("a stored conversation is never replaced and never looked up again", async () => {
  const v = sidebar(closedOld({ conv: "ses_kept" }), [agentRow(OLD, "t7", 1111)], [session(OLD)]);
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  assert.equal(v.lookupParkedConv(OLD), null);
  v.keepParkedConv(OLD, CONV);
  assert.equal(v.store.records[OLD].parkedSnap.conv, "ses_kept");
});

test("the single retry comes on a later rest, not on the rest the block was set in", async () => {
  H.terminals = [term("t7", ["opencode"])];
  const resting = sidebar({ version: 1, records: {} }, [agentRow(OLD, "t7", 1111)], [session(OLD)]);
  resting.parkRequest({ at: NOW, id: OLD, kind: "park", reason: "" }, cx);
  await settle();
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  await resting.keepRecords();
  await settle();
  assert.equal(resting.store.records[OLD].parkedSnap?.conv ?? null, null, "the same rest");
  H.terminals = [term("t7", ["opencode"])];
  const sessions = [session(OLD, { state: "working" })];
  const working = sidebar({ version: 1, records: {} }, [agentRow(OLD, "t7", 1111)], sessions);
  working.parkRequest({ at: NOW, id: OLD, kind: "park", reason: "" }, cx);
  await settle();
  H.terminals = [term("t7", ["opencode", "--session", CONV])];
  sessions[0] = session(OLD);
  await working.keepRecords();
  await settle();
  assert.equal(working.store.records[OLD].parkedSnap.conv, CONV, "a later rest");
  working.store = { ...working.store, records: { ...working.store.records, [OLD]: { ...working.store.records[OLD], parkedSnap: { ...working.store.records[OLD].parkedSnap, conv: null } } } };
  sessions[0] = session(OLD);
  await working.keepRecords();
  await settle();
  assert.equal(working.store.records[OLD].parkedSnap.conv, null, "only one retry");
});

test("a claim by a terminal of another agent moves nothing: the closed card stays", () => {
  H.spaces = [{ id: "s", tabs: [{ id: "t9" }] }];
  H.shared[PENDING] = [{ at: NOW, tab: "t9", cwd: "/h/p1", parkedFrom: OLD }];
  const v = { store: closedOld({ conv: CONV }), live: [{ ...agentRow(NEW, "t9", 2222), agent: "pi" }], dirty: false, flush() {} };
  Patchbay.prototype.claimPending.call(v);
  assert.equal(isParkedRecord(v.store.records[OLD]), true);
  assert.equal(isParkedRecord(v.store.records[NEW]), false);
});

test("keepRecords claims the new terminal before anything is published: the board never shows the closed card beside its unblocked self", async () => {
  const v = sidebar(closedOld({ conv: CONV, agent: "nosuchagent" }), [], []);
  H.spaces = [{ id: "s", tabs: [{ id: "t9" }] }];
  H.shared[PENDING] = [{ at: NOW, tab: "t9", cwd: "/h/p1", parkedFrom: OLD }];
  v.live = [agentRow(NEW, "t9", 2222, { agent: "nosuchagent" })];
  v.sessions = () => [session(NEW)];
  await v.keepRecords();
  const r = v.store.records[NEW];
  const cards = boardCards(v.store, [session(NEW, { parked: { at: r.parkedAt, reason: r.parkedReason } })], CONFIG);
  assert.deepEqual(cards.map((c) => [c.id, c.closed]), [[NEW, false]]);
});
