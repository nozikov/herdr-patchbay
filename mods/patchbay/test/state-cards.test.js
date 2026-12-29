import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { sessionCards, closedCards } from "../lib/parked.js";
import { liveAgents, liveSessions } from "../lib/live.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "backend", name: "backend", folder: "/w/backend", worktreeRoots: ["/w/backend-wt"] } ] } ] }), "/h");

const s = (over = {}) => ({ id: "s1", name: "Бронирование: API", projectId: "backend", worldId: "fw", state: "working", lastAt: 1000, ...over });

test("a board card names its project, terminal address and folder", () => {
  const [card] = sessionCards([s({ address: "t12", dir: "/w/backend-wt/x" })], CFG);
  assert.deepEqual([card.projectId, card.address, card.dir], ["backend", "t12", "/w/backend-wt/x"]);
  const [fromCwd] = sessionCards([s({ address: "t12", cwd: "/w/backend" })], CFG);
  assert.equal(fromCwd.dir, "/w/backend");
  const [nowhere] = sessionCards([s({ projectId: null, worldId: null })], CFG);
  assert.deepEqual([nowhere.projectId, nowhere.address, nowhere.dir], [null, null, null]);
});

test("live sessions keep their terminal address", () => {
  const term = { address: "t1", state: "live", parent: null, program: { key: "claude", agent: true },
    foreground: { argv: ["claude"], pid: 7, cwd: "/Users/a/p/.worktrees/w" },
    labels: { "revive.session": "s1", "revive.cwd": "/Users/a/p" } };
  const [a] = liveAgents([term], { agents: [], spaces: [], pids: {} });
  const [session] = liveSessions([a], {}, null, { config: CFG, exists: () => true });
  assert.equal(session.address, a.address);
  assert.equal(session.address, "t1");
});

test("a waiting card says what the session waits for", () => {
  const [card] = sessionCards([s({ state: "waiting", waitingFor: "permission", command: "npm test" })], CFG);
  assert.deepEqual([card.waitingFor, card.command], ["permission", "npm test"]);
  const [working] = sessionCards([s()], CFG);
  assert.deepEqual([working.waitingFor, working.command], [null, null]);
});

test("a coordinator's card names its world, a closed one too", () => {
  const [led] = sessionCards([s({ id: "c1", name: "Координатор", coordinates: "fw", projectId: null })], CFG);
  assert.equal(led.coordinates, "fw");
  assert.equal(led.projectId, null);
  const CONV = "0a1b2c3d-2222-4222-8333-444455556666";
  const store = { version: 1, records: { [CONV]: { parkedAt: 1000, parkedReason: "ждём", notes: [],
    parkedSnap: { name: "Координатор", projectId: null, worldId: null, task: null, agent: "claude", cwd: "/h/.herdr/coordinators/fw", branch: null, conv: CONV, said: null, at: 2000 } } } };
  const [closed] = closedCards(store, [], CFG);
  assert.deepEqual([closed.coordinates, closed.projectId, closed.address], ["fw", null, null]);
  assert.deepEqual([closed.waitingFor, closed.command, closed.dir], [null, null, null]);
  const [ordinary] = sessionCards([s()], CFG);
  assert.equal(Object.hasOwn(ordinary, "coordinates"), false);
});

test("hidden previews do not hide what a session said from the board", () => {
  const cfg = { ...CFG, sidebar: { ...CFG.sidebar, hidePreviews: true } };
  const [card] = sessionCards([s({ state: "done", said: "Таблица готова.", outcome: "Таблица готова." })], cfg);
  assert.equal(card.said, "Таблица готова.");
  assert.equal(card.words, "Таблица готова.");
});