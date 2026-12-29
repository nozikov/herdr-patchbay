import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { buildStatus, nextTarget } from "../lib/tree.js";

const PCFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "w", name: "W", hue: 120, projects: [
  { id: "A", name: "Alpha", folder: "/a" }, { id: "B", name: "Beta", folder: "/b" }, { id: "C", name: "Gamma", folder: "/c" },
  { id: "D", name: "Delta", folder: "/d" }] }] }), "/Users/a");
const NOW = 100000000;
const MIN = 60000;
const tr = (key) => key;
const P = (id, projectId, state, ago, more = {}) => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "w", projectId,
  cwd: "/a", cwdExists: true, branch: null, lastAt: NOW - ago, state, blocking: false, position: "tab", archived: false,
  children: [], question: null, tab: `t-${id}`, ...more });
const BY_PROJECT = [P("a1", "A", "working", MIN), P("b1", "B", "done", 30 * MIN), P("b2", "B", "idle", 50 * MIN),
  P("c1", "C", "waiting", 300 * MIN), P("c2", "C", "working", 2 * MIN), P("c3", "C", "seen", 90 * MIN), P("d1", "D", "waiting", 10 * MIN)];
const byProject = (sessions, more = {}) => buildStatus(sessions, PCFG, { t: tr, by: "project", ...more });
const keys = (m) => m.groups.map((g) => g.key ?? g.id);
const ids = (rows) => rows.map((r) => r.sessionId);
const of = (m, key) => m.groups.find((g) => g.key === key);

test("by project: no Решить or Готово groups; every session stands in its project", () => {
  const m = byProject(BY_PROJECT);
  assert.ok(m.groups.every((g) => g.id === "project"));
  assert.deepEqual(ids(of(m, "C").rows), ["c1", "c2"]);
  assert.deepEqual(ids(of(m, "B").rows), ["b1"]);
  assert.deepEqual(ids(of(m, "D").rows), ["d1"]);
  assert.equal(m.count, 2);
});

test("by project: projects with something pending first, by its oldest; then working ones; then only-free ones, each by latest", () => {
  const m = byProject([...BY_PROJECT, P("x", null, "idle", 5 * MIN, { worldId: null })]);
  assert.deepEqual(keys(m), ["C", "B", "D", "A", "other"]);
  const quiet = byProject([P("a", "A", "idle", 50 * MIN), P("b", "B", "working", 5 * MIN), P("o", null, "idle", MIN, { worldId: null })]);
  assert.deepEqual(keys(quiet), ["B", "other", "A"]);
  assert.equal(of(quiet, "other").project, "sidebar.other");
  assert.equal(of(quiet, "other").hue, null);
});

test("by project: rows go waiting (asking for permission first), unread, working; free ones fold and are counted", () => {
  const m = byProject([P("f", "A", "idle", MIN), P("w", "A", "working", 2 * MIN), P("d", "A", "done", 3 * MIN),
    P("q", "A", "waiting", 40 * MIN), P("p", "A", "waiting", 4 * MIN, { blocking: true }), P("s", "A", "seen", 9 * MIN)]);
  const a = of(m, "A");
  assert.deepEqual(ids(a.rows), ["p", "q", "d", "w"]);
  assert.deepEqual(ids(a.folded), ["f", "s"]);
  assert.equal(a.unfolded, false);
  assert.equal(a.total, 6);
  assert.equal(a.hue, 120);
  assert.ok(a.rows.every((r) => !("blocking" in r)));
});

test("by project: the folded free rows come apart from the rest, newest first; unfolding only marks the project", () => {
  const sessions = [P("f1", "A", "idle", 20 * MIN), P("w", "A", "working", 30 * MIN), P("f2", "A", "seen", 2 * MIN)];
  const a = of(byProject(sessions, { unfolded: ["A"] }), "A");
  assert.deepEqual(ids(a.rows), ["w"]);
  assert.deepEqual(ids(a.folded), ["f2", "f1"]);
  assert.equal(a.unfolded, true);
  assert.equal(of(byProject(sessions), "A").unfolded, false);
});

test("by project: the session open now stays in sight even when free; it does not count as folded", () => {
  const a = of(byProject([P("f1", "A", "idle", MIN, { shown: true }), P("f2", "A", "idle", 2 * MIN)]), "A");
  assert.deepEqual(ids(a.rows), ["f1"]);
  assert.deepEqual(ids(a.folded), ["f2"]);
});

test("by project: a project with only free sessions has no rows in sight, only its folded count", () => {
  const b = of(byProject([P("b1", "B", "idle", MIN), P("b2", "B", "seen", 2 * MIN), P("z", "B", "sleeping", MIN)]), "B");
  assert.deepEqual(ids(b.rows), []);
  assert.deepEqual(ids(b.folded), ["b1", "b2"]);
  assert.equal(b.total, 2);
});

test("by project: «ждёт» is the oldest live-waiting row's since; a held row that works again does not wait", () => {
  const m = byProject(BY_PROJECT);
  assert.equal(of(m, "C").waitsSince, NOW - 300 * MIN);
  assert.equal(of(m, "B").waitsSince, null);
  const held = byProject([P("h", "A", "working", MIN), P("a2", "A", "idle", 2 * MIN)], { hold: { id: "h", group: "waiting" } });
  const a = of(held, "A");
  assert.deepEqual(ids(a.rows), ["h"]);
  assert.equal(a.rows[0].held, true);
  assert.equal(a.waitsSince, null);
  assert.equal(held.count, 0);
});

test("by state stays the default and the jump to the next waiting session reads the states, not the view", () => {
  assert.deepEqual(buildStatus(BY_PROJECT, PCFG, { t: tr }).groups.map((g) => g.id), ["waiting", "done", "working", "free"]);
  assert.equal(nextTarget(buildStatus(BY_PROJECT, PCFG, { t: tr }), "c1").sessionId, "d1");
});
