import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { liveAgents, liveSessions } from "../lib/live.js";
import { jumpRows, moveSel, newNowArgs, currentRow, isStale, staleBoot, sessionRows, coldSessions, coldNext, STALE_MS } from "../lib/jump.js";

const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "codex", worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", folder: "~/IdeaProjects/Ashdown/patrons-OPC" } ] },
  { id: "own", name: "Own", hue: 335, projects: [{ id: "bare", name: "bare" }] } ] }), "/Users/a");

const S = (id, extra = {}) => ({ id, name: `n-${id}`, task: null, tab: `t-${id}`, state: "idle", worldId: "sh",
  projectId: "patrons", lastAt: 1, ...extra });

test("rows: every live session with a tab (one without cannot be opened and is left out), its signal, task, name, world name and hue", () => {
  const rows = jumpRows([S("a", { task: "OPC-1", state: "working" }), S("b", { worldId: null, projectId: null }),
    S("c", { tab: null })], CFG);
  assert.deepEqual(rows, [
    { id: "a", glyph: null, bare: false, tab: "t-a", state: "working", task: "OPC-1", name: "n-a", world: "Ashdown", hue: 305, project: "patrons" },
    { id: "b", glyph: null, bare: false, tab: "t-b", state: "idle", task: null, name: "n-b", world: null, hue: null, project: null },
  ]);
});

test("rows: the project's name (its id when unnamed); null for no or an unknown project", () => {
  const rows = jumpRows([S("a"), S("b", { projectId: "bare" }), S("c", { projectId: "gone" }), S("d", { projectId: null })], CFG);
  assert.deepEqual(rows.map((r) => r.project), ["patrons", "bare", null, null]);
});

test("rows: waiting first, then working, done, seen, the rest; inside, most recent first", () => {
  const rows = jumpRows([
    S("idle", { lastAt: 9 }), S("done", { state: "done", lastAt: 1 }), S("w1", { state: "waiting", lastAt: 2 }),
    S("run", { state: "working", lastAt: 3 }), S("w2", { state: "waiting", lastAt: 5 }), S("seen", { state: "seen" }),
    S("sleep", { state: "sleeping", lastAt: 10 }),
  ], CFG);
  assert.deepEqual(rows.map((r) => r.id), ["w2", "w1", "run", "done", "seen", "sleep", "idle"]);
});

test("move: stays inside the list", () => {
  assert.equal(moveSel(0, 1, 3), 1);
  assert.equal(moveSel(2, 1, 3), 2);
  assert.equal(moveSel(0, -1, 3), 0);
  assert.equal(moveSel(5, -1, 3), 1, "an index past the end comes back in");
  assert.equal(moveSel(0, 1, 0), 0);
});

const AGENTS = [
  { key: "claude", run: ["claude"], installed: true },
  { key: "codex", run: ["codex", "--yolo"], installed: true },
];

test("new now: the default agent in the current session's project folder, in the current space", () => {
  const f = { space: "sp1", tab: "t-a", terminal: "t9", cwd: "/tmp/elsewhere" };
  assert.deepEqual(newNowArgs(CFG, S("a"), f, AGENTS),
    { space: "sp1", folder: "/Users/a/IdeaProjects/Ashdown/patrons-OPC", argv: ["codex", "--yolo"] });
});

test("new now: no session, the focused folder inside a project: that project's folder", () => {
  const f = { space: "sp1", cwd: "/Users/a/IdeaProjects/Ashdown/patrons-OPC/src/main" };
  assert.equal(newNowArgs(CFG, null, f, AGENTS).folder, "/Users/a/IdeaProjects/Ashdown/patrons-OPC");
});

test("new now: no session or a project without folder: the focused terminal's folder; a part not known is left out, so Herdr's default applies", () => {
  const f = { space: "sp1", tab: "t1", terminal: "t9", cwd: "/tmp/x" };
  assert.deepEqual(newNowArgs(CFG, null, f, AGENTS), { space: "sp1", folder: "/tmp/x", argv: ["codex", "--yolo"] });
  assert.deepEqual(newNowArgs(CFG, S("a", { projectId: "bare" }), f, AGENTS).folder, "/tmp/x");
  assert.deepEqual(newNowArgs(CFG, null, { space: "sp1" }, AGENTS), { space: "sp1", argv: ["codex", "--yolo"] },
    "nothing known: Herdr's own default folder");
});

test("new now: Claude gets the default model and effort (config.chat); Codex none", () => {
  const f = { space: "sp1", cwd: "/tmp/x" };
  const cfg = (agent) => parseConfig(JSON.stringify({ defaultAgent: agent, chat: { defaultModel: "opus", defaultEffort: "high" } }), "/Users/a");
  assert.deepEqual(newNowArgs(cfg("claude"), null, f, AGENTS).argv, ["claude", "--model", "opus", "--effort", "high"]);
  assert.deepEqual(newNowArgs(cfg("codex"), null, f, AGENTS).argv, ["codex", "--yolo"]);
});

test("new now: the default agent missing or not installed gives null", () => {
  const f = { space: "sp1", cwd: "/tmp/x" };
  assert.equal(newNowArgs(CFG, null, f, [AGENTS[0]]), null);
  assert.equal(newNowArgs(CFG, null, f, [AGENTS[0], { ...AGENTS[1], installed: false }]), null);
  assert.equal(newNowArgs(CFG, null, f, null), null);
});

test("current row: the focused terminal's session, else the one in the focused tab, else null", () => {
  const rows = [{ id: "a", tab: "t1", address: "t5" }, { id: "b", tab: "t2", address: "t6" }, { id: "c", tab: "t2", address: "t7" }];
  assert.equal(currentRow(rows, { terminal: "t7", tab: "t2" }).id, "c");
  assert.equal(currentRow(rows, { terminal: "t99", tab: "t2" }).id, "b");
  assert.equal(currentRow(rows, { terminal: "t99", tab: "t9" }), null);
  assert.equal(currentRow(rows, null), null);
  assert.equal(currentRow(null, { tab: "t1" }), null);
});


test("stale: missing, malformed, or from a sidebar started more than 10 s before the keys copy", () => {
  const start = 1_000_000;
  assert.equal(STALE_MS, 10000);
  assert.equal(isStale(null, start), true);
  assert.equal(isStale([], start), true, "the old format (a bare list) is stale");
  assert.equal(isStale({ rows: [] }, start), true, "no boot");
  assert.equal(isStale({ boot: start, rows: "x" }, start), true);
  assert.equal(isStale({ boot: start - 10001, rows: [] }, start), true);
  assert.equal(isStale({ boot: start - 10000, rows: [] }, start), false);
  assert.equal(isStale({ boot: start + 5000, rows: [] }, start), false);
});

test("stale boot: any payload; no boot, a bad one, or older than start − 10 s: kept from an earlier run while the sidebar has not started (a hidden column's copy starts only once shown)", () => {
  const start = 1_000_000;
  assert.equal(staleBoot(null, start), true);
  assert.equal(staleBoot({}, start), true);
  assert.equal(staleBoot({ boot: "1" }, start), true);
  assert.equal(staleBoot({ boot: start - 10001 }, start), true);
  assert.equal(staleBoot({ boot: start - 10000 }, start), false);
});

const A = (address, id, status, extra = {}) => ({ address, id, agent: "claude", status, children: [], childBlocked: false,
  cwd: "/Users/a/IdeaProjects/Ashdown/patrons-OPC", spaceName: null, tabName: `tab ${id}`, tab: `t-${id}`,
  space: "sp1", shown: false, settled: false, pid: null, ...extra });

test("session rows: a session's own view, else null (the default view then applies: lib/view.js wantedView)", () => {
  const live = [A("t5", "a", "working"), A("t6", "b", "working")];
  const rows = sessionRows([S("a", { view: "chat" }), S("b", { view: "terminal" })], live, CFG);
  assert.deepEqual(rows.map((r) => r.view), ["chat", "terminal"]);
  assert.deepEqual(sessionRows([S("a", { agent: "codex" })], live, CFG).map((r) => r.agent), ["codex"], "and its agent");
});

test("session rows: jump rows with each live session's address and project, ordered and without times, so the published value changes only when what it shows does", () => {
  const live = [A("t5", "a", "working")];
  const sessions = [S("a", { state: "working", task: "OPC-1" })];
  const later = [S("a", { state: "working", task: "OPC-1", lastAt: 9e12, seenAt: 9e12, startedAt: 9e12, shownAt: 9e12 })];
  assert.equal(JSON.stringify(sessionRows(later, live, CFG)), JSON.stringify(sessionRows(sessions, live, CFG)));
  assert.deepEqual(sessionRows(sessions, live, CFG), [
    { id: "a", glyph: null, bare: false, tab: "t-a", state: "working", task: "OPC-1", name: "n-a", world: "Ashdown", hue: 305, project: "patrons", address: "t5", cwd: "/Users/a/IdeaProjects/Ashdown/patrons-OPC", dir: null,
      projectId: "patrons", view: null, agent: null },
  ]);
});

test("session rows: a waiting session's row carries its question as `line`, other rows have none", () => {
  const live = [A("t5", "a", "waiting"), A("t6", "b", "working"), A("t7", "c", "waiting")];
  const rows = sessionRows([S("a", { state: "waiting", question: "Count codes **per card**?" }), S("b", { state: "working", question: "old" }),
    S("c", { state: "waiting", waitingFor: "permission", command: "npm test" })], live, CFG);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId.a.line, "Count codes per card?");
  assert.ok(!("line" in byId.b));
  assert.equal(byId.c.line, "npm test");
});

test("session rows: no `line` when the sidebar hides previews, and none for a bare program's waiting session", () => {
  const live = [A("t5", "a", "waiting"), A("t6", "b", "waiting")];
  const asking = [S("a", { state: "waiting", question: "Which table?" })];
  const hidden = sessionRows(asking, live, { ...CFG, sidebar: { ...CFG.sidebar, hidePreviews: true } });
  assert.ok(!("line" in hidden[0]));
  const bare = sessionRows([S("b", { state: "waiting", bare: true, name: "shell", program: { key: "p", name: "Prog", icon: null } })], live, CFG);
  assert.ok(!("line" in bare[0]));
});

test("session rows: `review` (the MR id) only on a review session's row", () => {
  const live = [A("t5", "a", "working"), A("t6", "b", "working")];
  const rows = sessionRows([S("a", { review: "gitlab:g/p!12" }), S("b", { review: "" })], live, CFG);
  assert.deepEqual(rows.map((r) => r.review), ["gitlab:g/p!12", undefined]);
  assert.ok(!("review" in rows[1]));
});

test("cold sessions: from Herdr alone; the store's name, else the tab's; the store is not changed", () => {
  const store = { version: 1, records: { a: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, name: "Stored" } },
    ui: { collapsedWorlds: [], collapsedProjects: [] } };
  const before = structuredClone(store);
  const out = coldSessions([A("t5", "a", "idle"), A("t6", "b", "working")], store, CFG);
  const byId = Object.fromEntries(out.map((s) => [s.id, s]));
  assert.equal(byId.a.name, "Stored");
  assert.equal(byId.b.name, "tab b");
  assert.equal(byId.b.state, "working");
  assert.equal(byId.b.worldId, "sh");
  assert.equal(byId.b.tab, "t-b");
  assert.deepEqual(store, before);
});

test("cold next: a blocked agent first, then round from the current one; null when nothing waits", () => {
  const live = [A("t5", "a", "working"), A("t6", "b", "blocked"), A("t7", "c", "blocked")];
  const sessions = coldSessions(live, null, CFG);
  const first = coldNext(sessions, CFG, null);
  assert.ok(["b", "c"].includes(first.sessionId));
  const second = coldNext(sessions, CFG, first.sessionId);
  assert.ok(["b", "c"].includes(second.sessionId) && second.sessionId !== first.sessionId);
  assert.equal(coldNext(coldSessions([A("t5", "a", "working")], null, CFG), CFG, null), null);
});

test("new now: a session in its project's worktree starts the new one in that worktree", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, defaultAgent: "codex", worlds: [{ id: "w", name: "W", projects: [
    { id: "be", name: "be", type: "code-product", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), "/Users/a");
  const f = { space: "sp1" };
  assert.equal(newNowArgs(cfg, { projectId: "be", cwd: "/wt/be/feature/x" }, f, AGENTS).folder, "/wt/be/feature/x");
  assert.equal(newNowArgs(cfg, { projectId: "be", cwd: "/p/be/src" }, f, AGENTS).folder, "/p/be");
  assert.equal(newNowArgs(cfg, { projectId: "be", cwd: "/wt/be" }, f, AGENTS).folder, "/p/be", "the worktrees folder itself is no worktree");
});

test("new now: the focused terminal's project, a folder outside the worktrees, no project folder; captured before the split", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, defaultAgent: "codex", worlds: [{ id: "w", name: "W", projects: [
    { id: "be", name: "be", type: "code-product", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), "/Users/a");
  assert.deepEqual(newNowArgs(cfg, null, { cwd: "/wt/be/x" }, AGENTS), { folder: "/p/be", argv: ["codex", "--yolo"] }, "a focused worktree is not the session's");
  assert.deepEqual(newNowArgs(cfg, { projectId: "be", dir: "/wt/be/a", cwd: "/p/be" }, {}, AGENTS).folder, "/wt/be/a", "dir before cwd");
  assert.deepEqual(newNowArgs(cfg, { projectId: "gone", cwd: "/wt/be/a" }, { cwd: "/tmp/q" }, AGENTS), { folder: "/tmp/q", argv: ["codex", "--yolo"] });
  assert.deepEqual(newNowArgs(cfg, { projectId: "be", dir: 5 }, null, AGENTS), { folder: "/p/be", argv: ["codex", "--yolo"] });
  assert.equal(newNowArgs(cfg, null, null, [{ key: "codex", run: [] }]), null);
});

test("a row says that its agent asks only when Herdr has no state for that agent, as the chat then has nobody else to tell it", () => {
  const facts = { s1: { id: "s1", agent: "claude", cwd: "/w", lastAt: 5, pendingAsk: true } };
  const term = (extra) => ({ address: "t1", state: "live", program: { key: "claude", agent: true }, foreground: { pid: 7, argv: ["claude"] },
    labels: { "revive.session": "s1", "herdr.tab": "tb1" }, status_ms: 1, ...extra });
  const spaceList = [{ id: "sp", tabs: [{ id: "tb1" }] }];
  const config = { worlds: [] };
  const rowOf = (t, agentList) => jumpRows(liveSessions(liveAgents([t], { agents: agentList, spaces: spaceList }), facts, { records: {} }, { config, exists: () => true, now: 10 }), config)[0];
  assert.equal(rowOf(term({ reported: false, status: null }), []).asking, true);
  assert.equal(rowOf(term({ reported: true, status: null }), []).asking, true);
  assert.equal("asking" in rowOf(term({ reported: true, status: "blocked" }), [{ address: "t1", status: "blocked" }]), false);
});
