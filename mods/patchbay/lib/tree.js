import { placeForSpace } from "./live.js";
import { isPositive } from "./compare.js";
import { FOLDED } from "./status-tree.js";
import { markOf } from "./world-mark.js";
import { countedByAsks } from "./owner-asks-count.js";

export { plainLine, waitingRows, nextTarget, rowLine, buildStatus } from "./status-tree.js";

const emptyCounts = () => ({ waiting: 0, working: 0, done: 0 });

function addCount(counts, state) {
  if (state === "waiting" || state === "working" || state === "done") counts[state]++;
}

const groupKeyOf = (s) => s.epic?.key ?? s.task;

function groupedKeys(sessions, grouping) {
  const byKey = new Map();
  for (const s of sessions) {
    const key = groupKeyOf(s);
    if (key) byKey.set(key, (byKey.get(key) ?? 0) + 1);
  }
  const grouped = new Set(sessions.filter((s) => s.epic?.key).map((s) => s.epic.key));
  for (const [key, n] of byKey) {
    if (grouping === "always" || (grouping === "auto" && n >= 2)) grouped.add(key);
  }
  return grouped;
}

function buildItems(sessions, grouping, groupOpen = () => true) {
  const grouped = groupedKeys(sessions, grouping);
  const entries = [];
  const groups = new Map();
  for (const s of sessions) {
    const key = groupKeyOf(s);
    if (!key || !grouped.has(key)) {
      entries.push({ item: { kind: "session", session: s }, lastAt: s.lastAt });
      continue;
    }
    let g = groups.get(key);
    if (!g) {
      g = { item: { kind: "group", task: key, open: groupOpen(key), counts: emptyCounts(), ...(s.epic ? { title: s.epic.name } : {}), sessions: [] },
        lastAt: 0 };
      groups.set(key, g);
      entries.push(g);
    }
    g.item.sessions.push(s);
    addCount(g.item.counts, s.state);
    g.lastAt = Math.max(g.lastAt, s.lastAt);
  }
  for (const g of groups.values()) g.item.sessions.sort((a, b) => b.lastAt - a.lastAt);
  return entries.sort((a, b) => b.lastAt - a.lastAt).map((e) => e.item);
}

function projectNode({ id, key, name, open, grouping, groupOpen }, sessions, shells) {
  const counts = emptyCounts();
  let sleeping = 0;
  const live = [];
  for (const s of sessions) {
    addCount(counts, s.state);
    if (FOLDED.has(s.state)) sleeping++;
    else live.push(s);
  }
  const items = buildItems(live, grouping, (task) => groupOpen?.(`${key}:${task}`) ?? true);
  for (const shell of shells ?? []) items.push({ kind: "shell", shell });
  return { id, key, name, open, counts, items, sleeping, total: live.length, worktrees: live.filter((s) => s.worktree).length };
}

const isEmpty = (p) => p.items.length === 0 && p.sleeping === 0;

function sumCounts(projects) {
  const c = emptyCounts();
  for (const p of projects) for (const k of Object.keys(c)) c[k] += p.counts[k];
  return c;
}

export const OTHER = ":other";

export function underRoots(cwd, roots) {
  if (typeof cwd !== "string" || !cwd) return false;
  return (roots ?? []).some((r) => r && (cwd === r || cwd.startsWith(`${r}/`)));
}

export function summary(counts) {
  for (const state of ["waiting", "working", "done"]) if (counts?.[state] > 0) return { state, n: counts[state] };
  return null;
}

export function toggleView(view, kind, key, openNow) {
  const LISTS = { world: ["collapsedWorlds", "openedWorlds"], group: ["collapsedGroups", "openedGroups"] };
  const [c, o] = LISTS[kind] ?? ["collapsedProjects", "openedProjects"];
  const without = (list) => (list ?? []).filter((x) => x !== key);
  return {
    ...view,
    [c]: openNow ? [...without(view?.[c]), key] : without(view?.[c]),
    [o]: openNow ? without(view?.[o]) : [...without(view?.[o]), key],
  };
}

const freshFollow = (project) => ({ project, opened: [], collapsed: [], worldShut: false });

export const worldOf = (config, projectId) => config.worlds.find((w) => w.projects.some((p) => p.id === projectId))?.id ?? null;

export function followCurrent(follow, project) {
  if (!follow) return freshFollow(project ?? null);
  if (project == null || project === follow.project) return follow;
  return freshFollow(project);
}

export function toggleFollow(follow, key, openNow) {
  const next = toggleView({ collapsedProjects: follow.collapsed, openedProjects: follow.opened }, "project", key, openNow);
  return { ...follow, opened: next.openedProjects, collapsed: next.collapsedProjects };
}

export const toggleFollowWorld = (follow, openNow) => ({ ...follow, worldShut: openNow });

export const followedView = (view, follow) => ({ ...view, openedProjects: follow.opened, collapsedProjects: follow.collapsed,
  followed: { project: follow.project, worldShut: follow.worldShut } });

function placeSessions(active, known, worlds) {
  const byProject = new Map();
  const byWorld = new Map();
  const orphans = [];
  for (const s of active) {
    if (worlds.has(s.coordinates)) put(byWorld, s.coordinates, s);
    else if (s.worldId == null || !known.has(s.projectId)) orphans.push(s);
    else put(byProject, s.projectId, s);
  }
  return { byProject, byWorld, orphans };
}

function pinnedCoordinators(sessions) {
  const byWorld = new Map();
  for (const s of sessions) if (!s.archived && isPositive(s.pinnedAt) && s.coordinates != null) put(byWorld, s.coordinates, s);
  return byWorld;
}

function placeShells(config, shells, known) {
  const shellsBy = new Map();
  const orphanShells = [];
  for (const sh of shells ?? []) {
    const { projectId } = placeForSpace(config, sh.spaceName, sh.cwd);
    if (projectId == null || !known.has(projectId)) orphanShells.push(sh);
    else put(shellsBy, projectId, sh);
  }
  return { shellsBy, orphanShells };
}

function put(map, key, v) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(v);
}

function openness(view, followedWorld) {
  const has = (list, key) => Array.isArray(list) && list.includes(key);
  return {
    projectOpen: (key, byDefault) => (!has(view.collapsedProjects, key) && (byDefault || has(view.openedProjects, key))),
    groupOpen: (key) => !has(view.collapsedGroups, key),
    worldCollapsed: (key, byDefault) => (key === followedWorld ? view.followed.worldShut
      : has(view.collapsedWorlds, key) || (byDefault && !has(view.openedWorlds, key))),
  };
}

function worldNode(w, ctx) {
  const projects = w.projects
    .map((p) => projectNode({ id: p.id, key: p.id, name: p.name, open: ctx.projectOpen(p.id, !ctx.only || p.id === ctx.currentProjectId),
      grouping: p.grouping ?? ctx.grouping, groupOpen: ctx.groupOpen }, ctx.byProject.get(p.id) ?? [], ctx.shellsBy.get(p.id)))
    .filter((p) => !isEmpty(p));
  const listed = ctx.byWorld.get(w.id) ?? [];
  const coordinators = [...listed, ...(ctx.pinnedCoordinators.get(w.id) ?? [])];
  const asks = ctx.asks[w.id]?.length ?? 0;
  if (!projects.length && !coordinators.length && !asks) return null;
  const counts = sumCounts(projects);
  for (const s of listed) if (!countedByAsks(s)) addCount(counts, s.state);
  return { id: w.id, key: w.id, name: w.name, ...markOf(w), collapsed: ctx.worldCollapsed(w.id, w.collapsed),
    counts, ...(coordinators.length ? { coordinators } : {}), ...(asks ? { asks } : {}), projects };
}

function otherWorld(ctx) {
  const projects = [projectNode({ id: null, key: OTHER, name: null, open: ctx.projectOpen(OTHER, true), grouping: ctx.grouping,
    groupOpen: ctx.groupOpen },
    ctx.orphans, ctx.orphanShells)];
  return { id: null, key: OTHER, name: null, hue: null, collapsed: ctx.worldCollapsed(OTHER, false),
    counts: sumCounts(projects), projects };
}

export function buildSidebar(sessions, config, currentProjectId, shells = [], view = {}) {
  const roots = new Map(config.worlds.flatMap((w) => w.projects.map((p) => [p.id, p.worktreeRoots])));
  const active = sessions
    .filter((s) => !s.archived && !isPositive(s.pinnedAt))
    .map((s) => ({ ...s, worktree: underRoots(s.dir ?? s.cwd, roots.get(s.projectId)) }));
  const known = new Set(roots.keys());
  const ctx = {
    ...placeSessions(active, known, new Set(config.worlds.map((w) => w.id))), ...placeShells(config, shells, known), ...openness(view, view.followed ? worldOf(config, view.followed.project) : null),
    only: config.sidebar.expandOnlyCurrent, grouping: config.sidebar.grouping ?? "auto", currentProjectId,
    pinnedCoordinators: pinnedCoordinators(sessions), asks: view.asks ?? {},
  };
  const out = config.worlds.map((w) => worldNode(w, ctx)).filter(Boolean);
  if (ctx.orphans.length || ctx.orphanShells.length) out.push(otherWorld(ctx));
  return out;
}

export function pinnedSessions(sessions, config) {
  const projects = new Map(config.worlds.flatMap((w) => w.projects.map((p) => [p.id, p])));
  const coordinated = new Map(config.worlds.map((w) => [w.id, w.name || w.id]));
  return sessions.filter((s) => !s.archived && s.pinnedAt > 0).sort((a, b) => a.pinnedAt - b.pinnedAt)
    .map((s) => {
      const p = projects.get(s.projectId) ?? null;
      return { ...s, worktree: underRoots(s.dir ?? s.cwd, p?.worktreeRoots), project: p ? p.name || p.id : coordinated.get(s.coordinates) ?? null };
    });
}

export const TABS = ["worlds", "status"];

export function startTab(config, storedTab) {
  const fix = (v) => (v === "agents" ? "status" : v);
  const start = fix(config?.sidebar?.startTab);
  if (TABS.includes(start)) return start;
  return TABS.includes(fix(storedTab)) ? fix(storedTab) : "worlds";
}
