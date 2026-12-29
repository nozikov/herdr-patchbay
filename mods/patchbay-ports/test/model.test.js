import { test } from "node:test";
import assert from "node:assert/strict";
import { popupModel, popupAt, countsOf, worktreeOf, SIZE, BLOCK, FOOT_TOP, popupHeight } from "../lib/model.js";
import { FALLBACK } from "../lib.js";

const worlds = [{ id: "sh", hue: 200, projects: [
  { id: "patrons", name: "patrons", folder: "/p/patrons", repos: [], worktreeRoots: ["/p/wt"] },
  { id: "alpha", name: "alpha", folder: "/p/alpha", repos: [], worktreeRoots: [] },
] }];
const tabs = {
  t1: { name: "zeta", state: "working", glyph: "c", hue: 10 },
  t2: { name: "beta", state: "waiting", glyph: "x", hue: 20 },
};
const terminals = [
  { address: "a", title: "T1", labels: { "herdr.tab": "t1" }, foreground: { pid: 1, cwd: "/p/patrons/src" }, program: { key: "claude", agent: true } },
  { address: "b", title: "T2", labels: { "herdr.tab": "t2" }, foreground: { pid: 2, cwd: "/q" }, program: { key: "claude", agent: true } },
];
const sess = (tab) => ({ kind: "session", tab });
const port = (pid, p, command, owner, what = command) => ({ pid, port: p, command, what, owner });
const ports = [
  port(10, 3000, "node", sess("t1")),
  port(11, 8080, "java", sess("t2")),
  port(12, 4000, "ruby", { kind: "project", world: "sh", project: "alpha" }),
  port(13, 5000, "python", { kind: "outside", folder: "~/x" }),
  port(14, 7000, "Dock", { kind: "app", name: "Dock" }),
  port(15, 6000, "Arc", { kind: "app", name: "Arc" }),
];
const model = (over = {}) => popupModel({ ports, tabs, worlds, terminals, over: null, ...over });

test("groups: waiting session, working session, project, outside", () => {
  const ids = model().owners.map((o) => o.id);
  assert.deepEqual(ids, ["s:t2", "s:t1", "p:sh/alpha", "o:~/x"]);
});

test("a session takes name, state, glyph and hue from tabs and its project from the folder", () => {
  const [, working] = model().owners;
  assert.deepEqual(working.session, { name: "zeta", state: "working", glyph: "c" });
  assert.equal(working.hue, 10);
  assert.equal(working.project, "patrons");
  assert.equal(working.tab, "t1");
});

test("counts: own and apps", () => {
  const m = model();
  assert.equal(m.own, 4);
  assert.equal(m.apps.count, 2);
  assert.deepEqual(countsOf(ports), { own: 4, rest: 2, agents: 0 });
});

test("rows: one pid with two ports is two rows", () => {
  const two = [port(10, 3000, "node", sess("t1")), port(10, 3001, "node", sess("t1"))];
  const [owner] = model({ ports: two }).owners;
  assert.deepEqual(owner.rows.map((r) => r.id), ["10:3000", "10:3001"]);
  assert.deepEqual(owner.rows[0], { id: "10:3000", pid: 10, port: 3000, what: "node", address: "localhost:3000", name: "node" });
});

test("apps rows are by what, then port, and only when open", () => {
  assert.deepEqual(model().apps.rows, []);
  assert.deepEqual(model({ open: "apps" }).apps.rows.map((r) => r.port), [6000, 7000]);
  assert.equal(model({ open: "apps" }).apps.open, true);
});

test("without Patchbay the terminal's title is the name and the state is idle", () => {
  const m = model({ tabs: null, ports: [port(10, 3000, "node", sess("t1"))] });
  assert.deepEqual(m.owners[0].session, { name: "T1", state: "idle", glyph: null });
  assert.equal(m.owners[0].hue, null);
});

test("a session with no project under its folder shows the folder's name", () => {
  const [owner] = model({ ports: [port(11, 8080, "java", sess("t2"))] }).owners;
  assert.equal(owner.project, null);
  assert.equal(owner.folder, "q");
});

test("over passes through", () => {
  assert.equal(model({ over: "10:3000" }).over, "10:3000");
});

test("the popup sits above the button, right edges aligned, sizes scaled by the zoom", () => {
  const bounds = { x: 900, y: 700, width: 40, height: 24 };
  assert.deepEqual(popupAt(bounds, { width: 420, height: 200 }, 1), { x: 520, y: 700 - 200 - SIZE.edge });
  const zoomed = popupAt(bounds, { width: 420, height: 200 }, 1.1);
  assert.ok(Math.abs(zoomed.x - (940 - 462)) < 1e-9);
  assert.ok(Math.abs(zoomed.y - (700 - 220 - SIZE.edge)) < 1e-9);
});

test("the popup never leaves the window's top left corner by less than 8 px", () => {
  assert.deepEqual(popupAt({ x: 10, y: 20, width: 40, height: 24 }, { width: 420, height: 200 }, 1), { x: 8, y: 8 });
});

test("an unknown zoom counts as 1", () => {
  assert.deepEqual(popupAt({ x: 900, y: 700, width: 40, height: 24 }, { width: 420, height: 200 }, undefined), { x: 520, y: 494 });
});


test("a session's chip is the deepest project root, not a parent project listed first", () => {
  const nested = [{ id: "fw", hue: 250, projects: [
    { id: "e", name: "Eastley", folder: "/p/E", repos: [], worktreeRoots: [] },
    { id: "b", name: "Backend", folder: "/p/E/Eastley-backend", repos: [], worktreeRoots: [] },
  ] }];
  const terms = [{ address: "a", labels: { "herdr.tab": "t1" }, foreground: { pid: 1, cwd: "/p/E/Eastley-backend/src" }, program: { key: "claude", agent: true } }];
  const [owner] = model({ worlds: nested, terminals: terms, ports: [port(10, 3000, "node", sess("t1"))] }).owners;
  assert.equal(owner.project, "Backend");
});

test("a session's chip comes from its agent terminal before a shell pane listed first", () => {
  const terms = [
    { address: "s", labels: { "herdr.tab": "t1" }, foreground: { pid: 3, cwd: "/p/alpha" }, program: { agent: false } },
    { address: "a", labels: { "herdr.tab": "t1" }, foreground: { pid: 1, cwd: "/p/patrons" }, program: { key: "claude", agent: true } },
  ];
  const [owner] = model({ terminals: terms, ports: [port(10, 3000, "node", sess("t1"))] }).owners;
  assert.equal(owner.project, "patrons");
});

test("names sort without regard to case", () => {
  const named = { t1: { name: "beta", state: "idle" }, t2: { name: "Alpha", state: "idle" } };
  assert.deepEqual(model({ tabs: named, ports: [port(10, 1, "a", sess("t1")), port(11, 2, "b", sess("t2"))] }).owners.map((o) => o.tab), ["t2", "t1"]);
  const apps = [port(14, 1, "zed", { kind: "app", name: "zed" }), port(15, 2, "Arc", { kind: "app", name: "Arc" }), port(16, 3, "bun", { kind: "app", name: "bun" })];
  assert.deepEqual(model({ ports: apps, open: "apps" }).apps.rows.map((r) => r.what), ["Arc", "bun", "zed"]);
});

const agentPort = (pid, p, tab) => ({ pid, port: p, command: "2.1.332", name: "Claude Code", what: "Claude Code", owner: { kind: "agent", name: "Claude Code", tab } });

test("agents' own ports are counted apart and folded under their own line: not a group, not an app", () => {
  const m = model({ ports: [...ports, agentPort(20, 50818, "t1"), agentPort(21, 50819, "t2")] });
  assert.deepEqual([m.own, m.apps.count, m.agents], [4, 2, 2]);
  assert.deepEqual(m.folds.map((f) => [f.key, f.label, f.count, f.rows.length]), [["agents", "fold.agents", 2, 0], ["apps", "fold.apps", 2, 0]]);
  assert.equal(model().agents, null);
});

test("an unfolded agent row is named by its session, says the agent before the address, goes to the tab and offers only copy", () => {
  const m = model({ ports: [agentPort(20, 50818, "t1"), agentPort(21, 50819, "t2"), agentPort(22, 50820, "gone")], open: "agents" });
  const [fold] = m.folds;
  assert.deepEqual(fold.rows.map((r) => [r.what, r.meta, r.tab]), [
    ["beta", "Claude Code · localhost:50819", "t2"],
    ["Claude Code", "localhost:50820", "gone"],
    ["zeta", "Claude Code · localhost:50818", "t1"],
  ]);
  for (const r of fold.rows) assert.deepEqual([...r.actions], ["copy"]);
  assert.equal(fold.rows[0].address, "localhost:50819");
});

test("a session's chip comes first from an agent that has not reported its status when its key is known", () => {
  const terms = [
    { address: "s", labels: { "herdr.tab": "t1" }, foreground: { pid: 3, cwd: "/p/alpha" }, program: { key: "zsh", agent: false, shell: true } },
    { address: "a", labels: { "herdr.tab": "t1" }, foreground: { pid: 1, cwd: "/p/patrons" }, program: { key: "claude", agent: false } },
  ];
  const only = [port(10, 3000, "node", sess("t1"))];
  assert.equal(model({ terminals: terms, ports: only, agentKeys: new Set(["claude"]) }).owners[0].project, "patrons");
  assert.equal(model({ terminals: terms, ports: only }).owners[0].project, "alpha");
});

test("a session in a folder under its project's worktree root names the worktree; one in the project's own folder names none", () => {
  const inWorktree = terminals.map((term) => (term.address === "a" ? { ...term, foreground: { pid: 1, cwd: "/p/wt/fix-login/src/main" } } : term));
  const [, working] = model({ terminals: inWorktree }).owners;
  assert.deepEqual([working.project, working.worktree], ["patrons", "fix-login"]);
  assert.equal(model().owners[1].worktree, null);
  assert.equal(worktreeOf("/p/wt", worlds[0].projects[0]), null);
  assert.equal(worktreeOf("/p/wt/", { worktreeRoots: ["/p/wt/"] }), null);
});

test("the popup is as tall as its content: the fold cells stay in one row at the bottom, so the rows of the open one grow the window upward", () => {
  const { row, row2 } = FALLBACK.size;
  const list = [agentPort(20, 50818, "t1"), port(14, 1, "Dock", { kind: "app", name: "Dock" })];
  const folded = SIZE.head + row + FOOT_TOP + row + SIZE.edge;
  assert.equal(popupHeight(model({ ports: list }), FALLBACK.size), folded);
  assert.equal(popupHeight(model({ ports: list, open: "agents" }), FALLBACK.size), folded + row2 + BLOCK.mb);
  assert.equal(popupHeight(model({ ports: [] }), FALLBACK.size), SIZE.head + row + SIZE.edge);
  assert.deepEqual(BLOCK, { mx: 6, mb: 6, line: 1 });
});

test("the scrolled part is capped; the fold cells' row is added below it", () => {
  const many = Array.from({ length: 40 }, (_, i) => port(10, 3000 + i, "node", sess("t1")));
  assert.equal(popupHeight(model({ ports: many }), FALLBACK.size), SIZE.head + SIZE.maxList + SIZE.edge);
  const withApp = [...many, port(14, 1, "Dock", { kind: "app", name: "Dock" })];
  assert.equal(popupHeight(model({ ports: withApp }), FALLBACK.size), SIZE.head + SIZE.maxList + FOOT_TOP + FALLBACK.size.row + SIZE.edge);
});

test("one fold is open at a time", () => {
  const list = [agentPort(20, 50818, "t1"), port(14, 1, "Dock", { kind: "app", name: "Dock" })];
  assert.deepEqual(model({ ports: list, open: "apps" }).folds.map((f) => [f.key, f.open, f.rows.length]), [["agents", false, 0], ["apps", true, 1]]);
});

test("with the window's viewport the popup's right edge is the work area's right edge, whichever button opened it", () => {
  const vp = { width: 1728, height: 1000 };
  assert.equal(popupAt({ x: 900, y: 700, width: 38, height: 24 }, { width: 420, height: 200 }, 1, vp).x, 1728 - 48 - 420);
  assert.ok(Math.abs(popupAt({ x: 1200, y: 700, width: 38, height: 24 }, { width: 420, height: 200 }, 1.1, vp).x - (1728 - (48 + 420) * 1.1)) < 1e-9);
});
