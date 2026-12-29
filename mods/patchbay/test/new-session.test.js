import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseConfig } from "../lib/config.js";
import { claimRecord, unpinAutoRecords, ensureRecords } from "../lib/store.js";
import {
  slug, planSession, defaultFrom, defaultWhere, projectChoices, spaceForProject, placeTab, agentCwds, matchPending, ownNewTab, tilde, freshRequest, canWorktree, filterChoices,
} from "../lib/new-session.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC" } ] },
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "backend", name: "backend", type: "code-product", folder: "~/IdeaProjects/Eastley/backend" },
    { id: "notes", name: "notes", type: "no-git", folder: "~/notes" } ] } ] }), HOME);

const PROGRAMS = [
  { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
  { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true },
  { key: "opencode", name: "opencode", run: ["opencode"], installed: false },
];
const EX = (extra = {}) => ({ home: HOME, branches: ["main", "feature/old"], current: "main", sessions: [], programs: PROGRAMS, ...extra });

test("plan: Claude starts on the default model and effort (config.chat); another agent without them", () => {
  const withProjects = { ...CFG, chat: { ...CFG.chat, defaultModel: "sonnet", defaultEffort: "low" } };
  assert.deepEqual(planSession({ name: "n", projectId: "patrons", where: "project" }, withProjects, EX()).agentArgv,
    ["claude", "--model", "sonnet", "--effort", "low", "--name", "n"]);
  assert.deepEqual(planSession({ name: "n", projectId: "patrons", where: "project", agent: "codex" }, withProjects, EX()).agentArgv,
    ["codex", "--no-daemon"]);
});

test("plan: the session's name becomes the agent's own session name, so the agent's resume list finds it; no name, no flag; a resumed conversation keeps the name it has", () => {
  const argv = (input) => planSession({ projectId: "patrons", where: "project", ...input }, CFG, EX()).agentArgv;
  assert.deepEqual(argv({ name: " Fix login " }), ["claude", "--name", "Fix login"]);
  assert.deepEqual(argv({ name: " " }), ["claude"]);
  assert.deepEqual(argv({ name: "Fix login", agent: "codex" }), ["codex", "--no-daemon"]);
  const resumed = argv({ name: "Fix login", resume: { agent: "claude", id: "0a1b2c3d-0000-4000-8000-000000000001" } });
  assert.equal(resumed.includes("--name"), false);
  assert.equal(resumed.includes("--resume"), true);
});

test("slug: lower case, runs of other characters become one dash, none at the ends", () => {
  assert.equal(slug("CSV export"), "csv-export");
  assert.equal(slug("  Fix: login / SSO!! "), "fix-login-sso");
  assert.equal(slug("Реализация AB-2047"), "ab-2047");
  assert.equal(slug("Реализация"), "");
});

test("worktree: branch from the name, path under ~/.herdr/worktrees/<repo>/, from main", () => {
  const p = planSession({ name: "CSV export", projectId: "backend", where: "worktree" }, CFG, EX());
  assert.deepEqual(p.createWorktree, { repo: `${HOME}/IdeaProjects/Eastley/backend`,
    path: `${HOME}/.herdr/worktrees/backend/csv-export`, branch: "csv-export", from: "main" });
  assert.equal(p.cwd, `${HOME}/.herdr/worktrees/backend/csv-export`);
  assert.deepEqual(p.agentArgv, ["claude", "--name", "CSV export"]);
  assert.deepEqual(p.record, { name: "CSV export", task: null, projectId: "backend" });
  assert.equal(p.warn, undefined);
});

test("worktree: Ashdown's path is under the repo folder's name, patrons-OPC", () => {
  const p = planSession({ name: "Dalford", projectId: "patrons", where: "worktree", branch: "feature/AB-2040-dalford" },
    CFG, EX());
  assert.ok(p.cwd.startsWith(`${HOME}/.herdr/worktrees/patrons-OPC/`), p.cwd);
  assert.equal(p.cwd, `${HOME}/.herdr/worktrees/patrons-OPC/feature/AB-2040-dalford`);
  assert.equal(p.record.task, "AB-2040");
});

test("worktree: a branch that exists already is an error", () => {
  assert.deepEqual(planSession({ name: "Old", projectId: "backend", where: "worktree", branch: "feature/old" }, CFG, EX()),
    { error: "branch-exists" });
  assert.deepEqual(planSession({ name: "main", projectId: "backend", where: "worktree" }, CFG, EX()),
    { error: "branch-exists" });
});

test("worktree: from defaults to main, else master, else HEAD; a given one is kept", () => {
  const from = (branches, input = {}) =>
    planSession({ name: "x y", projectId: "backend", where: "worktree", ...input }, CFG, EX({ branches })).createWorktree.from;
  assert.equal(from(["master", "main"]), "main");
  assert.equal(from(["master"]), "master");
  assert.equal(from([]), "HEAD");
  assert.equal(from(["main"], { from: "origin/release" }), "origin/release");
});

test("worktree: a branch name comes from origin when origin has it (a local copy is often weeks behind), else the local branch; anything else typed as it is; a project base neither has is an error, never a silent other base; nothing given: origin/HEAD before main; defaultFrom, shown next to Create from, the same", () => {
  const cfg = (baseBranch) => parseConfig(JSON.stringify({ worlds: [{ id: "w", projects: [
    { id: "p", folder: "~/IdeaProjects/patrons-OPC", ...(baseBranch ? { baseBranch } : {}) }] }] }), HOME);
  const plan = (ex, { input = {}, base } = {}) => planSession({ name: "x y", projectId: "p", where: "worktree", ...input }, cfg(base), EX(ex));
  const from = (...a) => plan(...a).createWorktree.from;
  const git = { branches: ["main", "master", "develop"], remotes: ["master", "develop", "release"], originHead: "master" };
  assert.equal(from(git), "origin/master", "nothing given: origin/HEAD's branch, not a stale local main (once an empty GitLab main)");
  assert.equal(from(git, { base: "develop" }), "origin/develop", "the project's base: from origin when origin has it");
  assert.equal(from({ ...git, remotes: [] }, { base: "develop" }), "develop", "the project's base: else the local branch");
  assert.deepEqual(plan(git, { base: "staging" }), { error: "no-base", base: "staging" }, "a base neither has is said, never swapped for another");
  assert.equal(from(git, { input: { from: "release" }, base: "develop" }), "origin/release", "typed wins over the base, a branch name from origin");
  assert.equal(from(git, { input: { from: "v1.2" }, base: "develop" }), "v1.2", "anything else typed as it is");
  assert.equal(from(git, { input: { from: "origin/develop" } }), "origin/develop");
  assert.equal(from({ branches: ["master", "main"] }), "main", "no remotes known (an old caller): main");
  assert.equal(from({ branches: ["main"], remotes: ["trunk"], originHead: "gone" }), "main", "no origin: main");
  assert.equal(defaultFrom(cfg("develop"), "p", git), "origin/develop");
  assert.equal(defaultFrom(cfg(), "p", git), "origin/master");
  assert.equal(defaultFrom(cfg("staging"), "p", git), null);
  assert.equal(defaultFrom(cfg(), "p", { branches: null }), null);
});

test("worktree: no usable branch, a bad branch or from, a no-git project", () => {
  const plan = (input) => planSession({ projectId: "backend", where: "worktree", ...input }, CFG, EX());
  assert.deepEqual(plan({ name: "Реализация" }), { error: "no-branch" });
  assert.deepEqual(plan({ name: "" }), { error: "no-branch" });
  for (const b of ["-x", "a..b", "a b", "x/", "x.lock", "a//b", "a@{1}", "/x"]) {
    assert.deepEqual(plan({ name: "n", branch: b }), { error: "bad-branch" }, b);
  }
  assert.deepEqual(plan({ name: "n", from: "--orphan" }), { error: "bad-from" });
  assert.deepEqual(planSession({ name: "n", projectId: "notes", where: "worktree" }, CFG, EX()), { error: "no-git" });
});

test("a typed task wins over the branch's", () => {
  const p = planSession({ name: "Fines", projectId: "patrons", where: "worktree", branch: "feature/AB-2001-fines",
    task: " AB-2047 " }, CFG, EX());
  assert.equal(p.record.task, "AB-2047");
});

test("project folder: opens the folder, nothing is created, the name and project are recorded", () => {
  const p = planSession({ name: "Реализация AB-2047", projectId: "patrons", where: "project" }, CFG, EX());
  assert.equal(p.cwd, `${HOME}/IdeaProjects/Ashdown/patrons-OPC`);
  assert.equal(p.createWorktree, null);
  assert.deepEqual(p.record, { name: "Реализация AB-2047", task: null, projectId: "patrons" });
  assert.equal(p.warn, undefined);
});

test("project folder: a typed branch only names the task, and warns when sessions already work in that one folder on another branch", () => {
  const sessions = [{ cwd: `${HOME}/IdeaProjects/Ashdown/patrons-OPC/src`, branch: "main" }];
  const p = planSession({ name: "n", projectId: "patrons", where: "project", branch: "feature/AB-12-x" }, CFG,
    EX({ sessions }));
  assert.equal(p.warn, "shared-folder-other-branch");
  assert.equal(p.record.task, "AB-12");
  assert.equal(planSession({ name: "n", projectId: "patrons", where: "project", branch: "main" }, CFG, EX({ sessions })).warn, undefined, "the same branch: no warning");
  assert.equal(planSession({ name: "n", projectId: "patrons", where: "project" }, CFG, EX({ sessions })).warn, undefined, "no branch asked for: no warning");
  assert.equal(planSession({ name: "n", projectId: "patrons", where: "project", branch: "b" }, CFG,
    EX({ sessions: [{ cwd: `${HOME}/IdeaProjects/Ashdown/patrons-OPC2`, branch: "main" }] })).warn, undefined, "sessions elsewhere: no warning");
});

test("agent: the chosen one or the default, installed; the first message is kept apart", () => {
  const p = planSession({ name: "n", projectId: "patrons", where: "project", agent: "codex", firstMessage: " look " },
    CFG, EX());
  assert.deepEqual(p.agentArgv, ["codex", "--no-daemon"]);
  assert.equal(p.agent, "codex");
  assert.equal(p.firstMessage, "look");
  assert.equal(planSession({ name: "n", projectId: "patrons", where: "project" }, CFG, EX()).firstMessage, null);
  assert.deepEqual(planSession({ name: "n", projectId: "patrons", where: "project", agent: "opencode" }, CFG, EX()),
    { error: "no-agent" });
  assert.deepEqual(planSession({ name: "n", projectId: "patrons", where: "project" }, CFG, EX({ programs: [] })),
    { error: "no-agents" });
});

test("an unknown project is an error; an empty name is fine in the project folder", () => {
  assert.deepEqual(planSession({ name: "n", projectId: "nope", where: "project" }, CFG, EX()), { error: "no-project" });
  assert.deepEqual(planSession({ name: " ", projectId: "patrons", where: "project" }, CFG, EX()).record,
    { name: null, task: null, projectId: "patrons" });
});

test("defaultWhere: a code-product project gets a worktree, others the folder", () => {
  assert.equal(defaultWhere(CFG, "backend"), "worktree");
  assert.equal(defaultWhere(CFG, "patrons"), "project");
  assert.equal(defaultWhere(CFG, "notes"), "project");
  assert.equal(defaultWhere(CFG, "nope"), "project");
});

test("projectChoices: config projects grouped by world", () => {
  assert.deepEqual(projectChoices(CFG), [
    { worldId: "sh", world: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons" }] },
    { worldId: "fw", world: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend" }, { id: "notes", name: "notes" }] },
  ]);
});

test("spaceForProject: the space named after the project id or folder, local, else the fallback", () => {
  const spaces = [{ id: "s1", name: "misc", machine: null }, { id: "s2", name: "patrons-opc", machine: null },
    { id: "s3", name: "backend", machine: "vps" }];
  assert.equal(spaceForProject(spaces, CFG, "patrons", "s1"), "s2");
  assert.equal(spaceForProject(spaces, CFG, "backend", "s1"), "s1");
  assert.equal(spaceForProject(spaces, CFG, "notes", null), null);
});

test("placeTab: the project's space; a new space named by its id when it has none (so the next session finds it), never a tab among another project's; no project: where args say", () => {
  const spaces = [{ id: "s1", name: "misc", machine: null }, { id: "s2", name: "patrons-opc", machine: null },
    { id: "s3", name: "backend", machine: "vps" }];
  const args = { folder: "/f", argv: ["claude"], space: "s1", name: "Fix", task: "go" };
  assert.deepEqual(placeTab(spaces, CFG, "patrons", args), { command: "tab.new", args: { ...args, space: "s2" } });
  assert.deepEqual(placeTab(spaces, CFG, "backend", args),
    { command: "space.new", args: { name: "backend", folder: "/f", argv: ["claude"], task: "go", tab: "Fix" } },
    "another machine's space of that name is not this project's: a new one, never a tab in the current space");
  assert.deepEqual(placeTab(spaces, CFG, "notes", { folder: "/n", argv: ["claude"] }),
    { command: "space.new", args: { name: "notes", folder: "/n", argv: ["claude"] } });
  assert.deepEqual(placeTab(spaces, CFG, null, args), { command: "tab.new", args });
  assert.deepEqual(placeTab(spaces, CFG, "gone", args), { command: "tab.new", args });
});

test("agentCwds: the folders of the top-level live agent terminals", () => {
  const term = (extra) => ({ address: "t1", state: "live", program: { key: "claude", agent: true }, foreground: { argv: ["claude"], cwd: "/f" }, labels: {}, ...extra });
  assert.deepEqual(agentCwds([
    term({}), term({ labels: { "revive.cwd": "/r" } }), term({ parent: "t1" }),
    term({ program: { key:"zsh", shell:true }, foreground: { argv: ["zsh"], cwd: "/z" } }), term({ state: "exited" }),
  ]), ["/f", "/r"]);
});

test("tilde: the home folder is shown as ~", () => {
  assert.equal(tilde(`${HOME}/x/y`, HOME), "~/x/y");
  assert.equal(tilde("/opt/x", HOME), "/opt/x");
  assert.equal(tilde(`${HOME}x`, HOME), `${HOME}x`);
});

const LIVE = (id, tab, space) => ({ id, tab, space, address: `a-${id}` });

test("matchPending: an entry is claimed by the session in its new tab, or by a tab new to its space", () => {
  const spaces = [{ id: "s", tabs: [{ id: "old" }, { id: "new" }] }];
  const byTab = { at: 1, tab: "new", space: "s", name: "N", task: null, projectId: "p" };
  const byDiff = { at: 2, space: "s", before: ["old"], name: "M", task: "T-1", projectId: "p" };
  const r1 = matchPending([byTab], [LIVE("x", "old", "s"), LIVE("y", "new", "s")], spaces, 10);
  assert.deepEqual(r1.claims, [{ entry: byTab, sessionId: "y" }]);
  assert.deepEqual(r1.keep, []);
  const r2 = matchPending([byDiff], [LIVE("x", "old", "s"), LIVE("y", "new", "s")], spaces, 10);
  assert.deepEqual(r2.claims, [{ entry: byDiff, sessionId: "y" }]);
});

test("matchPending: kept while its session has not appeared; dropped when its tab is gone or it is unclaimed for 10 minutes", () => {
  const spaces = [{ id: "s", tabs: [{ id: "new" }] }];
  const now = 11 * 60000;
  const waiting = { at: now - 1000, tab: "new", space: "s" };
  const gone = { at: now - 1000, tab: "closed", space: "s" };
  const oldTab = { at: 1, tab: "new", space: "s" };
  const old = { at: 1, space: "s", before: [] };
  const fresh = { at: now - 1000, space: "s", before: ["new"] };
  const r = matchPending([waiting, gone, oldTab, old, fresh], [], spaces, now);
  assert.deepEqual(r.claims, []);
  assert.deepEqual(r.keep, [waiting, fresh]);
  assert.deepEqual(matchPending("junk", [], spaces, 0), { claims: [], keep: [] });
  const edge = (age) => matchPending([{ at: now - age, tab: "new", space: "s" }], [], spaces, now).keep.length;
  assert.deepEqual([edge(10 * 60000 - 1), edge(10 * 60000)], [1, 0]);
});

test("matchPending: two entries never claim the same session", () => {
  const spaces = [{ id: "s", tabs: [{ id: "n1" }] }];
  const a = { at: 1, space: "s", before: [] };
  const b = { at: 2, space: "s", before: [] };
  const r = matchPending([a, b], [LIVE("x", "n1", "s")], spaces, 5);
  assert.deepEqual(r.claims, [{ entry: a, sessionId: "x" }]);
  assert.deepEqual(r.keep, [b]);
});

test("claimRecord: name, task and project on the record; the project survives unpinAutoRecords", () => {
  const auto = ensureRecords({ version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [] } },
    [{ id: "s1", agent: "claude" }], 5);
  const store = claimRecord(auto, "s1", { name: "CSV export", task: null, projectId: "backend" }, 9);
  assert.deepEqual(store.records.s1, { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, agent: "claude",
    firstSeenAt: 5, name: "CSV export", projectId: "backend", movedAt: 9 });
  assert.equal(unpinAutoRecords(store).records.s1.projectId, "backend");
});

test("claimRecord: a record made by the claim (before ensureRecords) gets no firstSeenAt; empty fields are not written", () => {
  const fresh = claimRecord({ version: 1, records: {} }, "s2", { name: null, task: "T-1", projectId: null }, 9);
  assert.deepEqual(fresh.records.s2, { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, task: "T-1" });
});

test("matchPending: a tab new to the space is claimed only when its folder is the planned one", () => {
  const spaces = [{ id: "s", tabs: [{ id: "n1" }, { id: "n2" }] }];
  const e = { at: 1, space: "s", before: [], cwd: "/wt/x" };
  const r = matchPending([e], [{ ...LIVE("a", "n1", "s"), cwd: "/elsewhere" }, { ...LIVE("b", "n2", "s"), cwd: "/wt/x" }],
    spaces, 5);
  assert.deepEqual(r.claims, [{ entry: e, sessionId: "b" }]);
  assert.deepEqual(matchPending([e], [{ ...LIVE("a", "n1", "s"), cwd: "/elsewhere" }], spaces, 5).claims, []);
});

test("worktree: a new branch gets no plan before the repo's branches are known (nothing to check it or its start against), nor without a home folder", () => {
  const plan = (ex) => planSession({ name: "CSV export", projectId: "backend", where: "worktree" }, CFG, EX(ex));
  assert.deepEqual(plan({ branches: null }), { error: "no-git-info" });
  assert.deepEqual(plan({ branches: undefined }), { error: "no-git-info" });
  assert.deepEqual(plan({ home: "" }), { error: "no-home" });
  assert.equal(planSession({ name: "n", projectId: "patrons", where: "project" }, CFG, EX({ branches: null, home: "" })).cwd,
    `${HOME}/IdeaProjects/Ashdown/patrons-OPC`, "the project folder needs neither");
});

test("freshRequest: a request to open the window, newer than the last one handled", () => {
  assert.deepEqual(freshRequest({ projectId: "p", at: 5 }, 4), { projectId: "p", at: 5 });
  assert.deepEqual(freshRequest({ projectId: null, at: 5 }, 4), { projectId: null, at: 5 });
  assert.equal(freshRequest({ projectId: "p", at: 4 }, 4), null);
  assert.equal(freshRequest(null, 0), null);
  assert.equal(freshRequest({ projectId: 3, at: 9 }, 0), null);
  const world = { projectId: null, worldId: "own", create: true, at: 5 };
  assert.deepEqual(freshRequest(world, 4), world, "a world's New project here");
  assert.equal(freshRequest({ ...world, worldId: 5 }, 4), null);
});

test("canWorktree: not known yet, or a repo with a branch: yes; not a repo, or no commit yet: no", () => {
  assert.equal(canWorktree(null), true);
  assert.equal(canWorktree({ repo: true, branches: ["main"] }), true);
  assert.equal(canWorktree({ branches: ["main"] }), true);
  assert.equal(canWorktree({ repo: false, branches: [] }), false);
  assert.equal(canWorktree({ repo: true, branches: [] }), false);
});

const TASKS_BOARD_CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [
  { id: "patrons", name: "patrons", type: "code-work", folder: "~/w/patrons-OPC", repos: ["~/w/patrons-SVC"] } ] }] }), HOME);

test("planSession: repo overrides the folder (one from outside the project is not used); existing needs no known branches, skips branch-exists, never makes a branch up from the name and plans a checkout of it", () => {
  const SVC = `${HOME}/w/patrons-SVC`;
  const input = { name: "Review !1236", projectId: "patrons", where: "worktree", branch: "feature/AB-2038-ident", repo: SVC, existing: true,
    review: "gitlab:shop/svc!1236", firstMessage: "look" };
  const p = planSession(input, TASKS_BOARD_CFG, EX({ branches: ["main", "feature/AB-2038-ident"] }));
  assert.equal(p.error, undefined, JSON.stringify(p));
  assert.deepEqual(p.createWorktree, { repo: SVC, path: `${HOME}/.herdr/worktrees/patrons-SVC/feature/AB-2038-ident`,
    branch: "feature/AB-2038-ident", existing: true });
  assert.equal(p.cwd, `${HOME}/.herdr/worktrees/patrons-SVC/feature/AB-2038-ident`);
  assert.deepEqual(p.record, { name: "Review !1236", task: "AB-2038", projectId: "patrons", review: "gitlab:shop/svc!1236" });
  assert.equal(planSession(input, TASKS_BOARD_CFG, EX({ branches: ["main"] })).createWorktree.existing, true, "the branch need not be local: it comes from origin");
  assert.equal(planSession(input, TASKS_BOARD_CFG, EX({ branches: null })).createWorktree.branch, "feature/AB-2038-ident", "the branches need not even be known");
  assert.deepEqual(planSession({ ...input, branch: "" }, TASKS_BOARD_CFG, EX()), { error: "no-existing-branch" }, "existing never invents a branch from the name");
  assert.deepEqual(planSession({ ...input, branch: "-x" }, TASKS_BOARD_CFG, EX()), { error: "bad-branch" }, "existing: a bad branch is refused");
  const fresh = planSession({ name: "x", projectId: "patrons", where: "worktree", branch: "feature/AB-1-x", repo: SVC }, TASKS_BOARD_CFG, EX());
  assert.deepEqual(fresh.createWorktree, { repo: SVC, path: `${HOME}/.herdr/worktrees/patrons-SVC/feature/AB-1-x`, branch: "feature/AB-1-x", from: "main" },
    "without existing a repo still moves the base: a new branch in SVC's worktree folder");
  assert.equal(planSession({ ...input, repo: "/etc" }, TASKS_BOARD_CFG, EX()).createWorktree.repo, `${HOME}/w/patrons-OPC`, "a repo that is not one of the project's folders is not used");
  const here = planSession({ name: "n", projectId: "patrons", where: "project", repo: SVC, branch: "feature/AB-12-x" }, TASKS_BOARD_CFG, EX());
  assert.equal(here.cwd, SVC, "the project folder: the repo opens");
  assert.equal(here.createWorktree, null);
  assert.deepEqual(here.record, { name: "n", task: "AB-12", projectId: "patrons" }, "the project folder: the branch stays a label, no review field without one");
  assert.equal(planSession({ name: "n", projectId: "patrons", where: "project", idea: "i1" }, TASKS_BOARD_CFG, EX()).record.idea, "i1", "an idea id is recorded for any place");
  assert.ok(!("idea" in here.record), "no idea key without one");
  assert.ok(!("idea" in planSession({ name: "n", projectId: "patrons", where: "project", idea: "" }, TASKS_BOARD_CFG, EX()).record), "an idea id only when a non-empty string");
  assert.equal(planSession({ ...input, where: "project" }, TASKS_BOARD_CFG, EX()).record.review, undefined, "a review id only for a worktree, the review's own checkout");
});

test("the record: a review id only for a worktree, a review being its own checkout of the author's branch; an idea in any place", () => {
  const base = { name: "n", projectId: "patrons", branch: "feature/AB-2002-r", review: "gitlab:g/p!3", idea: "i9" };
  assert.deepEqual(planSession({ ...base, where: "worktree", existing: true }, CFG, EX()).record,
    { name: "n", task: "AB-2002", projectId: "patrons", review: "gitlab:g/p!3", idea: "i9" });
  assert.deepEqual(planSession({ ...base, where: "project" }, CFG, EX()).record, { name: "n", task: "AB-2002", projectId: "patrons", idea: "i9" });
});

test("agentCwds counts OpenCode from Herdr's known programs", () => {
 assert.deepEqual(agentCwds([{state:"live",program:{key:"opencode"},cwd:"/repo"}], new Set(["opencode"])), ["/repo"]);
});

const NO_CLAUDE = PROGRAMS.filter((p) => p.key !== "claude");
test("planSession: every error code, checked in order: each step mends the one before while every later fault is still there, the default agent claude not installed", () => {
  const cfg = (type, baseBranch) => parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: [{ id: "w", projects: [
    { id: "p", type, folder: "~/w/p", ...(baseBranch ? { baseBranch } : {}) }] }] }), HOME);
  const steps = [
    [{ projectId: "x" }, "no-git", {}, "no-project"],
    [{}, "no-git", {}, "no-git"],
    [{}, "code-work", { branches: null, home: "" }, "no-git-info"],
    [{}, "code-work", { branches: ["main", "-x"], home: " " }, "no-home"],
    [{ name: "Реализация" }, "code-work", { branches: ["main", "-x"] }, "no-branch"],
    [{ branch: "-x" }, "code-work", { branches: ["main", "-x"] }, "bad-branch"],
    [{ branch: "main" }, "code-work", {}, "branch-exists"],
    [{ branch: "f" }, "code-work", {}, "no-base", "staging"],
    [{ branch: "f", from: "--orphan" }, "code-work", {}, "bad-from", "staging"],
    [{ branch: "f", from: "main" }, "code-work", {}, "no-agent", "staging"],
  ];
  for (const [input, type, ex, code, base] of steps) {
    const p = planSession({ name: "", projectId: "p", where: "worktree", ...input }, cfg(type, base), EX({ programs: NO_CLAUDE, ...ex }));
    assert.equal(p.error, code, `${code}: ${JSON.stringify(p)}`);
  }
  assert.deepEqual(planSession({ name: "", projectId: "p", where: "worktree", branch: "f", from: "main", agent: "codex" }, cfg("code-work"), EX({ programs: NO_CLAUDE })).error, undefined);
  const existing = (input, ex) => planSession({ name: "n y", projectId: "p", where: "worktree", existing: true, ...input }, cfg("code-work"), EX({ programs: NO_CLAUDE, ...ex }));
  assert.equal(existing({}, { branches: null, home: "" }).error, "no-home", "an existing branch: no branches needed");
  assert.equal(existing({}, { branches: null }).error, "no-existing-branch", "an existing branch is never made up from the name");
  assert.equal(existing({ branch: "-x" }, { branches: null }).error, "bad-branch", "an existing branch is checked");
  assert.equal(existing({ branch: "main" }, { branches: null }).error, "no-agent", "an existing branch may exist");
  const here = (input) => planSession({ name: "", projectId: "p", where: "project", ...input }, cfg("no-git", "staging"), EX({ branches: null, home: "", programs: NO_CLAUDE }));
  assert.equal(here({ projectId: "x" }).error, "no-project", "the project folder: the project first");
  assert.equal(here({ branch: "-x" }).error, "bad-branch", "the project folder: a bad typed branch next");
  assert.equal(here({ branch: "f" }).error, "no-agent", "the project folder: then the agent; git and home are never asked");
  assert.equal(here({ agent: "opencode" }).error, "no-agent");
  assert.equal(here({ agent: "codex" }).error, undefined);
});

test("planSession over every where / existing / review / idea combination is byte-equal to the base", async () => {
  const { snapshot } = await import("./new-session-snapshot.mjs");
  const base = JSON.parse(readFileSync(new URL("./fixtures/new-session-plans.json", import.meta.url), "utf8"));
  const now = snapshot();
  assert.equal(now.length, base.length);
  now.forEach((plan, i) => assert.equal(plan, base[i], `case ${i}`));
});

test("filterChoices: a world's name keeps all its projects; else projects by name or id, any case; empty worlds go", () => {
  const C = [{ world: "Own", projects: [{ id: "tv", name: "TV" }, { id: "vpn", name: "vpn" }] },
    { world: "Eastley", projects: [{ id: "web", name: "Site" }] }];
  assert.equal(filterChoices(C, "  "), C);
  assert.deepEqual(filterChoices(C, "Tv").map((w) => [w.world, w.projects.map((p) => p.id)]), [["Own", ["tv"]]]);
  assert.deepEqual(filterChoices(C, "web").map((w) => w.projects.map((p) => p.id)), [["web"]], "by id");
  assert.deepEqual(filterChoices(C, "eastley").map((w) => w.projects.length), [1], "by world");
  assert.deepEqual(filterChoices(C, "zzz"), []);
});

const RESUME = { agent: "claude", id: "0b6e4f1a-2c3d-4e5f-8a9b-1c2d3e4f5a6b" };

test("the plan of a resume runs the agent's resume command in the worktree's folder and sends no first message", () => {
  const p = planSession({ name: "CSV export", projectId: "backend", where: "worktree", agent: "codex", firstMessage: "hi", resume: RESUME }, CFG, EX());
  assert.equal(p.cwd, `${HOME}/.herdr/worktrees/backend/csv-export`);
  assert.deepEqual(p.createWorktree, { repo: `${HOME}/IdeaProjects/Eastley/backend`,
    path: `${HOME}/.herdr/worktrees/backend/csv-export`, branch: "csv-export", from: "main" });
  assert.equal(p.agent, "claude", "the resume's agent, never the one chosen in the window");
  assert.deepEqual(p.agentArgv, ["claude", "--resume", RESUME.id]);
  assert.equal(p.firstMessage, null);
  assert.deepEqual(p.record, { name: "CSV export", task: null, projectId: "backend" });
  const codex = planSession({ name: "n", projectId: "patrons", where: "project", resume: { agent: "codex", id: "019a-codex" } }, CFG, EX());
  assert.deepEqual([codex.cwd, codex.agentArgv], [`${HOME}/IdeaProjects/Ashdown/patrons-OPC`, ["codex", "--no-daemon", "resume", "019a-codex"]]);
  const withModel = { ...CFG, chat: { ...CFG.chat, defaultModel: "sonnet" } };
  assert.deepEqual(planSession({ name: "n", projectId: "patrons", where: "project", resume: RESUME }, withModel, EX()).agentArgv,
    ["claude", "--model", "sonnet", "--resume", RESUME.id]);
});

test("a resume whose agent is not installed is an error, not a plain new session", () => {
  const plan = (resume, ex) => planSession({ name: "n", projectId: "patrons", where: "project", agent: "codex", resume }, CFG, EX(ex));
  assert.deepEqual(plan(RESUME, { programs: NO_CLAUDE }), { error: "no-agent" });
  assert.deepEqual(plan({ agent: "gemini", id: RESUME.id }), { error: "no-agent" }, "an agent the history cannot resume");
  assert.deepEqual(plan({ agent: "__proto__", id: RESUME.id }), { error: "no-agent" });
  assert.deepEqual(plan({ agent: "claude", id: "--dangerously-skip-permissions" }), { error: "no-agent" }, "a flag never reaches the command line");
  assert.deepEqual(plan({ agent: "claude", id: "t-abc-1" }), { error: "no-agent" });
});

test("a plan without a resume is unchanged", () => {
  const input = { name: "CSV export", projectId: "backend", where: "worktree", agent: "codex", firstMessage: " look " };
  const plain = planSession(input, CFG, EX());
  assert.deepEqual(planSession({ ...input, resume: null }, CFG, EX()), plain);
  assert.deepEqual(planSession({ ...input, resume: undefined }, CFG, EX()), plain);
  assert.deepEqual([plain.agentArgv, plain.firstMessage], [["codex", "--no-daemon"], "look"]);
});

test("the window's launch pick: permissions, model and effort go before the name; Codex's after its resume; none keeps the old argv", () => {
  const plan = (input, cfg = CFG) => planSession({ name: "n", projectId: "patrons", where: "project", ...input }, cfg, EX()).agentArgv;
  const full = { perm: "full", model: null, effort: null };
  const withModel = { ...CFG, chat: { ...CFG.chat, defaultModel: "sonnet", defaultEffort: "low" } };
  assert.deepEqual(plan({ launch: full }, withModel), ["claude", "--dangerously-skip-permissions", "--model", "sonnet", "--effort", "low", "--name", "n"]);
  assert.deepEqual(plan({ agent: "codex", launch: { perm: "read", model: "gpt-6.2-sol", effort: "high" } }),
    ["codex", "--no-daemon", "-s", "read-only", "-m", "gpt-6.2-sol", "-c", 'model_reasoning_effort="high"']);
  assert.deepEqual(plan({ agent: "codex", launch: full, resume: { agent: "codex", id: "019a-codex" } }),
    ["codex", "--no-daemon", "resume", "--dangerously-bypass-approvals-and-sandbox", "019a-codex"]);
  assert.deepEqual(plan({ launch: { perm: "plan", model: "opus", effort: null }, resume: RESUME }),
    ["claude", "--permission-mode", "plan", "--model", "opus", "--resume", RESUME.id]);
  assert.deepEqual(plan({}), ["claude", "--name", "n"]);
});

test("ownNewTab: the start's tab is the one new tab named as asked; two such tabs or an old one are no answer", () => {
  const tab = (id, name, named = true) => ({ id, name, named });
  const known = new Set(["old"]);
  assert.equal(ownNewTab([tab("old", "A"), tab("n1", "B"), tab("n2", "A")], known, "A").id, "n2");
  assert.equal(ownNewTab([tab("n1", "A"), tab("n2", "A")], known, "A"), null);
  assert.equal(ownNewTab([tab("old", "A")], known, "A"), null);
  assert.equal(ownNewTab([tab("n1", "2", false)], known, "2"), null);
  assert.equal(ownNewTab([tab("n1", "A")], known, null), null);
});

test("matchPending: an entry that waits for its named tab takes only a new tab with that name", () => {
  const spaces = [{ id: "s", tabs: [{ id: "n1", name: "Astra", named: true }, { id: "n2", name: "Anti", named: true }] }];
  const live = [{ id: "u1", tab: "n1", space: "s", cwd: "/w" }, { id: "u2", tab: "n2", space: "s", cwd: "/w" }];
  const r = matchPending([{ at: 1, space: "s", before: [], cwd: "/w", tabName: "Anti" }], live, spaces, 5);
  assert.deepEqual(r.claims.map((c) => c.sessionId), ["u2"]);
});
