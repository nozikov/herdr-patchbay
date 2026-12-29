import { test } from "node:test";
import assert from "node:assert/strict";
import { leave, holdFor } from "../lib/shown.js";

const storeWith = (record) => ({ records: { a: record } });

test("leaving reads the session", () => {
  const next = leave(storeWith({ seenAt: 0 }), { id: "a", openedAt: 10 }, 20);
  assert.equal(next.records.a.seenAt, 20);
  assert.equal(next.records.a.unreadAt, 0);
});

test("a mark made while open survives the leave", () => {
  const store = storeWith({ unreadAt: 15 });
  assert.equal(leave(store, { id: "a", openedAt: 10 }, 20), store);
});

test("a mark made before opening is read by the leave", () => {
  const next = leave(storeWith({ unreadAt: 5, seenAt: 0 }), { id: "a", openedAt: 10 }, 20);
  assert.equal(next.records.a.seenAt, 20);
  assert.equal(next.records.a.unreadAt, 0);
});

test("a session to decide or done is held in its group", () => {
  assert.deepEqual(holdFor("a", "waiting", 5), { id: "a", group: "waiting", openedAt: 5 });
  assert.equal(holdFor("a", "done", 5).group, "done");
});

test("a working, free or sleeping session is not held", () => {
  assert.deepEqual(holdFor("a", "working", 5), { id: "a", group: null, openedAt: 5 });
  assert.equal(holdFor("a", "idle", 5).group, null);
  assert.equal(holdFor("a", "sleeping", 5).group, null);
  assert.equal(holdFor("a", undefined, 5).group, null);
});

test("leaving a session with no record writes none", () => {
  const store = { records: {} };
  assert.equal(leave(store, { id: "gone", openedAt: 10 }, 20), store);
  assert.equal(leave({}, { id: "gone", openedAt: 10 }, 20).records, undefined);
});
