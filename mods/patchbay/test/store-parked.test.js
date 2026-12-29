import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStore, serializeStore, archive, pruneRecords } from "../lib/store.js";
import { park, unpark, addNote, isParkedRecord, PARK_LIMITS } from "../lib/parked-store.js";

const EMPTY = { version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [] } };
const BASE = { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 };
const DAY = 86400000;
const roundTrip = (record) => parseStore(serializeStore({ version: 1, records: { s1: record } })).records.s1;

test("the record keeps the block, its reason and notes through a save and a load", () => {
  const notes = [{ at: 5, text: "ждём ответа" }];
  const got = roundTrip({ ...BASE, parkedAt: 10, parkedReason: "ждём ревью", notes });
  assert.equal(got.parkedAt, 10);
  assert.equal(got.parkedReason, "ждём ревью");
  assert.deepEqual(got.notes, notes);
});

test("junk in the new fields is dropped on load", () => {
  const got = roundTrip({ ...BASE, parkedAt: "x", parkedReason: 7, notes: "no" });
  assert.equal(got.parkedAt, undefined);
  assert.equal(got.parkedReason, undefined);
  assert.equal(got.notes, undefined);
  const mixed = roundTrip({ ...BASE, notes: [{ at: 1, text: "ok" }, { at: 2 }, { at: 3, text: "" }, { at: "z", text: "t" }, "s", null] });
  assert.deepEqual(mixed.notes, [{ at: 1, text: "ok" }]);
});

test("a record without the fields is not parked", () => {
  assert.equal(isParkedRecord(BASE), false);
  assert.equal(isParkedRecord(undefined), false);
  assert.equal(isParkedRecord({ ...BASE, parkedAt: 0 }), false);
  assert.equal(isParkedRecord({ ...BASE, parkedAt: 3 }), true);
});

test("park then unpark leaves no block and the same notes", () => {
  let store = addNote({ version: 1, records: { s1: { ...BASE } } }, "s1", "заметка", 4);
  store = park(store, "s1", "жду", 9);
  assert.equal(store.records.s1.parkedAt, 9);
  assert.equal(store.records.s1.parkedReason, "жду");
  assert.equal(isParkedRecord(store.records.s1), true);
  store = unpark({ ...store, records: { s1: { ...store.records.s1, parkedSnap: { a: 1 } } } }, "s1");
  const r = store.records.s1;
  assert.equal(isParkedRecord(r), false);
  assert.equal(r.parkedAt, 0);
  assert.equal(r.parkedReason, "");
  assert.equal(Object.hasOwn(r, "parkedSnap"), false);
  assert.deepEqual(r.notes, [{ at: 4, text: "заметка" }]);
});

test("park creates a missing record and replaces reason and time on a parked one", () => {
  let store = park(EMPTY, "n1", "первая", 1);
  assert.equal(store.records.n1.position, "tab");
  assert.equal(store.records.n1.parkedAt, 1);
  store = park(store, "n1", "вторая", 2);
  assert.equal(store.records.n1.parkedAt, 2);
  assert.equal(store.records.n1.parkedReason, "вторая");
});

test("a long reason is cut to the limit", () => {
  const store = park(EMPTY, "s1", "я".repeat(600), 1);
  assert.equal(PARK_LIMITS.reason, 500);
  assert.equal(store.records.s1.parkedReason.length, 500);
});

test("a blank note changes nothing and a long note is cut", () => {
  const store = { version: 1, records: { s1: { ...BASE } } };
  assert.equal(addNote(store, "s1", "   ", 1), store);
  assert.equal(addNote(store, "s1", undefined, 1), store);
  const long = addNote(store, "s1", `  ${"x".repeat(2500)}  `, 1);
  assert.equal(long.records.s1.notes[0].text.length, PARK_LIMITS.note);
});

test("the 101st note pushes out the first", () => {
  let store = { version: 1, records: { s1: { ...BASE } } };
  for (let i = 1; i <= 101; i++) store = addNote(store, "s1", `n${i}`, i);
  const notes = store.records.s1.notes;
  assert.equal(PARK_LIMITS.notes, 100);
  assert.equal(notes.length, 100);
  assert.equal(notes[0].text, "n2");
  assert.equal(notes.at(-1).text, "n101");
});

test("archive drops the block and keeps the notes", () => {
  const store = { version: 1, records: { s1: { ...BASE, parkedAt: 5, parkedReason: "r", parkedSnap: { a: 1 }, notes: [{ at: 1, text: "k" }] } } };
  const r = archive(store, "s1", 100).records.s1;
  assert.equal(r.archived, true);
  assert.equal(isParkedRecord(r), false);
  assert.equal(r.parkedReason, "");
  assert.equal(Object.hasOwn(r, "parkedSnap"), false);
  assert.equal(r.notes.length, 1);
});

test("pruning keeps a parked record and a record with notes whatever their age", () => {
  const old = 1000;
  const now = old + 30 * DAY;
  const records = {
    parked: { ...BASE, firstSeenAt: old, parkedAt: 5 },
    noted: { ...BASE, firstSeenAt: old, notes: [{ at: 1, text: "k" }] },
    plain: { ...BASE, firstSeenAt: old, parkedAt: 0, notes: [] },
  };
  const kept = pruneRecords({ version: 1, records }, [], now).records;
  assert.ok(kept.parked);
  assert.ok(kept.noted);
  assert.equal(kept.plain, undefined);
});
