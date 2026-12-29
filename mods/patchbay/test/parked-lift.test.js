import { test } from "node:test";
import assert from "node:assert/strict";
import { park, liftParked, isParkedRecord } from "../lib/parked-store.js";
import { mergeSessions } from "../lib/session-merge.js";

const BASE = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
const store = (extra) => ({ version: 1, records: { s1: { ...BASE, ...extra } }, ui: {} });
const parkedStore = () => park(store({}), "s1", "ждём ревью", 1000);
const tick = (s, state, userAt = 0) => liftParked(s, [{ id: "s1", state }], new Map([["s1", userAt]]));

test("work alone never lifts a block, however often the session rests and works again: it may be another session's message", () => {
  let s = parkedStore();
  for (const state of ["working", "idle", "working", "waiting", "working"]) s = tick(s, state);
  assert.equal(s.records.s1.parkedAt, 1000);
});

test("a message from the owner after the block lifts it at once", () => {
  const s = tick(parkedStore(), "working", 2000);
  assert.equal(isParkedRecord(s.records.s1), false);
});

test("a message from before the block does not lift it", () => {
  const s = tick(parkedStore(), "working", 1000);
  assert.equal(isParkedRecord(s.records.s1), true);
});

test("a block of a session that is not live is left untouched", () => {
  const s = parkedStore();
  assert.equal(liftParked(s, [], new Map()), s);
  assert.equal(liftParked(s, [{ id: "other", state: "working" }], new Map([["other", 9999]])), s);
});

test("nothing to change returns the same store object", () => {
  const plain = store({});
  assert.equal(tick(plain, "working", 5000), plain);
  const s = parkedStore();
  for (const state of ["working", "idle"]) assert.equal(tick(s, state), s);
});

const env = { config: { worlds: [], sidebar: {} }, exists: () => true, now: 5000 };

test("mergeSessions hands out the block and the notes", () => {
  const record = { ...BASE, parkedAt: 1000, parkedReason: "ждём ревью", notes: [{ at: 2, text: "позвонить" }] };
  const [s] = mergeSessions([{ id: "s1", lastAt: 10 }], { records: { s1: record } }, {}, env);
  assert.deepEqual(s.parked, { at: 1000, reason: "ждём ревью" });
  assert.deepEqual(s.notes, [{ at: 2, text: "позвонить" }]);
});

test("without the fields a session is not parked and has no notes", () => {
  const [s] = mergeSessions([{ id: "s1", lastAt: 10 }], { records: { s1: BASE } }, {}, env);
  assert.equal(s.parked, null);
  assert.deepEqual(s.notes, []);
  const [bare] = mergeSessions([{ id: "s2", lastAt: 10 }], { records: {} }, {}, env);
  assert.equal(bare.parked, null);
  assert.deepEqual(bare.notes, []);
});
