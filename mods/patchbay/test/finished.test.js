import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { noteFinished, workingIds } from "../lib/finished.js";
import { sessionState } from "../lib/state.js";
import { parseStore, serializeStore } from "../lib/store.js";
const { recordMethods } = await import("../roles/records.js");

const store = { version: 1, records: { a: { position: "tab", archived: false, seenAt: 5, dismissedAt: 0 } } };
const S = (id, state, blocking = false) => ({ id, state, blocking });

test("a session Patchbay saw working and now sees stopped is stamped finished, whatever agent it is and whatever word Herdr shows for it", () => {
  const was = workingIds([S("a", "working"), S("b", "idle")]);
  for (const state of ["done", "idle", "seen", "waiting"]) {
    assert.equal(noteFinished(store, [S("a", state)], was, 100).records.a.finishedAt, 100, state);
  }
});

test("still working, waiting on a permission, a gone process, or never seen working is not a finish", () => {
  const was = workingIds([S("a", "working")]);
  for (const s of [S("a", "working"), S("a", "waiting", true), S("a", "sleeping"), S("a", "lost")]) {
    assert.equal(noteFinished(store, [s], was, 100), store, `${s.state} ${s.blocking}`);
  }
  assert.equal(noteFinished(store, [S("a", "done")], new Set(), 100), store);
});

test("finishedAt survives a save and a load", () => {
  const saved = serializeStore(noteFinished(store, [S("a", "idle")], new Set(["a"]), 100));
  assert.equal(parseStore(saved).records.a.finishedAt, 100);
});

const base = { live: "idle", pendingAsk: false, lastAssistantText: "Сделал.", lastAssistantAt: 100, lastUserAt: 50, seenAt: 0, dismissedAt: 0, logExists: true };
const st = (o) => sessionState({ ...base, ...o }).state;

test("a finish after the person last left the session is done even after Herdr turned its done into idle because the pane was on some screen; leaving it reads it", () => {
  assert.equal(st({ live: "idle", seenAt: 90, finishedAt: 120 }), "done");
  assert.equal(st({ live: "idle", seenAt: 130, finishedAt: 120 }), "idle");
  assert.equal(st({ live: "idle", seenAt: 90 }), "idle");
});

test("keepRecords stamps the finish between two passes: working on one, stopped on the next", async () => {
  const sessions = [{ id: "a", state: "working", blocking: false }];
  const view = { ...recordMethods, store, logs: new Map(), pidsOk: false, prunedAt: 0, dirty: false, saving: false,
    snapshot: () => [{ id: "a" }], followIds() {}, dropBare() {}, claimPending() {}, retryParkedConvs() {}, sessions: () => sessions };
  view.flush = async () => { view.dirty = false; };
  await view.keepRecords();
  assert.equal(view.store.records.a.finishedAt, undefined);
  sessions[0] = { id: "a", state: "idle", blocking: false };
  await view.keepRecords();
  assert.equal(typeof view.store.records.a.finishedAt, "number");
});
