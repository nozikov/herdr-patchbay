import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { parkItem } from "../lib/menu.js";
import { park, isParkedRecord, snapParked } from "../lib/parked-store.js";
import { leftAsleep } from "../lib/asleep-store.js";
import { closedCards, resumeRequestOf } from "../lib/parked.js";

const { default: Patchbay } = await import("../main.js");
const { PARK_ASK_WIDTH } = await import("../ui/park-ask.js");
const { OWNER_ASKS, PARK_REQ } = await import("../roles/shared.js");

const NOW = Date.UTC(2026, 10, 18, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const CONFIG = parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "W", projects: [{ id: "a", name: "A", folder: "/h/a" }] }] }), "/h");
const PARKED = park({ version: 1, records: {} }, "s1", "Жду ответ", NOW - 60000);

beforeEach(() => resetHost({ home: "/h" }));

function owner(store, sessions = []) {
  const calls = [];
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store,
    live: [], knownKeys: new Set(), logs: new Map(), published: {}, dirty: false, saving: false, boot: NOW - 1000 });
  v.sessions = () => sessions;
  for (const name of ["publish", "flush"]) v[name] = () => { calls.push(name); };
  const cx = { notify() { calls.push("notify"); }, spawn(f) { return f(cx); } };
  return { v, calls, cx };
}
const firstGroup = (v) => { v.menu({ id: "s1", projectId: "a" }); return H.opened[0].props.items.slice(0, 4); };

test("parkItem: park for a session without a block, unpark for a parked one", () => {
  assert.equal(parkItem(undefined), "park");
  assert.equal(parkItem({ parkedAt: 0 }), "park");
  assert.equal(parkItem(PARKED.records.s1), "unpark");
});

test("menu: the first group is pin, the unread mark and park; a parked session shows unpark in its place", () => {
  assert.deepEqual(firstGroup(owner({ version: 1, records: {} }).v), ["pin", "markUnread", "priority", "park"]);
  H.opened.length = 0;
  assert.deepEqual(firstGroup(owner(PARKED).v), ["pin", "markUnread", "priority", "unpark"]);
  H.opened.length = 0;
  const working = owner(PARKED, [{ id: "s1", name: "S", state: "working" }]).v;
  assert.deepEqual(firstGroup(working), ["pin", "priority", "unpark", "-"], "no unread mark while working");
});

test("menuAct unpark: lifts the block at once, publishes and saves, and opens no window", () => {
  const { v, calls, cx } = owner(PARKED);
  v.menuAct({ name: "unpark", id: "s1" }, cx);
  assert.equal(isParkedRecord(v.store.records.s1), false);
  assert.equal(v.dirty, true);
  assert.deepEqual(calls, ["publish", "notify", "flush"]);
  assert.deepEqual(H.opened, []);
});

test("menuAct park: opens the reason window for the session and changes nothing yet", () => {
  const store = { version: 1, records: {} };
  const { v, calls, cx } = owner(store, [{ id: "s1", name: "Афиша", state: "idle", program: "claude", projectId: "a" }]);
  v.menuAct({ name: "park", id: "s1" }, cx);
  assert.equal(v.store, store);
  assert.deepEqual(calls, []);
  assert.equal(H.opened.length, 1);
  const spec = H.opened[0];
  assert.equal(spec.kind, "popup");
  assert.equal(spec.width, PARK_ASK_WIDTH);
  assert.deepEqual(spec.props, { role: "park", session: { id: "s1", name: "Афиша", state: "idle", program: "claude" },
    lang: CONFIG.language, dark: true, density: CONFIG.density });
  v.menuAct({ name: "park", id: "gone" }, cx);
  assert.equal(H.opened.length, 1, "no window for a session that is not there");
});

test("parkRequest: the same request read twice parks once, its parkedAt stays", () => {
  const { v, calls, cx } = owner({ version: 1, records: {} });
  const req = { at: NOW, id: "s1", kind: "park", reason: "Жду ответ" };
  v.parkRequest(req, cx);
  assert.equal(v.store.records.s1.parkedAt, NOW);
  assert.equal(v.store.records.s1.parkedReason, "Жду ответ");
  mock.timers.tick(5000);
  v.parkRequest(req, cx);
  assert.equal(v.store.records.s1.parkedAt, NOW);
  assert.deepEqual(calls, ["publish", "notify", "flush"]);
});

test("parkRequest: unpark lifts, note adds a note, both through one request each", () => {
  const { v, cx } = owner(PARKED);
  v.parkRequest({ at: Date.now(), id: "s1", kind: "note", text: "Написал Алисе" }, cx);
  assert.deepEqual(v.store.records.s1.notes.map((n) => n.text), ["Написал Алисе"]);
  mock.timers.tick(1);
  v.parkRequest({ at: Date.now(), id: "s1", kind: "unpark" }, cx);
  assert.equal(isParkedRecord(v.store.records.s1), false);
  assert.equal(v.store.records.s1.notes.length, 1);
});

test("parkRequest: a closed blocked session with no live session takes a note by its card's id, and unpark takes its card off the board", () => {
  const closed = snapParked(PARKED, [{ id: "s1", name: "S", cwd: "/h/a", projectId: "a", worldId: "w" }], new Map([["s1", "s1"]]), NOW);
  const { v, cx } = owner(closed, []);
  v.parkRequest({ at: Date.now(), id: "s1", kind: "note", text: "Жду Алису" }, cx);
  assert.deepEqual(closedCards(v.store, [], CONFIG)[0].notes.map((n) => n.text), ["Жду Алису"]);
  mock.timers.tick(1);
  v.parkRequest({ at: Date.now(), id: "s1", kind: "unpark" }, cx);
  assert.equal(Object.hasOwn(v.store.records.s1, "parkedSnap"), false);
  assert.deepEqual(closedCards(v.store, [], CONFIG), []);
});

test("parkRequest: a note request read twice adds one note; an empty note changes nothing and saves nothing", () => {
  const { v, calls, cx } = owner(PARKED);
  const req = { at: Date.now(), id: "s1", kind: "note", text: "Пинганул ещё раз" };
  v.parkRequest(req, cx);
  v.parkRequest(req, cx);
  assert.deepEqual(v.store.records.s1.notes.map((n) => n.text), ["Пинганул ещё раз"]);
  assert.deepEqual(calls, ["publish", "notify", "flush"]);
  const before = v.store;
  mock.timers.tick(1);
  v.parkRequest({ at: Date.now(), id: "s1", kind: "note", text: "   " }, cx);
  assert.equal(v.store, before);
  assert.deepEqual(calls, ["publish", "notify", "flush"], "no second save");
});

test("park window: Escape stops there, so the key does not reach anything below", () => {
  resetHost({ props: { role: "park", overlay: "ovP", session: { id: "s1", name: "S", state: "idle" }, lang: "ru" } });
  const v = new Patchbay();
  let stopped = 0;
  const cx = { notify() {}, spawn() {}, stop_propagation() { stopped++; }, timer: { every() {}, after: (_ms, f) => f() } };
  v.init({}, cx);
  v.parkKeys({ keystroke: "a" }, cx);
  assert.equal(stopped, 0);
  v.parkKeys({ keystroke: "escape" }, cx);
  assert.deepEqual([H.closed, stopped], [["ovP"], 1]);
});

test("parkRequest: an unknown kind, an id that is not a string, or a request from before this panel's boot change nothing", () => {
  const store = { version: 1, records: {} };
  for (const req of [{ at: Date.now() + 1, id: "s1", kind: "drop" }, { at: Date.now() + 2, id: 7, kind: "park" },
    { at: Date.now() + 3, kind: "park" }, { at: NOW - 5000, id: "s1", kind: "park" }, { id: "s1", kind: "park" }, null]) {
    const { v, calls, cx } = owner(store);
    v.parkRequest(req, cx);
    assert.equal(v.store, store, JSON.stringify(req));
    assert.deepEqual(calls, []);
  }
});

test("sidebar: a park request already in shared state when the panel starts is not applied; a later one is", () => {
  const start = Date.now();
  H.shared[PARK_REQ] = { at: start + 10, id: "old", kind: "park", reason: "" };
  H.props = { role: "sidebar" };
  const cx = { spawn() {}, timer: { every() {}, after() {} }, notify() {} };
  const v = new Patchbay();
  v.init({}, cx);
  Object.assign(v, { loaded: true, store: { version: 1, records: {} }, publish() {}, flush: async () => {} });
  v.parkRequest(H.shared[PARK_REQ], cx);
  assert.deepEqual(v.store.records, {});
  v.parkRequest({ at: start + 20, id: "s1", kind: "park", reason: "Жду ответ" }, cx);
  assert.equal(v.store.records.s1.parkedReason, "Жду ответ");
});

test("a closed session with an open question to it is left asleep when its block is lifted: the held answer has where to go", () => {
  const CONV = "0a1b2c3d-3333-4222-8333-444455556663", session = { id: CONV, name: "Topic", agent: "claude", cwd: "/h/a", projectId: "a", worldId: "w" };
  const FLAGS = ["--permission-mode", "plan"];
  const blocked = snapParked(park({ version: 1, records: { [CONV]: { talk: true } } }, CONV, "Wait", NOW), [session], new Map([[CONV, CONV]]), NOW, { flagsOf: () => FLAGS });
  const lifted = (ask, sessions = []) => {
    H.shared[OWNER_ASKS] = { worlds: { w: [ask] } };
    const { v, cx } = owner(blocked, sessions);
    mock.timers.tick(1);
    v.parkRequest({ at: Date.now(), id: CONV, kind: "unpark" }, cx);
    return v.store.records[CONV];
  };
  const own = { id: "q1", text: "A?", to: "session", session: { id: CONV, name: "Topic", address: "t5" } };
  const record = lifted(own), req = resumeRequestOf(CONV, record);
  assert.equal(isParkedRecord(record), false);
  assert.deepEqual([req.id, req.cwd, req.name, req.flags], [CONV, "/h/a", "Topic", FLAGS]);
  const launchedWide = { ...blocked, records: { [CONV]: { ...blocked.records[CONV], seatFlags: ["--dangerously-skip-permissions", "--model", "haiku"], parkedSnap: { ...blocked.records[CONV].parkedSnap, flags: undefined } } } };
  assert.deepEqual(resumeRequestOf(CONV, leftAsleep(launchedWide, CONV, NOW).records[CONV]).flags, ["--permission-mode", "manual", "--model", "haiku"], "the mode is not known, so manual");
  const unknown = { ...launchedWide, records: { [CONV]: { ...launchedWide.records[CONV], seatFlags: undefined } } };
  assert.deepEqual(resumeRequestOf(CONV, unknown.records[CONV]).flags, ["--permission-mode", "manual"], "nothing is known: manual, not what the settings give");
  assert.deepEqual(resumeRequestOf(CONV, leftAsleep(unknown, CONV, NOW).records[CONV]).flags, ["--permission-mode", "manual"]);
  assert.equal(resumeRequestOf(CONV, lifted({ ...own, to: undefined })), null, "the coordinator gets that answer");
  assert.equal(resumeRequestOf(CONV, lifted(own, [session])), null, "a live one stays live");
});
