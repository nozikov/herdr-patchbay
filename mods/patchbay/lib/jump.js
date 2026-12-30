import { defaultAgentFor, installedProgram } from "./agent-pick.js";
import { glyphOf } from "./glyph.js";
import { projectForCwd } from "./config.js";
import { cleanSlateOffered } from "./coordinator.js";
import { agentFlags } from "./models.js";
import { liveSessions } from "./live.js";
import { buildStatus, nextTarget, rowLine } from "./tree.js";
import { markOf } from "./world-mark.js";

const URGENCY = { waiting: 0, working: 1, done: 2, seen: 3 };
const rank = (state) => URGENCY[state] ?? 4;

export function jumpRows(sessions, config) {
  const worlds = new Map((config?.worlds ?? []).map((w) => [w.id, w]));
  const projects = new Map((config?.worlds ?? []).flatMap((w) => w.projects ?? []).map((p) => [p.id, p.name || p.id]));
  return (sessions ?? [])
    .filter((s) => s?.tab)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s.state) - rank(b.s.state) || (b.s.lastAt ?? 0) - (a.s.lastAt ?? 0) || a.i - b.i)
    .map(({ s }) => {
      const w = s.worldId == null ? null : worlds.get(s.worldId) ?? null;
      return { ...(s.program ? { program: s.program } : {}), id: s.id, glyph: glyphOf(s.program), bare: s.bare === true, tab: s.tab, state: s.state, ...(s.rests ? { rests: true } : {}), ...(s.asking ? { asking: true } : {}), task: s.task ?? null, name: s.name ?? "",
        world: w ? w.name || w.id : null, ...markOf(w), project: projects.get(s.projectId) ?? (s.coordinates != null && w ? w.name || w.id : null) };
    });
}

export function moveSel(index, delta, n) {
  if (n <= 0) return 0;
  return Math.max(0, Math.min(n - 1, Math.min(index, n - 1) + delta));
}

export function currentRow(rows, focused) {
  if (!rows || !focused) return null;
  return (focused.terminal && rows.find((r) => r.address === focused.terminal))
    || (focused.tab && rows.find((r) => r.tab === focused.tab)) || null;
}

const defaultAgentOf = (config, programs) => (config ? installedProgram(programs, defaultAgentFor(config, programs)) : null);

function projectNow(config, session, focused) {
  const projects = (config?.worlds ?? []).flatMap((w) => w.projects);
  const byId = (id) => (id ? projects.find((p) => p.id === id) ?? null : null);
  return byId(session?.projectId) ?? (config ? byId(projectForCwd(config, focused?.cwd)?.projectId) : null);
}

export function sessionWorktree(project, session) {
  const roots = project?.worktreeRoots ?? [];
  const at = session?.dir ?? session?.cwd;
  return typeof at === "string" && roots.some((r) => r && at.startsWith(`${r}/`)) ? at : null;
}

export function newNowArgs(config, session, focused, programs) {
  const agent = defaultAgentOf(config, programs);
  if (!agent?.run?.length) return null;
  const project = projectNow(config, session, focused);
  const folder = sessionWorktree(project, session) || project?.folder || focused?.cwd || null;
  const out = {};
  if (focused?.space) out.space = focused.space;
  if (folder) out.folder = folder;
  out.argv = [...agent.run, ...agentFlags(agent.key, config?.chat)];
  return out;
}

export function sessionRows(sessions, live, config, updates = new Map()) {
  const project = new Map((sessions ?? []).map((s) => [s.id, s.projectId ?? null]));
  const view = new Map((sessions ?? []).map((s) => [s.id, s.view === "chat" || s.view === "terminal" ? s.view : null]));
  const current = [...(live ?? [])].reverse();
  const address = new Map(current.map((a) => [a.id, a.address]));
  const cwd = new Map(current.map((a) => [a.id, a.cwd ?? null]));
  const dir = new Map(current.map((a) => [a.id, a.dir ?? null]));
  const agent = new Map((sessions ?? []).map((s) => [s.id, s.agent ?? null]));
  const review = new Map((sessions ?? []).filter((s) => typeof s.review === "string" && s.review).map((s) => [s.id, s.review]));
  const parked = new Map((sessions ?? []).filter((s) => s.parked).map((s) => [s.id, s.parked]));
  const noTask = new Set((sessions ?? []).filter((s) => s.noTask === true).map((s) => s.id));
  const cleanSlate = new Set((sessions ?? []).filter(cleanSlateOffered).map((s) => s.id));
  const leads = new Map((sessions ?? []).filter((s) => s.coordinates != null).map((s) => [s.id, s.coordinates]));
  const previews = config?.sidebar?.hidePreviews !== true;
  const asks = new Map((sessions ?? []).filter((s) => previews && s.state === "waiting" && s.bare !== true)
    .map((s) => [s.id, rowLine(s)?.line]).filter(([, l]) => l));
  return jumpRows(sessions, config)
    .map((r) => ({ ...r, address: address.get(r.id) ?? null, cwd: cwd.get(r.id) ?? null, dir: dir.get(r.id) ?? null, projectId: project.get(r.id) ?? null, view: view.get(r.id) ?? null,
      agent: agent.get(r.id) ?? null, ...(review.has(r.id) ? { review: review.get(r.id) } : {}),
      ...(asks.has(r.id) ? { line: asks.get(r.id) } : {}), ...(parked.has(r.id) ? { parked: parked.get(r.id) } : {}),
      ...(noTask.has(r.id) ? { noTask: true } : {}), ...(cleanSlate.has(r.id) ? { cleanSlate: true } : {}), ...(leads.has(r.id) ? { coordinates: leads.get(r.id) } : {}),
      ...(updates.has(r.id) ? { update: updates.get(r.id) } : {}) }));
}

export const STALE_MS = 10000;

export function staleBoot(published, start) {
  if (!published || typeof published !== "object") return true;
  if (typeof published.boot !== "number") return true;
  return published.boot < start - STALE_MS;
}

export function isStale(published, keysStart) {
  return !Array.isArray(published?.rows) || staleBoot(published, keysStart);
}

export function coldSessions(live, store, config, now) {
  return liveSessions(live ?? [], {}, store, { config, exists: () => true, now });
}

export function coldNext(sessions, config, currentId) {
  return nextTarget(buildStatus(sessions, config, { order: config?.sidebar?.queueOrder }), currentId);
}
