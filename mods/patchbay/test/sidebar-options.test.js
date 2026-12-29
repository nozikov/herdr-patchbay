import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { sessionState, DONE_FADE } from "../lib/state.js";
import { mergeSessions } from "../lib/session-merge.js";

const WORLDS = [{ id: "sh", name: "A", hue: 305, projects: [
  { id: "patrons", name: "p", folder: "/x" }, { id: "own", name: "o", folder: "/y", grouping: "never" }] }];
const cfg = (sidebar = {}) => parseConfig(JSON.stringify({ version: 1, sidebar, worlds: WORLDS }), "/Users/a");
const S = (id, task, state, lastAt, over = {}) => ({ id, agent: "claude", name: `n-${id}`, task, worldId: "sh", projectId: "patrons",
  cwd: "/x", lastAt, state, blocking: false, archived: false, question: null, ...over });

test("old sections and queueRows keys are ignored: waiting rows keep their two-line text", () => {
  const old = cfg({ sections: [{ id: "worlds", shown: false }], queueRows: 1 });
  const ss = [S("q", null, "waiting", 1, { question: "Commit?" })];
  assert.equal(buildStatus(ss, old).groups[0].rows[0].line, "Commit?");
});

test("status order: oldest on top (default) or newest, blocking first either way; done always newest first", () => {
  const ss = [S("w1", null, "waiting", 1), S("w2", null, "waiting", 3), S("b", null, "waiting", 2, { blocking: true }),
    S("d1", null, "done", 5), S("d2", null, "done", 9)];
  const order = (c) => buildStatus(ss, c, { order: c.sidebar.queueOrder }).groups.map((g) => g.rows.map((r) => r.sessionId));
  assert.deepEqual(order(cfg()), [["b", "w1", "w2"], ["d2", "d1"]]);
  assert.deepEqual(order(cfg({ queueOrder: "newest" })), [["b", "w2", "w1"], ["d2", "d1"]]);
});

test("grouping: a project without its own takes the sidebar's; its own wins; Other follows the sidebar", () => {
  assert.equal(cfg().worlds[0].projects[0].grouping, null);
  assert.equal(cfg().worlds[0].projects[1].grouping, "never");
  const ss = [S("a", "AB-1", "idle", 2), S("c", null, "idle", 3)];
  const kinds = (c, projectId = "patrons") => buildSidebar(ss.map((s) => ({ ...s, projectId })), c, null)[0].projects[0].items.map((i) => i.kind);
  assert.deepEqual(kinds(cfg()), ["session", "session"], "auto: one session of a task is not a group");
  assert.deepEqual(kinds(cfg({ grouping: "always" })), ["session", "group"]);
  assert.deepEqual(kinds(cfg({ grouping: "always" }), "own"), ["session", "session"], "the project's never");
  assert.deepEqual(kinds(cfg({ grouping: "always" }), "gone"), ["session", "group"], "Other");
});

const MIN = 60000;
const base = { live: "done", pendingAsk: false, lastAssistantText: "Done.", lastAssistantAt: 100 * MIN, lastUserAt: 0, seenAt: 0, dismissedAt: 0, logExists: true };
const st = (o) => sessionState({ ...base, ...o });

test("highlight until opened off: done turns seen 15 min after it ended; on, or no clock: done until opened", () => {
  assert.equal(DONE_FADE, 15 * MIN);
  const end = base.lastAssistantAt;
  assert.deepEqual(st({ now: end + 14 * MIN, highlight: false }), { state: "done", blocking: false });
  assert.deepEqual(st({ now: end + 15 * MIN, highlight: false }), { state: "seen", blocking: false, faded: true });
  assert.equal(st({ now: end + 60 * MIN, highlight: true }).state, "done");
  assert.equal(st({ highlight: false }).state, "done", "no now: as before");
  assert.equal(st({ now: end + 60 * MIN, highlight: false, seenAt: end + 1 }).state, "idle", "opened: idle as before");
  assert.equal(st({ now: end + 60 * MIN, highlight: false, lastAssistantText: "Commit?" }).state, "waiting", "a question stays");
});

test("a faded done session: seen, among the free in Status, still with what it said last", () => {
  const facts = [{ id: "s1", agent: "claude", cwd: "/x", lastAt: 100 * MIN, lastAssistantText: "All green.", lastAssistantAt: 100 * MIN, lastUserAt: 0 }];
  const live = { s1: { status: "done" } };
  const off = cfg({ highlightUntilOpened: false });
  const [s] = mergeSessions(facts, { records: {} }, live, { config: off, exists: () => true, now: 116 * MIN });
  assert.equal(s.state, "seen");
  assert.equal(s.question, null);
  assert.equal(s.outcome, "All green.");
  const g = buildStatus([s], off).groups[0];
  assert.deepEqual([g.id, g.rows[0].state, g.rows[0].line, g.rows[0].lineKind], ["free", "seen", "All green.", "outcome"]);
  assert.equal(mergeSessions(facts, { records: {} }, live, { config: cfg(), exists: () => true, now: 116 * MIN })[0].state, "done", "highlight on");
});

test("an idle session's free row says what it said last (through mergeSessions, not a hand-set outcome)", () => {
  const facts = [{ id: "s1", agent: "claude", cwd: "/x", lastAt: 100 * MIN, lastAssistantText: "Сделал.\n\nPR **готов**, CI зелёный",
    lastAssistantAt: 100 * MIN, lastUserAt: 0 }];
  const [s] = mergeSessions(facts, { records: {} }, { s1: { status: "idle" } }, { config: cfg(), exists: () => true, now: 101 * MIN });
  assert.equal(s.state, "idle");
  const g = buildStatus([s], cfg()).groups[0];
  assert.deepEqual([g.id, g.rows[0].line, g.rows[0].lineKind], ["free", "PR готов, CI зелёный", "outcome"]);
});
