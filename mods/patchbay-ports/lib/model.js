import { trimmed, under, tabOf, folderOf, projectFor, isLive, isAgent } from "./owner.js";

export const SIZE = Object.freeze({ width: 420, head: 36, maxList: 440, edge: 6 });
export const BLOCK = Object.freeze({ mx: 6, mb: 6, line: 1 });
export const FOOT_TOP = 6;

const HELD_ELSEWHERE = new Set(["app", "agent"]);
const STATE_ORDER = { waiting: 0, working: 1 };
function markOf(from) {
  return { hue: from?.hue ?? null, ...(from?.pic ? { pic: from.pic } : {}) };
}

const folded = (text) => String(text ?? "").toLowerCase();
const byText = (a, b) => {
  const [x, y] = [folded(a), folded(b)];
  return Number(x > y) - Number(x < y);
};
const base = (path) => trimmed(path).split("/").pop();

const rowOf = ({ pid, port, what, command, name }) => ({
  id: `${pid}:${port}`, pid, port, what, address: `localhost:${port}`, name: name ?? command,
});

export function countsOf(ports) {
  const rest = ports.filter((p) => p.owner.kind === "app").length;
  const agents = ports.filter((p) => p.owner.kind === "agent").length;
  return { own: ports.length - rest - agents, rest, agents };
}

const termsOfTab = (terminals, tab) => (terminals ?? []).filter((t) => isLive(t) && tabOf(t) === tab);

function placeOfTab(terms, worlds, agentKeys) {
  const agents = terms.filter((term) => isAgent(term, agentKeys));
  const ordered = [...agents, ...terms.filter((term) => !agents.includes(term))];
  for (const term of ordered) {
    const found = projectFor(folderOf(term), worlds);
    if (found) return { project: found.project, folder: folderOf(term) };
  }
  return null;
}

export function worktreeOf(folder, project) {
  const root = (project?.worktreeRoots ?? []).map(trimmed).find((at) => under(folder, at) && trimmed(folder) !== at);
  return root ? trimmed(folder).slice(root.length + 1).split("/")[0] : null;
}

function sessionOf(entry, lead, tab) {
  return { name: entry?.name ?? lead?.title ?? tab, state: entry?.state ?? "idle", glyph: entry?.glyph ?? null };
}

function chipOf(place, lead) {
  if (place) return { project: place.project.name || place.project.id, folder: null, worktree: worktreeOf(place.folder, place.project) };
  return { project: null, folder: lead ? base(folderOf(lead)) : null, worktree: null };
}

function sessionGroup(tab, rows, { tabs, worlds, terminals, agentKeys }) {
  const terms = termsOfTab(terminals, tab);
  const entry = tabs?.[tab] ?? null;
  const lead = terms.find((term) => isAgent(term, agentKeys)) ?? terms[0];
  const chip = chipOf(placeOfTab(terms, worlds, agentKeys), lead);
  return { id: `s:${tab}`, tab, kind: "session", session: sessionOf(entry, lead, tab), ...markOf(entry), ...chip, rows };
}

function projectGroup({ world, project }, rows, worlds) {
  const found = (worlds ?? []).find((w) => w.id === world);
  const entry = (found?.projects ?? []).find((p) => p.id === project);
  return {
    id: `p:${world}/${project}`, tab: null, kind: "project", session: null,
    ...markOf(found), project: entry?.name || project, folder: null, rows,
  };
}

const outsideGroup = ({ folder }, rows) => ({
  id: `o:${folder}`, tab: null, kind: "outside", session: null, hue: null, project: null, folder, rows,
});

function ownerKey({ kind, ...owner }) {
  if (kind === "session") return `s:${owner.tab}`;
  if (kind === "project") return `p:${owner.world}/${owner.project}`;
  return `o:${owner.folder}`;
}

function groupFor(owner, rows, context) {
  if (owner.kind === "session") return sessionGroup(owner.tab, rows, context);
  if (owner.kind === "project") return projectGroup(owner, rows, context.worlds);
  return outsideGroup(owner, rows);
}

const KIND_ORDER = { session: 0, project: 1, outside: 2 };

function compareGroups(a, b) {
  if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  if (a.kind === "session") {
    const rank = (STATE_ORDER[a.session.state] ?? 2) - (STATE_ORDER[b.session.state] ?? 2);
    return rank || byText(a.session.name, b.session.name);
  }
  return byText(a.project ?? a.folder, b.project ?? b.folder);
}

const byPort = (a, b) => a.port - b.port;
const byWhat = (a, b) => byText(a.what, b.what) || byPort(a, b);

function ownersOf(ports, context) {
  const groups = new Map();
  for (const entry of ports.filter((p) => !HELD_ELSEWHERE.has(p.owner.kind))) {
    const key = ownerKey(entry.owner);
    const had = groups.get(key);
    if (had) had.rows.push(rowOf(entry));
    else groups.set(key, groupFor(entry.owner, [rowOf(entry)], context));
  }
  const owners = [...groups.values()].sort(compareGroups);
  for (const owner of owners) owner.rows.sort(byPort);
  return owners;
}

const AGENT_ACTIONS = Object.freeze(["copy"]);

function agentRow(entry, tabs) {
  const row = rowOf(entry);
  const tab = entry.owner.tab ?? null;
  const session = tab ? tabs?.[tab]?.name ?? null : null;
  return { ...row, tab, what: session ?? entry.owner.name, meta: session ? `${entry.owner.name} · ${row.address}` : row.address, actions: AGENT_ACTIONS };
}

const foldOf = (key, label, rows, open) => ({ key, label, count: rows.length, open: Boolean(open), rows: open ? rows : [] });

export function popupModel({ ports, tabs, worlds, terminals, agentKeys, open = null, over = null }) {
  const counts = countsOf(ports);
  const apps = foldOf("apps", "fold.apps", ports.filter((p) => p.owner.kind === "app").map(rowOf).sort(byWhat), open === "apps");
  const agents = foldOf("agents", "fold.agents", ports.filter((p) => p.owner.kind === "agent").map((p) => agentRow(p, tabs)).sort(byWhat), open === "agents");
  return {
    owners: ownersOf(ports, { tabs, worlds, terminals, agentKeys }),
    apps,
    agents: counts.agents || null,
    folds: [agents, apps],
    own: counts.own,
    over,
  };
}

const blockHeight = (count, size) => count * size.row2 + (count - 1) * BLOCK.line + BLOCK.mb;

export function popupHeight(model, size) {
  const owners = model.owners.reduce((sum, o) => sum + size.row + blockHeight(o.rows.length, size), 0);
  const empty = model.owners.length ? 0 : size.row;
  const shown = model.folds.filter((fold) => fold.count);
  const rows = shown.reduce((sum, fold) => sum + (fold.rows.length ? blockHeight(fold.rows.length, size) : 0), 0);
  const foot = shown.length ? FOOT_TOP + size.row : 0;
  return SIZE.head + Math.min(owners + empty + rows, SIZE.maxList) + foot + SIZE.edge;
}

export { anchorOf, atOver, popupAt } from "./popup.js";

export const droppedDuring = (before, now) => {
  const still = new Set(now.map((p) => p.pid));
  return new Set(before.map((p) => p.pid).filter((pid) => !still.has(pid)));
};
