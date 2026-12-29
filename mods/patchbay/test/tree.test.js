import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { mergeSessions } from "../lib/session-merge.js";
import { buildSidebar, nextTarget, waitingRows, toggleView, summary, underRoots, plainLine, TABS, rowLine, buildStatus, startTab, pinnedSessions, OTHER } from "../lib/tree.js";
import { peekRow } from "../lib/peek.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "root", name: "Eastley", type: "code-product", folder: "~/IdeaProjects/Eastley" },
    { id: "backend", name: "backend", type: "code-product", folder: "~/IdeaProjects/Eastley/Eastley-backend",
      worktreeRoots: ["~/.herdr-worktrees/Eastley-backend/"] } ] },
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC",
      repos: ["~/IdeaProjects/Ashdown/patrons-SVC"], worktreeRoots: ["~/orca/workspaces/patrons-OPC"] } ] } ] }), "/Users/a");

const S = (id, task, state, lastAt) => ({
  id, agent: "claude", name: `n-${id}`, task, worldId: "sh", projectId: "patrons",
  cwd: "/Users/a/IdeaProjects/Ashdown/patrons-OPC", cwdExists: true, branch: null, lastAt, state,
  blocking: false, position: "tab", archived: false, children: [], question: null,
});

test("auto grouping needs two live sessions of one task", () => {
  const w = buildSidebar([S("a","AB-1","working",30), S("b","AB-1","idle",20), S("c","AB-2","idle",10)], CFG, "patrons");
  const items = w.find(x => x.id === "sh").projects[0].items;
  assert.equal(items[0].kind, "group"); assert.equal(items[0].sessions.length, 2); assert.equal(items[1].kind, "session");
});
test("sleeping and lost are folded, archived are gone", () => {
  const p = buildSidebar([S("a","AB-1","sleeping",1), S("b",null,"lost",1), { ...S("c",null,"idle",1), archived: true }], CFG, "patrons").find(x => x.id === "sh").projects[0];
  assert.equal(p.items.length, 0); assert.equal(p.sleeping, 2);
});
const ER = (id, projectId, state = "idle", lastAt = 1) => ({ ...S(id, null, state, lastAt), worldId: "fw", projectId, cwd: "/Users/a/IdeaProjects/Eastley" });

test("only the current project is open", () => {
  const fw = buildSidebar([ER("r", "root"), ER("b", "backend")], CFG, "backend").find(x => x.id === "fw");
  assert.deepEqual(fw.projects.map(p => p.open), [false, true]);
});
test("counts roll up to the world and skip seen", () => {
  const sh = buildSidebar([S("a",null,"waiting",1), S("b",null,"seen",1), S("c",null,"working",1)], CFG, null).find(x => x.id === "sh");
  assert.deepEqual(sh.counts, { waiting: 1, working: 1, done: 0 });
});
const HIDE = { ...CFG, sidebar: { ...CFG.sidebar, hidePreviews: true } };

test("grouping always and never", () => {
  const cfg = (g) => parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "sh", name: "A", projects: [{ id: "patrons", name: "p", grouping: g }] }] }), "/Users/a");
  const ss = [S("a","AB-1","idle",2), S("b","AB-1","idle",1), S("c",null,"idle",3)];
  const always = buildSidebar([S("a","AB-1","idle",2), S("c",null,"idle",3)], cfg("always"), null)[0].projects[0].items;
  assert.deepEqual(always.map(i => i.kind), ["session", "group"]);
  const never = buildSidebar(ss, cfg("never"), null)[0].projects[0].items;
  assert.deepEqual(never.map(i => i.kind), ["session", "session", "session"]);
});
test("group lastAt orders items and sessions inside sort desc; sleeping not counted toward grouping", () => {
  const p = buildSidebar([S("a","AB-1","idle",5), S("b","AB-1","idle",50), S("c",null,"idle",20), S("d","AB-2","idle",9), S("e","AB-2","sleeping",99)], CFG, null).find(x => x.id === "sh").projects[0];
  assert.deepEqual(p.items.map(i => i.kind === "group" ? "g" : i.session.id), ["g", "c", "d"]);
  assert.deepEqual(p.items[0].sessions.map(s => s.id), ["b", "a"]);
});
test("empty projects and worlds are hidden; no pseudo-world without orphans", () => {
  assert.deepEqual(buildSidebar([], CFG, null), []);
  const w = buildSidebar([ER("b", "backend")], CFG, null);
  assert.deepEqual(w.map(x => x.id), ["fw"]);
  assert.deepEqual(w[0].projects.map(p => p.id), ["backend"]);
  const sleepy = buildSidebar([S("z", null, "sleeping", 1)], CFG, null);
  assert.deepEqual(sleepy.map(x => x.id), ["sh"], "a folded session still keeps its project");
});
test("sessions without a project (no world, or a project the config does not know) go to a trailing pseudo-world", () => {
  const o = { ...S("o", null, "waiting", 1), worldId: null, projectId: null };
  const stale = { ...S("s", null, "working", 2), projectId: "nope" };
  const w = buildSidebar([o, stale, { ...o, id: "x", archived: true }], CFG, null);
  const last = w[w.length - 1];
  assert.equal(last.id, null); assert.equal(last.collapsed, false);
  assert.equal(last.projects[0].id, null); assert.equal(last.projects[0].open, true);
  assert.equal(last.projects[0].items.length, 2);
  assert.deepEqual(last.counts, { waiting: 1, working: 1, done: 0 });
});
test("status lines: a done row says its outcome, not a question", () => {
  const m = buildStatus([{ ...S("d1","AB-1","done",9), question: "x" }, { ...S("s1",null,"seen",8), question: "q" }], CFG);
  const by = Object.fromEntries(m.groups.flatMap((g) => g.rows).map((r) => [r.sessionId, r]));
  assert.equal(by.d1.line, null); assert.equal(by.d1.name, "n-d1"); assert.equal(by.s1.line, "q");
});

const SH = (address, spaceName, title) => ({ address, tab: `tb-${address}`, space: "sp", spaceName, cwd: "/tmp", title, shown: false });

test("shells go to their space's project after the sessions and are not counted, in counts or in total (the live sessions listed)", () => {
  const w = buildSidebar([S("a", null, "working", 5)], CFG, null, [SH("t1", "patrons-OPC", "zsh"), SH("t2", "vpn", "zsh")]);
  const p = w.find(x => x.id === "sh").projects[0];
  assert.deepEqual(p.items.map(i => i.kind), ["session", "shell"]);
  assert.equal(p.items[1].shell.address, "t1");
  assert.deepEqual(p.counts, { waiting: 0, working: 1, done: 0 });
  assert.equal(p.total, 1);
  const other = w[w.length - 1];
  assert.equal(other.id, null); assert.deepEqual(other.projects[0].items.map(i => i.shell.address), ["t2"]);
  assert.deepEqual(other.counts, { waiting: 0, working: 0, done: 0 });
});

test("collapsed projects and worlds come from the view; opened ones beat expandOnlyCurrent", () => {
  const ss = [ER("r", "root"), ER("b", "backend"), S("a", null, "idle", 1)];
  const view = { collapsedWorlds: ["sh"], collapsedProjects: ["backend"], openedWorlds: [], openedProjects: ["root"] };
  const w = buildSidebar(ss, CFG, "backend", [], view);
  const fw = w.find(x => x.id === "fw");
  assert.deepEqual(fw.projects.map(p => p.open), [true, false]);
  assert.equal(fw.collapsed, false);
  assert.equal(w.find(x => x.id === "sh").collapsed, true);
  const cfgCollapsed = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "sh", name: "A", collapsed: true, projects: [{ id: "patrons", name: "p" }] }] }), "/Users/a");
  assert.equal(buildSidebar([S("a", null, "idle", 1)], cfgCollapsed, null)[0].collapsed, true);
  assert.equal(buildSidebar([S("a", null, "idle", 1)], cfgCollapsed, null, [], { openedWorlds: ["sh"] })[0].collapsed, false);
});

test("the pseudo-world's world and project have the key OTHER, and can be collapsed by it", () => {
  const o = { ...S("o", null, "idle", 1), worldId: null, projectId: null };
  const w = buildSidebar([o], CFG, null, [], { collapsedWorlds: [":other"], collapsedProjects: [":other"] });
  assert.equal(w[0].key, ":other"); assert.equal(w[0].collapsed, true); assert.equal(w[0].projects[0].open, false);
  assert.equal(w[0].projects[0].key, ":other");
  assert.equal(OTHER, ":other");
});

test("toggleView closes into collapsed and opens into opened, and gives a new view back", () => {
  const v0 = { collapsedWorlds: [], collapsedProjects: ["x"], openedWorlds: [], openedProjects: [] };
  const v1 = toggleView(v0, "project", "x", false);
  assert.deepEqual(v1.collapsedProjects, []); assert.deepEqual(v1.openedProjects, ["x"]);
  const v2 = toggleView(v1, "project", "x", true);
  assert.deepEqual(v2.collapsedProjects, ["x"]); assert.deepEqual(v2.openedProjects, []);
  const v3 = toggleView(v2, "world", "sh", true);
  assert.deepEqual(v3.collapsedWorlds, ["sh"]); assert.deepEqual(v0.collapsedProjects, ["x"]);
});

test("summary: the most urgent state and its count", () => {
  assert.deepEqual(summary({ waiting: 1, working: 2, done: 3 }), { state: "waiting", n: 1 });
  assert.deepEqual(summary({ waiting: 0, working: 2, done: 3 }), { state: "working", n: 2 });
  assert.deepEqual(summary({ waiting: 0, working: 0, done: 3 }), { state: "done", n: 3 });
  assert.equal(summary({ waiting: 0, working: 0, done: 0 }), null);
});

test("worktree: a session whose dir (the agent's own folder), else cwd, lies under its project's worktreeRoots (as parseConfig gives them, the trailing slash gone); a copy, the input untouched; the project's worktrees count (the folded row's branch mark) is of its listed sessions only", () => {
  assert.equal(underRoots("/w/patrons-OPC/ab-1", ["/w/patrons-OPC"]), true);
  assert.equal(underRoots("/w/patrons-OPC", ["/w/patrons-OPC"]), true);
  assert.equal(underRoots("/w/patrons-OPC-2", ["/w/patrons-OPC"]), false);
  assert.equal(underRoots(null, ["/w"]), false);
  const wt = { ...S("w", null, "idle", 2), cwd: "/Users/a/orca/workspaces/patrons-OPC/ab-1" };
  const p = buildSidebar([wt, S("m", null, "idle", 1)], CFG, "patrons").find(x => x.id === "sh").projects[0];
  assert.deepEqual(p.items.map(i => [i.session.id, i.session.worktree]), [["w", true], ["m", false]]);
  assert.equal(p.total, 2);
  assert.equal(p.worktrees, 1);
  assert.equal(wt.worktree, undefined);
  assert.deepEqual(CFG.worlds[0].projects[1].worktreeRoots, ["/Users/a/.herdr-worktrees/Eastley-backend"]);
  const be = buildSidebar([{ ...ER("d", "backend"), cwd: "/Users/a/IdeaProjects/Eastley/Eastley-backend", dir: "/Users/a/.herdr-worktrees/Eastley-backend/x" },
    { ...ER("z", "backend", "sleeping"), cwd: "/Users/a/.herdr-worktrees/Eastley-backend/y" }], CFG, null).find(x => x.id === "fw").projects[0];
  assert.deepEqual(be.items.map(i => [i.session.id, i.session.worktree]), [["d", true]]);
  assert.equal(be.worktrees, 1, "a sleeping session in a worktree is not counted");
});

test("pinnedSessions: each with worktree and its project's name (its id without one; null for Other)", () => {
  const pin = (id, at, extra) => ({ ...S(id, null, "idle", 1), pinnedAt: at, ...extra });
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "w", name: "W", projects: [
    { id: "p1", name: "", folder: "/p1", worktreeRoots: ["/wt/p1"] }] }] }), "/Users/a");
  const got = pinnedSessions([pin("a", 2, { projectId: "p1", cwd: "/p1", dir: "/wt/p1/x" }), pin("b", 1, { worldId: null, projectId: null })], cfg);
  assert.deepEqual(got.map((s) => [s.id, s.project, s.worktree]), [["b", null, false], ["a", "p1", true]]);
});

const W = (id, extra) => ({ ...S(id, null, "waiting", 1), blocking: true, ...extra });
test("status lines: question, command, permission, subagent, outcome", () => {
  const m = buildStatus([
    W("ask", { waitingFor: "ask", question: "Какую схему?", lastAt: 1 }),
    W("cmd", { waitingFor: "permission", command: "git push origin x", lastAt: 2 }),
    W("perm", { waitingFor: "permission", command: null, lastAt: 3 }),
    W("sub", { waitingFor: "subagent", question: null, lastAt: 4 }),
    { ...S("guess", null, "waiting", 5), question: "Коммитить?" },
    { ...S("done", null, "done", 6), outcome: "PR ready, CI green" },
  ], CFG);
  const by = Object.fromEntries(m.groups.flatMap((g) => g.rows).map((c) => [c.sessionId, [c.lineKind, c.line]]));
  assert.deepEqual(by, {
    ask: ["question", "Какую схему?"], cmd: ["command", "git push origin x"], perm: ["permission", null],
    sub: ["subagent", null], guess: ["question", "Коммитить?"], done: ["outcome", "PR ready, CI green"],
  });
  const hidden = buildStatus([W("cmd", { waitingFor: "permission", command: "rm -rf x" }), W("sub", { waitingFor: "subagent" }),
    { ...S("done", null, "done", 6), outcome: "secret" }], HIDE);
  for (const c of hidden.groups.flatMap((g) => g.rows)) { assert.equal(c.line, null); assert.equal(c.lineKind, null); }
});
test("buildStatus without t: a working session's activity goes to live as the key itself, not to its second line", () => {
  const m = buildStatus([{ ...S("w", null, "working", 1), activity: { key: "read", params: { name: "x" } } }], CFG);
  assert.equal(m.groups[0].rows[0].live, "chat.doing.read");
  assert.equal(m.groups[0].rows[0].lineKind, null);
});
test("waitingRows: the Status model's waiting rows, in their order; none without the group", () => {
  const m = buildStatus([S("a", null, "waiting", 2), S("b", null, "waiting", 1), S("d", null, "done", 0)], CFG);
  assert.deepEqual(waitingRows(m).map((r) => r.sessionId), ["b", "a"]);
  assert.deepEqual(waitingRows(buildStatus([S("d", null, "done", 0)], CFG)), []);
  assert.deepEqual(waitingRows(undefined), []);
});
test("next: the first waiting row, then the one after the shown one, round", () => {
  const m = buildStatus([W("a", { tab: "ta", lastAt: 1 }), { ...S("b", null, "waiting", 2), tab: "tb" },
    { ...S("c", null, "waiting", 3), tab: "tc" }, { ...S("d", null, "done", 0), tab: "td" }], CFG);
  assert.equal(nextTarget(m).sessionId, "a");
  assert.equal(nextTarget(m, "a").sessionId, "b");
  assert.equal(nextTarget(m, "c").sessionId, "a");
  assert.equal(nextTarget(m, "d").sessionId, "a");
  const nw = buildStatus([S("x", null, "waiting", 1), S("y", null, "waiting", 2)].map((s) => ({ ...s, tab: `t${s.id}` })), CFG, { order: "newest" });
  assert.equal(nextTarget(nw).sessionId, "y", "the Status order: newest first");
  assert.equal(nextTarget(buildStatus([S("d", null, "done", 0)], CFG)), null);
  assert.equal(nextTarget(buildStatus([{ ...S("x", null, "waiting", 0), tab: null }], CFG)), null);
});

test("plainLine: an agent's markdown as one plain line: table cells' words (separator rows gone), no fences, headings, quotes, list marks, emphasis or backticks, links and images to their text; null when nothing is left", () => {
  assert.equal(plainLine("| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |"), "A B 1 2 3 4");
  assert.equal(plainLine("**bold** and *it* and _em_ and ~~old~~"), "bold and it and em and old");
  assert.equal(plainLine("1. one\n2) two\n![a chart](x.png)"), "one two a chart");
  assert.equal(plainLine("## Итог\n\n**Готово**: см. `main.js` и [PR](https://x/1).\n\n```js\nconsole.log(1)\n```"),
    "Итог Готово: см. main.js и PR. console.log(1)");
  assert.equal(plainLine("- one\n* two\n> quoted _it_"), "one two quoted it");
  assert.equal(plainLine("   "), null);
  assert.equal(plainLine(null), null);
});

test("plainLine strips emphasis only between non-word, non-path characters, so globs (src/**/*.js), snake_case and __init__ stay", () => {
  assert.equal(plainLine("glob src/**/*.js and lib/**/*.ts"), "glob src/**/*.js and lib/**/*.ts");
  assert.equal(plainLine("my_var_name and __init__.py"), "my_var_name and __init__.py");
});

test("status lines are plain: a done row's table outcome, a question in bold", () => {
  const m = buildStatus([{ ...S("d", null, "done", 1), outcome: "| A | B |\n|---|---|\n| 1 | 2 |" },
    { ...S("w", null, "waiting", 2), question: "**Коммитить?**" }], CFG);
  const by = Object.fromEntries(m.groups.flatMap((g) => g.rows).map((c) => [c.sessionId, c.line]));
  assert.equal(by.d, "A B 1 2");
  assert.equal(by.w, "Коммитить?");
});

const tr = (key, params) => key + (params ? `:${JSON.stringify(params)}` : "");
const ids = (rows) => rows.map((r) => r.sessionId);
const gid = (m) => m.groups.map((g) => g.id);

test("TABS: the sidebar's views in the tab bar's order", () => assert.deepEqual(TABS, ["worlds", "status"]));

test("rowLine: waiting/done/seen as cardLine (a seen row with an outcome and no question says the outcome), working from activity, idle outcome", () => {
  assert.deepEqual(rowLine({ state: "waiting", question: "**ok?**" }, tr), { kind: "question", line: "ok?" });
  assert.deepEqual(rowLine({ state: "waiting", waitingFor: "permission", command: "ls" }, tr), { kind: "command", line: "ls" });
  assert.deepEqual(rowLine({ state: "done", outcome: "# Done" }, tr), { kind: "outcome", line: "Done" });
  assert.deepEqual(rowLine({ state: "seen", outcome: "fin" }, tr), { kind: "outcome", line: "fin" });
  assert.deepEqual(rowLine({ state: "seen", outcome: "fin", question: "q?" }, tr), { kind: "question", line: "q?" });
  assert.deepEqual(rowLine({ state: "working", activity: { key: "read", params: { name: "tree.js" } } }, tr),
    { kind: "activity", line: 'chat.doing.read:{"name":"tree.js"}' });
  assert.equal(rowLine({ state: "working", activity: null }, tr), null);
  assert.deepEqual(rowLine({ state: "idle", outcome: "all **good**" }, tr), { kind: "outcome", line: "all good" });
  assert.equal(rowLine({ state: "idle", outcome: null }, tr), null);
});

test("buildStatus: empty input", () => {
  assert.deepEqual(buildStatus([], CFG, { t: tr }), { count: 0, groups: [], sleeping: 0 });
});

test("buildStatus: group order, free = idle + seen, empty groups omitted, sleeping + lost counted", () => {
  const m = buildStatus([S("i", null, "idle", 1), S("s", null, "seen", 2), S("w", null, "working", 3), S("d", null, "done", 4),
    S("q", null, "waiting", 5), S("z", null, "sleeping", 6), S("l", null, "lost", 7), { ...S("x", null, "waiting", 8), archived: true }], CFG, { t: tr });
  assert.deepEqual(gid(m), ["waiting", "done", "working", "free"]);
  assert.deepEqual(ids(m.groups[3].rows), ["s", "i"]);
  assert.equal(m.count, 1); assert.equal(m.sleeping, 2);
  assert.deepEqual(gid(buildStatus([S("w", null, "working", 1)], CFG, { t: tr })), ["working"]);
});

test("buildStatus: waiting order blocking first, then oldest or newest; done, working and free always newest first", () => {
  const ss = [S("a", null, "waiting", 1), S("b", null, "waiting", 3), { ...S("c", null, "waiting", 2), blocking: true },
    S("d1", null, "done", 1), S("d2", null, "done", 2), S("w1", null, "working", 1), S("w2", null, "working", 2),
    S("f1", null, "idle", 1), S("f2", null, "seen", 2)];
  const old = buildStatus(ss, CFG, { t: tr });
  assert.deepEqual(ids(old.groups[0].rows), ["c", "a", "b"]);
  assert.deepEqual(ids(old.groups[1].rows), ["d2", "d1"]);
  assert.deepEqual(ids(old.groups[2].rows), ["w2", "w1"]);
  assert.deepEqual(ids(old.groups[3].rows), ["f2", "f1"]);
  const nw = buildStatus(ss, CFG, { order: "newest", t: tr });
  assert.deepEqual(ids(nw.groups[0].rows), ["c", "b", "a"]);
  assert.deepEqual(ids(nw.groups[1].rows), ["d2", "d1"]);
});

test("buildStatus: row shape (projectId for the session menu's Move list; no blocking, it only orders the waiting group), project name, hue, dismissable only on a done row (its cross), tab", () => {
  const m = buildStatus([{ ...S("a", null, "done", 5), tab: "t1", outcome: "fin" }, { ...S("b", null, "seen", 4), question: "q?" },
    { ...S("c", null, "idle", 3), worldId: null, projectId: null }, S("d", null, "working", 2)], CFG, { t: tr });
  const rows = Object.fromEntries(m.groups.flatMap((g) => g.rows).map((r) => [r.sessionId, r]));
  assert.deepEqual(rows.a, { sessionId: "a", tab: "t1", state: "done", name: "n-a", project: "patrons", hue: 305,
    projectId: "patrons", worldId: "sh", shown: false, line: "fin", lineKind: "outcome", since: 5, dismissable: true });
  assert.equal(buildStatus([{ ...S("e", null, "idle", 1), shown: true }], CFG).groups[0].rows[0].shown, true);
  assert.equal(rows.b.dismissable, false, "seen: no cross, only done has one");
  assert.equal(rows.c.dismissable, false); assert.equal(rows.d.dismissable, false);
  assert.equal(rows.c.project, null); assert.equal(rows.c.hue, null); assert.equal(rows.c.worldId, null); assert.equal(rows.d.tab, null);
  assert.equal(rows.d.line, null); assert.equal(rows.d.lineKind, null);
});

test("buildStatus: hidePreviews nulls lines", () => {
  const ss = [{ ...S("a", "AB-7", "waiting", 1), question: "secret?" }, S("b", null, "waiting", 2)];
  const h = buildStatus(ss, { ...CFG, sidebar: { ...CFG.sidebar, hidePreviews: true } }, { t: tr });
  assert.ok(h.groups[0].rows.every((r) => r.line === null));
  assert.equal(buildStatus(ss, CFG, { t: tr }).groups[0].rows.find((r) => r.sessionId === "a").line, "secret?");
});

test("startTab: the configured tab, else the stored one, else worlds; \"last\", a missing or an unknown startTab fall through to the stored tab; the removed agents view stands for status", () => {
  const c = (tab) => ({ sidebar: { startTab: tab } });
  assert.equal(startTab(c("status"), "worlds"), "status");
  assert.equal(startTab(c("agents"), "worlds"), "status", "the removed Agents view stands for status");
  for (const v of ["last", undefined, "bogus"]) {
    assert.equal(startTab(c(v), "status"), "status");
    assert.equal(startTab(c(v), "agents"), "status");
    assert.equal(startTab(c(v), "nope"), "worlds");
    assert.equal(startTab(c(v), undefined), "worlds");
  }
  assert.equal(startTab({}, "status"), "status");
});

test("Status rows: a project without a name is named by its id; none configured, null", () => {
  const cfg = { worlds: [{ id: "w", hue: 10, projects: [{ id: "p1", name: "" }, { id: "p2" }] }] };
  const ss = [{ ...S("a", null, "working", 2), projectId: "p1" }, { ...S("b", null, "idle", 1), projectId: "p2" },
    { ...S("c", null, "idle", 0), worldId: null, projectId: null }];
  const st = Object.fromEntries(buildStatus(ss, cfg).groups.flatMap((g) => g.rows).map((r) => [r.sessionId, r.project]));
  assert.deepEqual(st, { a: "p1", b: "p2", c: null });
});

test("status groups go Решить, Готово, Работают, Свободны", () => {
  const m = buildStatus([S("w","AB-1","waiting",4), S("d","AB-2","done",3), S("r","AB-3","working",2), S("f",null,"idle",1)], CFG);
  assert.deepEqual(m.groups.map((g) => g.id), ["waiting", "done", "working", "free"]);
});

test("a held session keeps its group while shown", () => {
  const m = buildStatus([S("a","AB-1","working",4), S("b","AB-2","working",3)], CFG, { hold: { id: "a", group: "waiting" } });
  const waiting = m.groups.find((g) => g.id === "waiting");
  assert.deepEqual(waiting.rows.map((r) => [r.sessionId, r.state, r.held]), [["a", "working", true]]);
  assert.deepEqual(m.groups.find((g) => g.id === "working").rows.map((r) => r.sessionId), ["b"]);
  assert.equal(m.count, 0);
});

test("a held session that went to sleep is not shown", () => {
  const m = buildStatus([S("a","AB-1","sleeping",4)], CFG, { hold: { id: "a", group: "done" } });
  assert.deepEqual(m.groups, []);
  assert.equal(m.sleeping, 1);
});

test("a hold without a group leaves the session in its own group", () => {
  const m = buildStatus([S("a","AB-1","working",4)], CFG, { hold: { id: "a", group: null } });
  assert.deepEqual(m.groups.map((g) => [g.id, g.rows[0].held]), [["working", undefined]]);
});

test("the wait badge and the next waiting follow the live state: a held row that no longer waits is neither counted nor a target", () => {
  const T = (id, state, lastAt) => ({ ...S(id, null, state, lastAt), tab: `t-${id}` });
  const m = buildStatus([T("a", "waiting", 1), T("h", "working", 2), T("b", "waiting", 3)], CFG, { hold: { id: "h", group: "waiting" } });
  assert.deepEqual(ids(m.groups[0].rows), ["a", "h", "b"]);
  assert.equal(m.count, 2);
  assert.deepEqual(ids(waitingRows(m)), ["a", "b"]);
  assert.equal(nextTarget(m, "h").sessionId, "b");
  assert.equal(nextTarget(m, "b").sessionId, "a");
  assert.equal(nextTarget(m, "a").sessionId, "b");
  const alone = buildStatus([T("h", "working", 2)], CFG, { hold: { id: "h", group: "waiting" } });
  assert.equal(nextTarget(alone, "h"), null);
});

test("a held row that still waits is counted and is a target", () => {
  const T = (id, state, lastAt) => ({ ...S(id, null, state, lastAt), tab: `t-${id}` });
  const m = buildStatus([T("h", "waiting", 2)], CFG, { hold: { id: "h", group: "waiting" } });
  assert.equal(m.count, 1);
  assert.equal(nextTarget(m, "h").sessionId, "h");
});

const merged = (text, status, over = {}) => mergeSessions([{ id: "s1", agent: "claude", cwd: "/x", firstAt: 1, lastAt: 100, lastAssistantText: text,
  lastAssistantAt: 100, lastUserAt: 50, pendingAsk: false, turns: 1, ...over }], { version: 1, records: { s1: { position: "tab", archived: false,
  seenAt: 0, dismissedAt: 0 } } }, { s1: { status, tab: "t1" } }, { config: CFG, exists: () => true, now: 200 });
const fullOf = (sessions, config = CFG) => peekRow(sessions[0], config, (k) => k);

test("a long reply of several paragraphs reaches the hover card whole, paragraph breaks kept, code dropped, markdown plain", () => {
  const first = `${"Прогнала миграцию V42 на стенде и проверила все полки зала, ".repeat(3)}замечаний нет.`;
  const second = `${"Остались **два** вопроса по откату и по индексу на user_id, ".repeat(2)}какой путь берём?`;
  const reply = `${first}\n\n\u0060\u0060\u0060sql\nselect 1;\n\u0060\u0060\u0060\n\n${second}`;
  assert.ok(reply.length > 300);
  const s = merged(reply, "idle");
  assert.equal(s[0].state, "waiting");
  assert.ok(s[0].question.length <= 120, "the second line stays capped");
  assert.equal(fullOf(s).full, `${first}\n\n${second.replaceAll("**два**", "два")}`);
  assert.equal(fullOf(s, HIDE).full, null);
});

test("the Status model never makes a whole reply plain: thirty of them on every render took more than the 50 ms Herdr gives one; only the opened card does", () => {
  const read = [];
  const withReply = (id) => ({ ...S(id, null, "idle", 3), outcome: "fin", get said() { read.push(id); return "All of it."; } });
  buildStatus([withReply("a"), withReply("b")], CFG);
  assert.deepEqual(read, []);
  assert.equal(peekRow(withReply("b"), CFG, (k) => k).full, "All of it.");
  assert.deepEqual(read, ["b"]);
});

test("a bulleted list in the hover card keeps one item per line, marks stripped, while the paragraph break stays", () => {
  const reply = "Сделано:\n\n- **первое** дело\n- второе `дело`\n- третье [дело](x)\n\nИтог.";
  assert.equal(fullOf(merged(reply, "idle")).full, "Сделано:\n\nпервое дело\nвторое дело\nтретье дело\n\nИтог.");
});

test("the card's text: the ask's own text, the command for a permission; a working row's activity is in its live line", () => {
  assert.equal(fullOf(merged("Пишу.", "idle", { pendingAsk: true, askText: "Какую схему взять?" })).full, "Какую схему взять?");
  assert.equal(fullOf(merged("Пишу.", "blocked", { pendingTool: "npm test" })).full, "npm test");
  const working = buildStatus([{ ...S("w", null, "working", 3), activity: { key: "read", params: { name: "x" } }, turnAt: 7 }], CFG).groups[0].rows[0];
  assert.deepEqual([working.live, working.turnAt], ["chat.doing.read", 7]);
});

test("a session idle in Herdr while a background helper still runs is working; a finished helper changes nothing", () => {
  const helper = (state) => ({ id: "t1", kind: "task", name: "Wire epic groups", state });
  const withHelper = (state) => mergeSessions([{ id: "s1", agent: "claude", cwd: "/x", firstAt: 1, lastAt: 100, lastAssistantText: "Запустил помощника.",
    lastAssistantAt: 100, lastUserAt: 50, pendingAsk: false, turns: 1 }], { version: 1, records: { s1: { position: "tab", archived: false, seenAt: 150, dismissedAt: 0 } } },
  { s1: { status: "idle", tab: "t1", children: [helper(state)] } }, { config: CFG, exists: () => true, now: 200 })[0];
  assert.equal(withHelper("working").state, "working");
  assert.equal(withHelper("done").state, "idle");
});

test("a working row without its own activity says how many helpers work; its own activity wins", () => {
  const kids = [{ id: "a", state: "working" }, { id: "b", state: "working" }, { id: "c", state: "done" }];
  assert.deepEqual(rowLine({ ...S("w", null, "working", 1), children: kids }, tr), { kind: "helpers", line: "status.helpers:{\"n\":2}" });
  assert.equal(rowLine({ ...S("w", null, "working", 1), activity: { key: "read", params: {} }, children: kids }, tr).kind, "activity");
  assert.equal(rowLine({ ...S("w", null, "working", 1), children: [] }, tr), null);
});
