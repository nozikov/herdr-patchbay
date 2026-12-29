import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { liveSessions } from "../lib/live.js";
import { sessionCards, closedCards, resumeRequestOf } from "../lib/parked.js";
import { claimRecord, parseStore, serializeStore } from "../lib/store.js";
import { claimParked } from "../lib/parked-store.js";
import { resumePlan } from "../lib/history.js";
import { startedOf } from "../lib/coordinator.js";
import { peekModel, peekRow } from "../lib/peek.js";
import { sessionLines } from "../lib/state-lines.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [ { id: "backend", name: "backend", folder: "/w/backend" } ] },
] }), "/h");

const CLAUDE = { key: "claude", name: "Claude", icon: "icons/claude.svg" };
const A = (over = {}) => ({ address: "t1", id: "s1", agent: "claude", status: "idle", children: [], cwd: "/w/backend",
  spaceName: "backend", tabName: "API", program: CLAUDE, ...over });
const rec = (over = {}) => ({ version: 1, records: { s1: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, ...over } } });
const one = (live, store) => liveSessions([live], {}, store, { config: CFG, exists: () => true, now: 1 })[0];

test("the started-by mark survives the claim", () => {
  const claimed = claimRecord({ version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [] } }, "s1",
    { name: "API", projectId: "backend", startedBy: "fw" }, 5);
  assert.equal(claimed.records.s1.startedBy, "fw");
  for (const startedBy of [5, "", null]) {
    const dropped = claimRecord({ version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [] } }, "s1", { startedBy }, 5);
    assert.equal(Object.hasOwn(dropped.records.s1, "startedBy"), false);
  }
  assert.equal(parseStore(serializeStore(rec({ startedBy: "fw" }))).records.s1.startedBy, "fw");
  assert.equal(parseStore(serializeStore(rec({ startedBy: 5 }))).records.s1.startedBy, undefined);
  assert.equal(parseStore(serializeStore(rec({ startedBy: "" }))).records.s1.startedBy, undefined);
});

test("a session and its board card carry the mark", () => {
  const s = one(A(), rec({ startedBy: "fw" }));
  assert.equal(s.startedBy, "fw");
  assert.equal(sessionCards([s], CFG)[0].startedBy, "fw");
  const plain = one(A(), rec({}));
  assert.equal(plain.startedBy, null);
  assert.equal(sessionCards([plain], CFG)[0].startedBy, null);
});

test("the parent id survives claiming, saving and merging onto a board card", () => {
  const claimed = claimRecord(rec({}), "s1", { startedBy: "fw", startedFrom: "parent" }, 5);
  const saved = parseStore(serializeStore(claimed));
  assert.equal(saved.records.s1.startedFrom, "parent");
  const session = one(A(), saved);
  assert.equal(session.startedFrom, "parent");
  assert.equal(sessionCards([session], CFG)[0].startedFrom, "parent");
  assert.equal(one(A(), rec({})).startedFrom, null);
  assert.equal(sessionCards([one(A(), rec({}))], CFG)[0].startedFrom, null);
  for (const startedFrom of [5, "", null]) {
    assert.equal(claimRecord(rec({}), "s1", { startedFrom }, 5).records.s1.startedFrom, undefined);
    assert.equal(parseStore(serializeStore(rec({ startedFrom }))).records.s1.startedFrom, undefined);
  }
});

test("a parked child keeps its parent through closing and revival", () => {
  const saved = parseStore(serializeStore(rec({ startedBy: "fw", startedFrom: "parent", parkedAt: 1,
    parkedSnap: { at: 1, name: "API", projectId: "backend", agent: "claude", conv: "12345678-1234-1234-1234-123456789abc", cwd: "/w/backend" } })));
  const [closed] = closedCards(saved, [], CFG);
  assert.equal(closed.startedFrom, "parent");
  const request = resumeRequestOf("s1", saved.records.s1);
  const plan = resumePlan(request, CFG, [{ key: "claude", run: ["claude"], installed: true }]);
  assert.equal(plan.error, undefined);
  const resumed = claimParked(claimRecord(saved, "new-id", plan.record, 5), "new-id", plan.record.parkedFrom,
    { waitsForId: false, agent: "claude", now: 5 });
  assert.equal(resumed.records["new-id"].startedBy, "fw");
  assert.equal(resumed.records["new-id"].startedFrom, "parent");
});

test("the coordinator's card lists the sessions it started", () => {
  const coordinator = { id: "c", name: "Coordinator", coordinates: "fw", worldId: "fw", projectId: null, state: "working", lastAt: 1 };
  const a = { id: "a", name: "API", state: "working", program: CLAUDE, startedBy: "fw" };
  const b = { id: "b", name: "Patrons", state: "idle", program: CLAUDE, startedBy: "sh" };
  const c = { id: "c2", name: "Plain", state: "idle", program: CLAUDE };
  const d = { id: "d", name: "Closed", state: "closed", program: CLAUDE, startedBy: "fw", closed: true };
  const started = startedOf([coordinator, a, b, c, d], "fw");
  assert.deepEqual(started, [{ id: "a", name: "API", state: "working", program: CLAUDE }]);
  const word = (key) => key;
  const card = peekModel({ ...coordinator, started }, peekRow(coordinator, CFG, word), word, "/h");
  assert.ok(card.items.some((x) => x.kind === "child" && x.name === "API" && x.state === "working"));
});

test("the summary says who started a session", () => {
  const c = { id: "s1", address: "t1", name: "API", state: "working", since: 0, startedBy: "fw", task: "ER-1", branch: "b", dir: "/w/backend" };
  assert.equal(sessionLines(c, { project: null, now: 0, you: false })[1], "  started by the coordinator, task ER-1, branch b");
});

test("patchbay-state names the session that started a child, not the coordinator", () => {
  const parent = { id: "p", name: "Launcher", address: "t9" };
  const child = { id: "c", name: "Kid", address: "t10", state: "idle", startedBy: "fw", startedFrom: "p", branch: "b" };
  assert.equal(sessionLines(child, { project: null, now: 0, you: false, cards: [parent, child] })[1], '  started by "Launcher" (t9), branch b');
  assert.equal(sessionLines(child, { project: null, now: 0, you: false, cards: [child] })[1], "  started by a session that is gone, branch b");
  assert.equal(sessionLines(child, { project: null, now: 0, you: false, cards: [{ ...parent, coordinates: "fw" }, child] })[1], "  started by the coordinator, branch b");
});
