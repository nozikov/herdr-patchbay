import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { pruneRecords, parseStore, serializeStore } from "../lib/store.js";
import { park, unpark, addNote, snapParked } from "../lib/parked-store.js";
import { closedCards, buildSessionsBoard, SAID_MAX } from "../lib/parked.js";
const { recordMethods } = await import("../roles/records.js");
const { liveMethods } = await import("../roles/live.js");

const DAY = 86400000;
const CONV = "0a1b2c3d-2222-4222-8333-444455556666";
const CFG = { worlds: [{ id: "w1", hue: 10, projects: [{ id: "p1", name: "Proj", folder: "/h/p1", repos: [], worktreeRoots: [] }] }] };
const live = (over = {}) => ({ id: CONV, name: "Отчёт", projectId: "p1", worldId: "w1", task: "AB-7", agent: "claude",
  cwd: "/h/p1", branch: "ab-7", said: "Готово.", state: "idle", ...over });
const convs = (id = CONV, conv = CONV) => new Map([[id, conv]]);
const parked = () => addNote(park({ version: 1, records: {} }, CONV, "ждём ревью", 1000), CONV, "написал Алисе", 1100);
const snapped = (over = {}, conv = CONV) => snapParked(parked(), [live(over)], convs(CONV, conv), 2000);

test("a live blocked session gets a snapshot of what its card and its reopening need", () => {
  assert.deepEqual(snapped().records[CONV].parkedSnap, { name: "Отчёт", projectId: "p1", worldId: "w1", task: "AB-7", agent: "claude",
    cwd: "/h/p1", branch: "ab-7", conv: CONV, said: "Готово.", at: 2000 });
});

test("a session without a block gets no snapshot", () => {
  const store = { version: 1, records: { [CONV]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 } } };
  assert.equal(snapParked(store, [live()], convs(), 2000), store);
});

test("the snapshot is the same store while nothing in it changed, and a new one with a fresh time after a rename", () => {
  const first = snapped();
  assert.equal(snapParked(first, [live()], convs(), 3000), first);
  const renamed = snapParked(first, [live({ name: "Новое имя" })], convs(), 3000);
  assert.notEqual(renamed, first);
  assert.equal(renamed.records[CONV].parkedSnap.name, "Новое имя");
  assert.equal(renamed.records[CONV].parkedSnap.at, 3000);
});

test("the snapshot keeps the last reply cut to SAID_MAX code points", () => {
  const said = snapped({ said: "я".repeat(SAID_MAX + 10) }).records[CONV].parkedSnap.said;
  assert.equal(Array.from(said).length, SAID_MAX);
  assert.ok(said.endsWith("…"));
});

test("a closed blocked session is a card in others with its reason, notes and the snapshot's project", () => {
  const cards = closedCards(snapped(), new Set(), CFG);
  assert.equal(cards.length, 1);
  const c = cards[0];
  assert.deepEqual({ id: c.id, closed: c.closed, state: c.state, tab: c.tab, column: c.column, name: c.name, project: c.project, hue: c.hue,
    worldId: c.worldId, task: c.task, since: c.since, branch: c.branch, said: c.said, resumable: c.resumable, gone: c.gone },
  { id: CONV, closed: true, state: "closed", tab: null, column: "others", name: "Отчёт", project: "Proj", hue: 10,
    worldId: "w1", task: "AB-7", since: 1000, branch: "ab-7", said: "Готово.", resumable: true, gone: false });
  assert.deepEqual(c.parked, { at: 1000, reason: "ждём ревью" });
  assert.deepEqual(c.notes.map((n) => n.text), ["написал Алисе"]);
  const others = buildSessionsBoard(cards).columns.find((x) => x.id === "others");
  assert.deepEqual(others.cards.map((x) => x.id), [CONV]);
});

test("a session that is still live is never also a closed card", () => {
  assert.deepEqual(closedCards(snapped(), new Set([CONV]), CFG), []);
});

test("a snapshot without the conversation id cannot be reopened", () => {
  const c = closedCards(snapped({}, null), new Set(), CFG)[0];
  assert.deepEqual([c.resumable, c.gone], [false, true]);
  const noDir = closedCards(snapped({ cwd: null }), new Set(), CFG)[0];
  assert.deepEqual([noDir.resumable, noDir.gone], [false, true]);
});

test("a project deleted from the settings falls back like a live session without a project", () => {
  const c = closedCards(snapped({ projectId: "gone", worldId: "gone-world", cwd: "/elsewhere" }), new Set(), CFG)[0];
  assert.deepEqual([c.project, c.hue, c.worldId], [null, null, "other"]);
});

test("a blocked coordinator closed keeps its world and its plate, never «Другое»: its record wins over a snapshot without a project", () => {
  const cfg = { worlds: [{ id: "fw", name: "Eastley", hue: 250 }] };
  const store = { version: 1, records: { [CONV]: { coordinates: "fw", parkedAt: 1000, parkedReason: "ждём", notes: [],
    parkedSnap: { name: "Координатор", projectId: null, worldId: null, task: null, agent: "claude", cwd: "/Users/a/.herdr/coordinators/fw", branch: null, conv: CONV, said: null, at: 2000 } } } };
  const c = closedCards(store, [], cfg)[0];
  assert.deepEqual([c.worldId, c.project, c.hue], ["fw", "Eastley", 250]);
});

test("removing the block of a closed session takes its card off the board", () => {
  const store = unpark(snapped(), CONV);
  assert.equal(Object.hasOwn(store.records[CONV], "parkedSnap"), false);
  assert.deepEqual(closedCards(store, new Set(), CFG), []);
});

test("a closed session without a block is never published, even with a stray snapshot", () => {
  const store = snapped();
  const bare = { ...store, records: { [CONV]: { ...store.records[CONV], parkedAt: 0 } } };
  assert.deepEqual(closedCards(bare, new Set(), CFG), []);
});

test("a closed blocked record is not pruned, even thirty days later", () => {
  const store = snapped();
  const later = pruneRecords(store, [], 2000 + 30 * DAY);
  assert.ok(later.records[CONV]?.parkedSnap);
  assert.equal(closedCards(later, new Set(), CFG).length, 1);
});

test("the snapshot survives a save and a load; a malformed one is dropped, not thrown on", () => {
  const roundTrip = (record) => parseStore(serializeStore({ version: 1, records: { s1: record } })).records.s1;
  const record = snapped().records[CONV];
  assert.deepEqual(roundTrip(record).parkedSnap, record.parkedSnap);
  for (const junk of [7, "x", null, [], { ...record.parkedSnap, at: "now" }, { ...record.parkedSnap, name: 5 }, { ...record.parkedSnap, notes: 1, conv: {} }]) {
    const got = roundTrip({ ...record, parkedSnap: junk });
    assert.equal(Object.hasOwn(got, "parkedSnap"), false, JSON.stringify(junk));
    assert.equal(got.parkedAt, 1000);
  }
});

function keeper(store, sessions) {
  const view = { ...recordMethods, store, logs: new Map(), pidsOk: false, prunedAt: 0, dirty: false, saving: false,
    snapshot: () => sessions.map((s) => ({ id: s.id })), followIds() {}, dropBare() {}, claimPending() {}, retryParkedConvs() {}, sessions: () => sessions };
  view.flush = async () => { view.dirty = false; };
  return view;
}

test("keepRecords snapshots a live blocked session with its session id as the conversation", async () => {
  const view = keeper(parked(), [live({ turnAt: 0 })]);
  await view.keepRecords();
  assert.equal(view.store.records[CONV].parkedSnap.conv, CONV);
  assert.equal(view.store.records[CONV].parkedSnap.name, "Отчёт");
});

test("keepRecords gives no snapshot to a session whose block it just lifted, and the old snapshot goes", async () => {
  const view = keeper(snapped(), [live({ turnAt: 5000 })]);
  await view.keepRecords();
  assert.equal(view.store.records[CONV].parkedAt, 1000, "a turn that is not the owner's lifts nothing");
  view.logs.set(CONV, { facts: { ownChatAt: 5000 } });
  await view.keepRecords();
  assert.equal(view.store.records[CONV].parkedAt, 0);
  assert.equal(Object.hasOwn(view.store.records[CONV], "parkedSnap"), false);
});

test("the sidebar publishes the closed blocked cards after the live ones on the Sessions board, never twice for one id", async () => {
  const { H } = await import("./stubs/ui.mjs");
  const { default: Patchbay } = await import("../main.js");
  const { SESSIONS_BOARD } = await import("../roles/shared.js");
  const config = { theme: "dark", density: "normal", language: "en", worlds: CFG.worlds };
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config, boot: 1, live: [], published: {},
    knownKeys: new Set(), store: snapped(), sessions: () => [] });
  v.publish();
  assert.deepEqual(H.shared[SESSIONS_BOARD].cards.map((c) => [c.id, c.closed]), [[CONV, true]]);
  v.sessions = () => [live()];
  v.publish();
  assert.deepEqual(H.shared[SESSIONS_BOARD].cards.map((c) => [c.id, c.closed]), [[CONV, false]]);
});

const STUB = { name: "zsh — tab", task: null, branch: null, said: null };

test("a session whose log is not read yet leaves a good snapshot as it is: no null over a value, no fallback name over a name", () => {
  const first = snapped();
  assert.equal(snapParked(first, [live(STUB)], convs(), 3000, { readIds: new Set() }), first);
  const read = snapParked(first, [live(STUB)], convs(), 3000, { readIds: new Set([CONV]) });
  assert.deepEqual([read.records[CONV].parkedSnap.name, read.records[CONV].parkedSnap.said, read.records[CONV].parkedSnap.branch],
    ["zsh — tab", "Готово.", "ab-7"], "a read log's own title is a name, nulls still keep the old values");
});

test("the owner's own name is never a fallback, and a session without a snapshot gets one from whatever is known", () => {
  const owned = { ...snapped(), records: { [CONV]: { ...snapped().records[CONV], name: "Своё" } } };
  assert.equal(snapParked(owned, [live({ name: "Своё" })], convs(), 3000, { readIds: new Set() }).records[CONV].parkedSnap.name, "Своё");
  const fresh = snapParked(parked(), [live(STUB)], convs(), 2000, { readIds: new Set() }).records[CONV].parkedSnap;
  assert.deepEqual([fresh.name, fresh.said, fresh.cwd], ["zsh — tab", null, "/h/p1"]);
});

test("a working session's snapshot waits until it rests; its first snapshot is taken at once", () => {
  const first = snapped();
  assert.equal(snapParked(first, [live({ state: "working", said: "ещё пишу" })], convs(), 3000), first);
  const rested = snapParked(first, [live({ said: "ещё пишу" })], convs(), 4000);
  assert.equal(rested.records[CONV].parkedSnap.said, "ещё пишу");
  const working = snapParked(parked(), [live({ state: "working" })], convs(), 2000);
  assert.equal(working.records[CONV].parkedSnap.at, 2000);
});

const BARE = "t-w1_t2-4242";
const dropGone = (store) => {
  const view = { store, dirty: false, flush() {} };
  liveMethods.dropBare.call(view, []);
  return view.store;
};

test("a blocked bare session closed keeps its record and shows a gone card with its reason and notes", () => {
  let store = addNote(park({ version: 1, records: {} }, BARE, "ждём доступ", 1000), BARE, "спросил админа", 1100);
  store = snapParked(store, [live({ id: BARE, bare: true })], new Map([[BARE, null]]), 2000);
  assert.equal(store.records[BARE].parkedSnap.conv, null);
  store = dropGone(store);
  const c = closedCards(store, [], CFG)[0];
  assert.deepEqual([c.id, c.name, c.parked.reason, c.notes.map((n) => n.text), c.resumable, c.gone],
    [BARE, "Отчёт", "ждём доступ", ["спросил админа"], false, true]);
  store = dropGone(unpark(store, BARE));
  assert.equal(Object.hasOwn(store.records, BARE), false);
  assert.deepEqual(closedCards(store, [], CFG), []);
});

test("a bare record without a block is still dropped when its terminal is gone", () => {
  const store = { version: 1, records: { [BARE]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 } } };
  assert.equal(Object.hasOwn(dropGone(store).records, BARE), false);
});

test("a blocked record without a snapshot is a minimal gone card from what the record holds", () => {
  const store = park({ version: 1, records: { [CONV]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, projectId: "p1" } } }, CONV, "ждём", 1000);
  const c = closedCards(store, [], CFG)[0];
  assert.deepEqual([c.name, c.project, c.worldId, c.parked.reason, c.column, c.resumable, c.gone], ["Untitled", "Proj", "w1", "ждём", "others", false, true]);
  const named = { ...store, records: { [CONV]: { ...store.records[CONV], name: "Своё" } } };
  assert.equal(closedCards(named, [], CFG)[0].name, "Своё");
});
