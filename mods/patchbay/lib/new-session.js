import { anyAgentInstalled, defaultAgentFor, installedProgram } from "./agent-pick.js";
import { taskFromBranch } from "./task.js";
import { isAfter } from "./compare.js";
import { isAgentTerm, spaceMatches } from "./live.js";
import { nameFlags } from "./models.js";
import { launchFlags, talkFlags } from "./launch.js";
import { goodRef } from "./config.js";
import { HISTORY_AGENTS, resumeOf } from "./history-agents.js";
import { isLevel } from "./priority.js";
import { markOf } from "./world-mark.js";

const WORKTREES_UNDER_HOME = ".herdr/worktrees";
export const UNCLAIMED_PENDING_MS = 10 * 60000;

const basename = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop();
const trim = (v) => (typeof v === "string" ? v.trim() : "");
const inside = (root, path) => typeof path === "string" && (path === root || path.startsWith(`${root}/`));

export { goodRef };

export function startPoint(typed, baseBranch, ex) {
  const local = ex?.branches ?? [];
  const remote = Array.isArray(ex?.remotes) ? ex.remotes : [];
  const branch = (name) => {
    if (remote.includes(name)) return `origin/${name}`;
    return local.includes(name) ? name : null;
  };
  if (typed) return { from: branch(typed) ?? typed };
  if (baseBranch) { const b = branch(baseBranch); return b ? { from: b } : { error: "no-base", base: baseBranch }; }
  const head = trim(ex?.originHead);
  if (head && remote.includes(head)) return { from: `origin/${head}` };
  return { from: ["main", "master"].find((name) => local.includes(name)) ?? "HEAD" };
}

export function defaultFrom(config, projectId, ex) {
  if (!Array.isArray(ex?.branches)) return null;
  return startPoint("", projectOf(config, projectId)?.baseBranch ?? null, ex).from ?? null;
}

export function slug(name) {
  return trim(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const projects = (config) => (config?.worlds ?? []).flatMap((w) => w.projects);
export const projectOf = (config, id) => (id ? projects(config).find((p) => p.id === id) ?? null : null);

export function projectFolders(config, projectId) {
  const p = projectOf(config, projectId);
  return p ? [p.folder, ...(p.repos ?? [])].filter((f) => typeof f === "string" && f) : [];
}

export function repoOf(config, projectId, repo) {
  const all = projectFolders(config, projectId);
  return typeof repo === "string" && all.includes(repo) ? repo : all[0] ?? null;
}

function newBranchFrom(input, project, ex, branch) {
  if (ex.branches.includes(branch)) return { error: "branch-exists" };
  const base = startPoint(trim(input.from), project.baseBranch, ex);
  if (base.error) return base;
  if (!goodRef(base.from)) return { error: "bad-from" };
  return { from: base.from };
}

function worktreePlan(input, project, repo, ex, name) {
  const existingBranch = input.existing === true;
  if (project.type === "no-git") return { error: "no-git" };
  if (!existingBranch && !Array.isArray(ex.branches)) return { error: "no-git-info" };
  if (!trim(ex.home)) return { error: "no-home" };
  const typedBranch = trim(input.branch);
  const branch = existingBranch ? typedBranch : typedBranch || slug(name);
  if (!branch) return { error: existingBranch ? "no-existing-branch" : "no-branch" };
  if (!goodRef(branch)) return { error: "bad-branch" };
  const path = `${String(ex.home ?? "").replace(/\/+$/, "")}/${WORKTREES_UNDER_HOME}/${basename(repo)}/${branch}`;
  if (existingBranch) return { cwd: path, createWorktree: { repo, path, branch, existing: true }, branch };
  const start = newBranchFrom(input, project, ex, branch);
  if (start.error) return start;
  return { cwd: path, createWorktree: { repo, path, branch, from: start.from }, branch };
}

function folderWarn(repo, branch, ex) {
  const others = (ex.sessions ?? []).some((s) => inside(repo, s?.cwd) && s.branch && s.branch !== branch);
  return others ? "shared-folder-other-branch" : undefined;
}

function folderPlan(input, repo, ex) {
  const branch = trim(input.branch) || null;
  if (branch && !goodRef(branch)) return { error: "bad-branch" };
  return { cwd: repo, createWorktree: null, branch, warn: branch ? folderWarn(repo, branch, ex) : undefined };
}

function resumeRun(input, config, ex) {
  const resume = resumeOf(input.resume);
  const program = resume ? installedProgram(ex.programs, resume.agent) : null;
  if (!program) return { error: "no-agent" };
  const flags = launchFlags(resume.agent, input.launch, config?.chat);
  return { agent: resume.agent, agentArgv: HISTORY_AGENTS[resume.agent].resumeArgv(program.run, flags, resume.id), firstMessage: null };
}

function agentPlan(input, config, ex) {
  if (input.resume != null) return resumeRun(input, config, ex);
  const key = trim(input.agent) || defaultAgentFor(config, ex.programs);
  const program = installedProgram(ex.programs, key);
  if (!program) return { error: anyAgentInstalled(ex.programs) ? "no-agent" : "no-agents" };
  const agentArgv = [...program.run, ...launchFlags(key, input.launch, config?.chat), ...(input.talk === true ? talkFlags(key, input.launch) : []), ...nameFlags(key, input.name)];
  return { agent: key, agentArgv, firstMessage: trim(input.firstMessage) || null };
}

function recordOf(input, name, branch, project, worktree) {
  const record = { name: name || null, task: trim(input.task) || (branch ? taskFromBranch(branch, null) : null),
    projectId: project.id };
  const review = trim(input.review);
  if (review && worktree) record.review = review;
  const idea = trim(input.idea);
  if (idea) record.idea = idea;
  if (input.talk === true) record.talk = true;
  if (isLevel(input.priority)) record.priority = input.priority;
  return record;
}

export function planSession(input, config, existing) {
  const ex = existing ?? {};
  const project = projectOf(config, input?.projectId);
  if (!project?.folder) return { error: "no-project" };
  const name = trim(input.name);
  const worktree = input.where === "worktree";
  const repo = repoOf(config, project.id, input.repo);
  const place = worktree ? worktreePlan(input, project, repo, ex, name) : folderPlan(input, repo, ex);
  if (place.error) return place;
  const run = agentPlan(input, config, ex);
  if (run.error) return run;
  const plan = { cwd: place.cwd, createWorktree: place.createWorktree, agent: run.agent, agentArgv: run.agentArgv,
    firstMessage: run.firstMessage, record: recordOf(input, name, place.branch, project, worktree) };
  if (place.warn) plan.warn = place.warn;
  return plan;
}

export function defaultWhere(config, projectId) {
  return projectOf(config, projectId)?.type === "code-product" ? "worktree" : "project";
}

export function projectChoices(config) {
  return (config?.worlds ?? []).filter((w) => w.projects.length).map((w) => ({
    worldId: w.id, world: w.name || w.id, ...markOf(w),
    projects: w.projects.map((p) => ({ id: p.id, name: p.name || p.id })),
  }));
}

export function filterChoices(choices, query) {
  const q = trim(query).toLowerCase();
  if (!q) return choices ?? [];
  const has = (v) => String(v ?? "").toLowerCase().includes(q);
  return (choices ?? []).map((w) => (has(w.world) ? w : { ...w, projects: w.projects.filter((p) => has(p.name) || has(p.id)) }))
    .filter((w) => w.projects.length);
}

export function spaceForProject(spaceList, config, projectId, fallback) {
  const project = projectOf(config, projectId);
  const space = (spaceList ?? []).find((s) => !s?.machine && spaceMatches(project, s?.name));
  return space?.id ?? fallback ?? null;
}

export function placeTab(spaceList, config, projectId, args) {
  const project = projectOf(config, projectId);
  if (!project) return { command: "tab.new", args };
  const space = spaceForProject(spaceList, config, projectId, null);
  if (space) return { command: "tab.new", args: { ...args, space } };
  const { space: _dropped, name, ...rest } = args;
  return { command: "space.new", args: { name: project.id, ...rest, ...(name ? { tab: name } : {}) } };
}

export function agentCwds(terms, known) {
  const out = [];
  for (const t of terms ?? []) {
    if (!t || t.parent || !isAgentTerm(t, known)) continue;
    const cwd = t.labels?.["revive.cwd"] || t.foreground?.cwd || t.cwd;
    if (typeof cwd === "string" && cwd) out.push(cwd);
  }
  return out;
}

export function tilde(path, home) {
  const h = String(home ?? "").replace(/\/+$/, "");
  if (!h || typeof path !== "string") return path;
  if (path === h) return "~";
  return path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
}

export function ownNewTab(tabs, known, name) {
  if (!name) return null;
  const mine = (tabs ?? []).filter((x) => !known.has(x.id) && x.named && x.name === name);
  return mine.length === 1 ? mine[0] : null;
}

export const namedAs = (entry, tab) => !entry.tabName || Boolean(tab?.named && tab.name === entry.tabName);

export function matchPending(entries, live, spaceList, now) {
  const claims = [];
  const keep = [];
  if (!Array.isArray(entries)) return { claims, keep };
  const tabInfo = new Map((spaceList ?? []).flatMap((s) => (s?.tabs ?? []).map((t) => [t.id, t])));
  const tabs = new Set(tabInfo.keys());
  const taken = new Set();
  for (const e of entries) {
    if (!e || typeof e !== "object") continue;
    const before = Array.isArray(e.before) ? e.before : [];
    const a = (live ?? []).find((x) => x?.id && x.tab && !taken.has(x.id)
      && (e.tab ? x.tab === e.tab
        : (e.space == null || x.space === e.space) && !before.includes(x.tab) && (!e.cwd || x.cwd === e.cwd)
          && namedAs(e, tabInfo.get(x.tab))));
    if (a) { taken.add(a.id); claims.push({ entry: e, sessionId: a.id }); continue; }
    if (now - (e.at ?? 0) < UNCLAIMED_PENDING_MS && (!e.tab || tabs.has(e.tab))) keep.push(e);
  }
  return { claims, keep };
}

export function freshRequest(req, lastAt) {
  if (!req || typeof req !== "object" || typeof req.at !== "number" || !isAfter(req.at, lastAt)) return null;
  if (req.projectId != null && typeof req.projectId !== "string") return null;
  if (req.worldId != null && typeof req.worldId !== "string") return null;
  return req;
}

export const canWorktree = (git) => !git || (git.repo !== false && (git.branches?.length ?? 0) > 0);

export { installedProgram };
