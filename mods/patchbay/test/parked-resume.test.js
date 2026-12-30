import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { parseStore, relink, serializeStore } from "../lib/store.js";
import { park, addNote, snapParked, liftParked, moveParked, isParkedRecord } from "../lib/parked-store.js";
import { closedCards, boardCards } from "../lib/parked.js";
import { t } from "../lib/i18n.js";

const { default: Patchbay } = await import("../main.js");
const { tasksSessionsMethods } = await import("../roles/tasks-sessions.js");
const { PARK_REQ, HISTORY_START, PENDING } = await import("../roles/shared.js");

const NOW = Date.UTC(2026, 10, 18, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const CONV = "0a1b2c3d-2222-4222-8333-444455556666";
const OTHER = "0a1b2c3d-7032-4d36-a548-3c8eb2032c3d";
const BARE = "t-w1_t9-4242";
const CONFIG = parseConfig(JSON.stringify({ language: "en", defaultAgent: "claude",
  worlds: [{ id: "w1", name: "W", hue: 10, projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h");
const FOLDERS = new Set(["/h/p1"]);
const live = (over = {}) => ({ id: CONV, name: "Отчёт", projectId: "p1", worldId: "w1", task: "AB-7", agent: "claude",
  cwd: "/h/p1", branch: "ab-7", said: "Готово.", state: "idle", ...over });

function closedStore(over = {}) {
  let store = addNote(park({ version: 1, records: {} }, CONV, "ждём ревью", NOW - 60000), CONV, "написал Алисе", NOW - 50000);
  store = snapParked(store, [live(over)], new Map([[CONV, CONV]]), NOW - 40000);
  return liftParked(store, [live(over)], new Map([[CONV, 0]]));
}

beforeEach(() => {
  resetHost({ home: "/h" });
  H.exec = (command, args) => ({ code: command === "test" && FOLDERS.has(args[1]) ? 0 : 1, stdout: "", stderr: "" });
});

function sidebar(store, sessions = []) {
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store,
    live: [], knownKeys: new Set(), logs: new Map(), published: {}, dirty: false, saving: false, boot: NOW - 1000, parkReqAt: 0 });
  v.sessions = () => sessions;
  v.publish = () => {};
  v.flush = () => {};
  const spawned = [];
  const cx = { notify() {}, spawn: (f) => { const p = f(cx); spawned.push(p); return p; } };
  const ask = async (at = NOW) => { v.parkRequest({ at, id: CONV, kind: "resume" }, cx); await Promise.all(spawned); };
  return { v, ask };
}

test("Open on a closed card asks the sidebar to reopen the session by its record id and closes the Tasks window", () => {
  H.props = { overlay: "ov-tasks" };
  const h = tasksSessionsMethods.tasksSessionsHandlers.call(Object.assign(Object.create(Patchbay.prototype), { tw: { sessionsExpanded: new Set() } }));
  h.sessionResume({ id: CONV, closed: true, resumable: true, gone: false });
  assert.deepEqual(H.shared[PARK_REQ], { at: NOW, id: CONV, kind: "resume" });
  assert.deepEqual(H.closed, ["ov-tasks"]);
});

test("a card that cannot be reopened (gone) or is not closed sends nothing", () => {
  H.props = { overlay: "ov-tasks" };
  const h = tasksSessionsMethods.tasksSessionsHandlers.call(Object.assign(Object.create(Patchbay.prototype), { tw: { sessionsExpanded: new Set() } }));
  h.sessionResume({ id: CONV, closed: true, resumable: false, gone: true });
  h.sessionResume({ id: CONV, closed: false });
  assert.deepEqual([H.shared[PARK_REQ] ?? null, H.closed], [null, []]);
});

test("the sidebar builds the resume request from the snapshot: agent, conversation, folder, name, task, project and parkedFrom", async () => {
  const { ask } = sidebar(closedStore());
  await ask();
  assert.deepEqual(H.shared[HISTORY_START], { at: NOW, kind: "resume", agent: "claude", id: CONV, cwd: "/h/p1",
    name: "Отчёт", task: "AB-7", projectId: "p1", parkedFrom: CONV, flags: ["--permission-mode", "manual"] });
});

test("asking to reopen changes no record; the session coming back live keeps the block, reason and notes", async () => {
  const store = closedStore();
  const { v, ask } = sidebar(store);
  await ask();
  assert.equal(v.store, store);
  const r = liftParked(store, [live({ state: "working" })], new Map([[CONV, NOW - 70000]])).records[CONV];
  assert.deepEqual([r.parkedAt, r.parkedReason, r.notes.map((n) => n.text)], [NOW - 60000, "ждём ревью", ["написал Алисе"]]);
});

test("the folder is gone: the owner is told the folder is gone, nothing is started, the record is untouched", async () => {
  const store = closedStore({ cwd: "/h/vanished" });
  const { v, ask } = sidebar(store);
  await ask();
  assert.equal(H.shared[HISTORY_START] ?? null, null);
  assert.equal(v.store, store);
  assert.deepEqual(H.notified.map((n) => [n.title, n.level]), [[t("en", "history.noFolder"), "warning"]]);
});

test("a second click while the first is in flight starts no second agent; a live or unresumable session starts none", async () => {
  const { ask } = sidebar(closedStore());
  await ask();
  H.shared[HISTORY_START] = null;
  await ask(NOW + 1);
  assert.equal(H.shared[HISTORY_START], null, "the same record is not reopened twice");
  await sidebar(closedStore(), [{ id: CONV }]).ask(NOW + 2);
  assert.equal(H.shared[HISTORY_START], null, "a live session is opened, not reopened");
  const bare = closedStore();
  bare.records[CONV].parkedSnap.conv = null;
  await sidebar(bare).ask(NOW + 3);
  assert.equal(H.shared[HISTORY_START], null);
});

test("once the session is live again the mark is dropped: closed again, it can be reopened again", async () => {
  const { v, ask } = sidebar(closedStore());
  await ask();
  v.forgetResumed([CONV]);
  H.shared[HISTORY_START] = null;
  await ask(NOW + 1);
  assert.equal(H.shared[HISTORY_START].parkedFrom, CONV);
});

test("the keys copy's resume carries parkedFrom into the pending entry the sidebar claims", async () => {
  H.programs = [{ key: "claude", name: "Claude Code", run: ["claude"] }];
  H.spaces = [{ id: "s-p1", name: "p1", tabs: [] }];
  H.focused = { space: "s-p1" };
  H.shared[HISTORY_START] = { at: NOW, kind: "resume", agent: "claude", id: CONV, cwd: "/h/p1", name: "Отчёт", task: "AB-7", projectId: "p1", parkedFrom: CONV };
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: CONFIG, historyStartAt: 0 });
  const spawned = [];
  v.historyStartTick({ spawn: (f) => spawned.push(f()) });
  await Promise.all(spawned);
  assert.equal(H.shared[PENDING][0].parkedFrom, CONV);
});

const cardsOf = (store, sessions) => boardCards(store, sessions, CONFIG);

function claimed(store, sessionId) {
  H.shared[PENDING] = [{ at: NOW, tab: "t9", cwd: "/h/p1", name: "Отчёт", task: "AB-7", projectId: "p1", parkedFrom: CONV }];
  const v = { store, live: [{ id: sessionId, agent: "claude", tab: "t9", space: "s", cwd: "/h/p1" }], dirty: false, flush() {} };
  Patchbay.prototype.claimPending.call(v);
  return v.store;
}

test("closed, then reopened as a bare terminal, then resolved: exactly one card with the reason at every step", () => {
  const reason = (cards) => cards.map((c) => [c.id, c.closed, c.parked?.reason]);
  let store = closedStore();
  assert.deepEqual(reason(cardsOf(store, [])), [[CONV, true, "ждём ревью"]]);
  store = claimed(store, BARE);
  assert.deepEqual(reason(cardsOf(store, [live({ id: BARE, bare: true })])), [[CONV, true, "ждём ревью"]]);
  store = relink(store, BARE, CONV);
  const parked = { at: store.records[CONV].parkedAt, reason: store.records[CONV].parkedReason };
  assert.deepEqual(reason(cardsOf(store, [live({ parked })])), [[CONV, false, "ждём ревью"]]);
});

test("claimed while still a bare terminal: the block stays on the record and the board shows exactly its one closed card", () => {
  const store = claimed(closedStore(), BARE);
  assert.equal(isParkedRecord(store.records[CONV]), true);
  assert.equal(isParkedRecord(store.records[BARE]), false);
  const sessions = [live({ id: BARE, bare: true })];
  assert.deepEqual(cardsOf(store, sessions).map((c) => [c.id, c.closed]), [[CONV, true]]);
});

test("same id after the agent is found: the record simply comes back live, one live card, no closed card, still blocked", () => {
  const store = relink(claimed(closedStore(), BARE), BARE, CONV);
  const sessions = [live({ parked: { at: store.records[CONV].parkedAt, reason: store.records[CONV].parkedReason } })];
  assert.deepEqual(cardsOf(store, sessions).map((c) => [c.id, c.closed]), [[CONV, false]]);
  assert.equal(isParkedRecord(store.records[CONV]), true);
  assert.deepEqual(store.records[CONV].notes.map((n) => n.text), ["написал Алисе"]);
});

test("a claim under the record's own id moves nothing", () => {
  const store = closedStore();
  assert.equal(moveParked(store, CONV, CONV), store);
  const back = claimed(store, CONV);
  assert.equal(isParkedRecord(back.records[CONV]), true);
});

test("claimed under a different real id: the block, reason and notes move to it, the old record is gone, one card", () => {
  const store = claimed(closedStore(), OTHER);
  assert.equal(Object.hasOwn(store.records, CONV), false);
  const r = store.records[OTHER];
  assert.deepEqual([r.parkedAt, r.parkedReason, r.notes.map((n) => n.text), r.name], [NOW - 60000, "ждём ревью", ["написал Алисе"], "Отчёт"]);
  const sessions = [live({ id: OTHER, parked: { at: r.parkedAt, reason: r.parkedReason } })];
  assert.deepEqual(cardsOf(store, sessions).map((c) => [c.id, c.closed]), [[OTHER, false]]);
});

test("claimed bare, then the id resolves to a different real id: one live card under it, still blocked, no old record", () => {
  let store = claimed(closedStore(), BARE);
  assert.equal(store.records[BARE].parkedFrom, CONV);
  const view = { store, addressIds: new Map([["t9", { id: BARE, agent: "claude" }]]), dirty: false, flush() {} };
  Patchbay.prototype.followIds.call(view, [{ address: "t9", id: OTHER, agent: "claude" }]);
  store = view.store;
  assert.equal(Object.hasOwn(store.records, CONV), false);
  assert.equal("parkedFrom" in store.records[OTHER], false);
  const r = store.records[OTHER];
  assert.deepEqual([isParkedRecord(r), r.notes.map((n) => n.text)], [true, ["написал Алисе"]]);
  assert.deepEqual(cardsOf(store, [live({ id: OTHER, parked: { at: r.parkedAt, reason: r.parkedReason } })]).map((c) => [c.id, c.closed]), [[OTHER, false]]);
});

test("claimed bare, then the id resolves to the record's own id: the mark is cleared, nothing moves", () => {
  const view = { store: claimed(closedStore(), BARE), addressIds: new Map([["t9", { id: BARE, agent: "claude" }]]), dirty: false, flush() {} };
  Patchbay.prototype.followIds.call(view, [{ address: "t9", id: CONV, agent: "claude" }]);
  assert.equal("parkedFrom" in view.store.records[CONV], false);
  assert.equal(isParkedRecord(view.store.records[CONV]), true);
});

test("the bare tab closed before its id resolves: the mark goes with it, the closed card is still there and can be reopened", async () => {
  const view = { store: claimed(closedStore(), BARE), dirty: false, flush() {} };
  Patchbay.prototype.dropBare.call(view, []);
  assert.equal(Object.hasOwn(view.store.records, BARE), false);
  const [card] = closedCards(view.store, [], CONFIG);
  assert.deepEqual([card.id, card.resumable], [CONV, true]);
  const { v, ask } = sidebar(view.store);
  await ask();
  assert.equal(H.shared[HISTORY_START].parkedFrom, CONV);
  v.resuming.set("gone-id", NOW - 60000);
  H.shared[HISTORY_START] = null;
  mock.timers.tick(31000);
  await ask(Date.now());
  assert.equal(H.shared[HISTORY_START].parkedFrom, CONV, "after the hold the same card can be reopened again");
  assert.equal(v.resuming.has("gone-id"), false, "expired marks are pruned on each request");
  mock.timers.setTime(NOW);
});

test("a closed card names its agent from the snapshot, the way a live card shows its program", () => {
  assert.deepEqual(closedCards(closedStore(), [], CONFIG)[0].program, { key: "claude", name: "Claude", icon: null });
  assert.equal(closedCards(closedStore({ agent: null }), [], CONFIG)[0].program, null);
});

test("a snapshot History could not resume (unknown agent) is not resumable and sends nothing", async () => {
  const store = closedStore({ agent: "aider" });
  assert.equal(closedCards(store, [], CONFIG)[0].resumable, false);
  await sidebar(store).ask();
  assert.equal(H.shared[HISTORY_START] ?? null, null);
});

test("a working session's snapshot fills its empty fields at once, but keeps its last reply and name until it rests", () => {
  let store = park({ version: 1, records: {} }, CONV, "", NOW - 60000);
  store = snapParked(store, [live({ cwd: null, said: "был ответ" })], new Map([[CONV, null]]), NOW - 50000);
  store = snapParked(store, [live({ state: "working", name: "Другое", said: "пишу" })], new Map([[CONV, CONV]]), NOW - 40000);
  const snap = store.records[CONV].parkedSnap;
  assert.deepEqual([snap.conv, snap.cwd, snap.said, snap.name], [CONV, "/h/p1", "был ответ", "Отчёт"]);
  assert.equal(closedCards(store, [], CONFIG)[0].resumable, true);
});

test("every id a session had is kept with it, so what was meant for the old one finds the new one", () => {
  const view = { store: claimed(closedStore(), BARE), addressIds: new Map([["t9", { id: BARE, agent: "claude" }]]), dirty: false, flush() {} };
  Patchbay.prototype.followIds.call(view, [{ address: "t9", id: OTHER, agent: "claude" }]);
  const saved = parseStore(serializeStore(view.store)).records[OTHER];
  assert.ok(saved.formerIds.includes(CONV) && saved.formerIds.includes(BARE));
  assert.ok(claimed(closedStore(), OTHER).records[OTHER].formerIds.includes(CONV));
});
