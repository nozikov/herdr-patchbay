import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { liveSessions } from "../lib/live.js";
import { claimRecord, parseStore, relink, serializeStore } from "../lib/store.js";
import { coordinatedWorld, coordinatorFolder } from "../lib/coordinator.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", folder: "/Users/a/w/backend" }] },
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "fw", name: "fw", folder: "/Users/a/w/fw" }] },
] }), HOME);
const CLAUDE = { key: "claude", name: "Claude", icon: "icons/claude.svg" };
const A = (over) => ({
  address: "t1", id: "s1", agent: "claude", status: "idle", children: [], cwd: "/Users/a/.herdr/coordinators/fw",
  spaceName: "Eastley coordinator", tabName: "Coordinator", program: CLAUDE, ...over,
});
const rec = (over) => ({ version: 1, records: { s1: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, ...over } } });
const one = (live, store) => liveSessions([live], {}, store, { config: CFG, exists: () => true, now: 1 })[0];

test("a session whose record coordinates a world belongs to that world without a project, so it never lands under a project or in «Другое»", () => {
  const s = one(A({ cwd: "/Users/a/w/backend" }), rec({ coordinates: "fw", projectId: "backend" }));
  assert.deepEqual([s.coordinates, s.worldId, s.projectId], ["fw", "fw", null]);
});

test("a coordinator's program is marked whatever agent runs it, so every view draws the coordinator glyph", () => {
  assert.deepEqual(one(A(), rec({ coordinates: "fw" })).program, { ...CLAUDE, coordinator: true });
  const codex = { key: "codex", name: "Codex", icon: "icons/codex.svg" };
  assert.deepEqual(one(A({ agent: "codex", program: codex }), rec({ coordinates: "fw" })).program, { ...codex, coordinator: true });
  const plain = one(A({ cwd: "/Users/a/w/backend", spaceName: "backend" }), rec({}));
  assert.equal(Object.hasOwn(plain, "coordinates"), false);
  assert.equal(plain.program, CLAUDE);
  assert.equal(Object.hasOwn(CLAUDE, "coordinator"), false);
});

test("a conversation resumed in a coordinator folder without a record is still that world's coordinator", () => {
  const s = one(A({ cwd: "/Users/a/.herdr/coordinators/fw/notes" }), { version: 1, records: {} });
  assert.deepEqual([s.coordinates, s.worldId, s.projectId], ["fw", "fw", null]);
});

test("the folder of a world that is gone, or a look-alike folder, makes no coordinator", () => {
  for (const cwd of ["/Users/a/.herdr/coordinators/gone", "/Users/a/.herdr/coordinators-old/fw", "/Users/a/.herdr/coordinators/fw-old", "/Users/a/not.herdr/coordinators/fw", null]) {
    assert.equal(coordinatedWorld(CFG, null, cwd), null);
  }
  assert.equal(coordinatedWorld(CFG, { coordinates: "gone" }, "/x"), null);
  assert.equal(coordinatorFolder("/Users/a/", "fw"), "/Users/a/.herdr/coordinators/fw");
  assert.equal(coordinatorFolder("/Users/a///", "fw"), "/Users/a/.herdr/coordinators/fw");
});

test("a valid recorded world wins over the folder, and a removed recorded world falls back to the folder", () => {
  assert.equal(coordinatedWorld(CFG, { coordinates: "sh" }, "/Users/a/.herdr/coordinators/fw"), "sh");
  assert.equal(coordinatedWorld(CFG, { coordinates: "gone" }, "/Users/a/.herdr/coordinators/fw"), "fw");
});

test("a space named like a project does not pull a coordinator into that project: its world wins over the space", () => {
  const s = one(A({ spaceName: "fw" }), rec({ coordinates: "fw" }));
  assert.deepEqual([s.worldId, s.projectId], ["fw", null]);
});

test("claimRecord keeps the coordinated world, so a coordinator Patchbay started is known from its first claim", () => {
  assert.equal(claimRecord({ version: 1, records: {} }, "s1", { name: "Координатор", coordinates: "fw" }, 5).records.s1.coordinates, "fw");
  for (const coordinates of [5, "", null]) {
    const claimed = claimRecord({ version: 1, records: {} }, "s1", { coordinates }, 5);
    assert.equal(Object.hasOwn(claimed.records.s1, "coordinates"), false);
  }
});

test("a saved coordinator record keeps its world when the store is loaded again", () => {
  const saved = parseStore(serializeStore(rec({ coordinates: "fw" })));
  assert.equal(saved.records.s1.coordinates, "fw");
});

test("/clear keeps the coordinated world: relink carries the record to the new conversation", () => {
  assert.equal(relink(rec({ coordinates: "fw" }), "s1", "s2").records.s2.coordinates, "fw");
});


test("store: a claimed pending entry keeps its view", () => {
  for (const view of ["chat", "terminal", "split", undefined]) {
    const claimed = claimRecord({ version: 1, records: {} }, "s1", { name: "Coordinator", coordinates: "w", view }, 5);
    assert.equal(claimed.records.s1.view, view === "chat" || view === "terminal" ? view : undefined);
  }
});
