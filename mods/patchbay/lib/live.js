import { bindingFor } from "./binding.js";
import { rememberedPer } from "./memo.js";
import { mergeSessions, placeOf } from "./session-merge.js";
import { isSide } from "./side.js";
import { commandsLeft } from "./commands-left.js";
import { isChildTerm, terminalChild, taskChildren } from "./children.js";
import { tabOfTerm, spaceOfTerm } from "./term-place.js";

const AGENT_OF_PROGRAM = new Map([["claude", "claude"], ["codex", "codex"], ["opencode", "opencode"], ["pi", "pi"], ["agy", "antigravity"]]);
const LOG_AGENTS = new Set(AGENT_OF_PROGRAM.values());
const SHELLS = new Set(["zsh", "bash", "fish", "sh"]);
export const bareId = (address, pid) => `t-${String(address).replace(/[^A-Za-z0-9_-]/g, "_")}-${pid}`;
export const watchBatch = (dir, paths) => (paths.length ? paths : [dir]);

export const isBareId = (id) => typeof id === "string" && /^t-[A-Za-z0-9_-]+-\d+$/.test(id);
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const basename = (p) => (typeof p === "string" ? p.split("/").pop() : "");
const str = (v) => (typeof v === "string" && v ? v : null);

export const isSessionId = (id) => typeof id === "string" && SESSION_ID.test(id);

export function isLogOf(agent, id, path) {
  const name = basename(path);
  if (agent === "codex") return name.startsWith("rollout-") && name.endsWith(`${id}.jsonl`);
  if (agent === "pi") return name.endsWith(`_${id}.jsonl`);
  if (agent === "antigravity") return path.endsWith(`/brain/${id}/.system_generated/logs/transcript_full.jsonl`);
  return name === `${id}.jsonl`;
}

export function largestFile(statOutput) {
  let best = null;
  let size = -1;
  for (const line of String(statOutput).split("\n")) {
    const m = line.match(/^(\d+) (.+)$/);
    if (m && Number(m[1]) > size) { size = Number(m[1]); best = m[2]; }
  }
  return best;
}

export function sameFacts(a, b) {
  if (!a || !b) return a === b;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

export const idResolvesItself = (agent) => LOG_AGENTS.has(agent);

export function logAgentOf(term) {
  if (term?.state && term.state !== "live") return null;
  const name = basename(term?.foreground?.argv?.[0]);
  return AGENT_OF_PROGRAM.get(name) ?? null;
}

export function isAgentTerm(term, known = new Set()) {
  if (!term || (term.state && term.state !== "live")) return null;
  const p = term.program;
  return p?.key && (p.agent === true || (known.has(p.key) && p.shell !== true)) ? p.key : null;
}

const isLive = (t) => !t.state || t.state === "live";

export const liveAddresses = (terms) => new Set((terms ?? []).filter((t) => t && isLive(t)).map((t) => t.address));

export function placeOfTerm(t, spaceById) {
  const spaceId = spaceOfTerm(t);
  const tabId = tabOfTerm(t);
  const space = spaceId ? spaceById.get(spaceId) : undefined;
  const tab = tabId ? space?.tabs?.find((x) => x.id === tabId) : undefined;
  return { spaceId, tabId, space, tab, shown: Boolean(tab?.active && space?.active), settled: Boolean(tab?.settled) };
}

export function tabTitle(tab, t, fallback) {
  if (!tab) return fallback;
  return tab.named ? tab.name : str(t.title) ?? tab.name;
}

function childrenOf(terms, byAddress, liveAddr) {
  const children = new Map();
  const blockedChild = new Set();
  for (const t of terms ?? []) {
    if (!isChildTerm(t) || !liveAddr.has(t.parent)) continue;
    const a = byAddress.get(t.address);
    children.set(t.parent, [...(children.get(t.parent) ?? []), terminalChild(t, a)]);
    if (a?.status === "blocked") blockedChild.add(t.parent);
  }
  return { children, blockedChild };
}

const boundTo = ({ boundTo: find, bindings, boot }, t) => (find ? find(t) : bindingFor(bindings, t, boot));

function conversationIdOf(t, pids, chat) {
  if (!logAgentOf(t)) return null;
  return str(t.labels?.["revive.session"]) ?? boundTo(chat, t)?.id ?? str(pids?.[t.foreground?.pid]);
}

export const standsAlone = (t, liveAddr) => Boolean(t) && !(t.parent && liveAddr.has(t.parent)) && !isSide(t);

export const programOf = (p) => ({ key: p.key, name: p.name ?? p.key, icon: p.icon ?? null });

const statusOf = (t, a) => a?.status ?? (typeof t.status === "string" ? t.status : null) ?? "idle";

export const isSilentTerm = (t) => typeof t?.reported === "boolean" && typeof t.status !== "string";
const quietOf = (t, a) => (!a && isSilentTerm(t) ? { quiet: { since: t.status_ms ?? t.created_ms ?? 0 } } : {});

const commandsOf = (t) => {
  const commands = commandsLeft(t.report?.msg);
  return commands ? { commands } : {};
};

const foldersOf = (t) => ({
  cwd: str(t.labels?.["revive.cwd"]) ?? str(t.foreground?.cwd) ?? str(t.cwd),
  dir: str(t.foreground?.cwd) ?? str(t.cwd),
});

const namesOf = (t, a, space, tab) => ({
  spaceName: str(space?.name) ?? str(a?.space_name),
  tabName: tabTitle(tab, t, str(a?.tab_name) ?? str(t.title)),
});

function agentRow(t, a, place, kids, idInfo) {
  const { spaceId, tabId, space, tab, shown, settled } = place;
  return {
    address: t.address, id: idInfo.id, agent: idInfo.agent, bare: !idInfo.realId,
    program: programOf(t.program),
    status: statusOf(t, a),
    ...quietOf(t, a),
    ...commandsOf(t),
    children: (kids.children.get(t.address) ?? []).map((k) => ({ ...k, beside: k.tab != null && k.tab === tabId })),
    childBlocked: kids.blockedChild.has(t.address),
    ...foldersOf(t),
    ...namesOf(t, a, space, tab),
    tab: tabId, space: spaceId, shown, settled,
    pid: t.foreground?.pid ?? null,
    ...(shellOf(t) ? { behindShell: true } : {}),
  };
}

const changedAtOf = (t) => t.status_ms ?? t.created_ms ?? 0;

export function currentFirst(rows, terms) {
  const changedAt = new Map(terms.map((t) => [t?.address, changedAtOf(t ?? {})]));
  const betterCopy = (a, b) => Number(Boolean(b.tab)) - Number(Boolean(a.tab)) || changedAt.get(b.address) - changedAt.get(a.address);
  const byId = new Map();
  for (const a of rows) byId.set(a.id, [...(byId.get(a.id) ?? []), a]);
  return [...byId.values()].flatMap((copies) => copies.sort(betterCopy));
}

export function copyTabs(sessions, live) {
  const byId = new Map((sessions ?? []).map((s) => [s.id, s]));
  return (live ?? []).filter((a) => a.tab && byId.has(a.id) && byId.get(a.id).tab !== a.tab).map((a) => ({ ...byId.get(a.id), tab: a.tab }));
}

export function liveAgents(terms, { agents, spaces, pids, known, ...chat } = {}) {
  const byAddress = new Map((agents ?? []).map((a) => [a.address, a]));
  const spaceById = new Map((spaces ?? []).map((s) => [s.id, s]));
  const liveAddr = liveAddresses(terms);
  const kids = childrenOf(terms, byAddress, liveAddr);
  const out = [];
  for (const t of terms ?? []) {
    if (!standsAlone(t, liveAddr)) continue;
    const agent = isAgentTerm(t, known);
    if (!agent) continue;
    const realId = conversationIdOf(t, pids, chat);
    if (!realId && !Number.isInteger(t.foreground?.pid)) continue;
    const id = realId ?? bareId(t.address, t.foreground.pid);
    out.push(agentRow(t, byAddress.get(t.address), placeOfTerm(t, spaceById), kids, { agent, id, realId }));
  }
  return currentFirst(out, terms ?? []);
}

export function addressIds(live) {
  return new Map((live ?? []).map((a) => [a.address, { id: a.id, agent: a.agent, behindShell: a.behindShell === true }]));
}

const followsTo = (old, a, records) => (isBareId(a.id) ? isBareId(old.id) && old.behindShell : isBareId(old.id) || !Object.hasOwn(records ?? {}, a.id));

export function idChanges(prev, live, records = {}) {
  if (!prev?.size) return [];
  const ids = new Set((live ?? []).map((a) => a.id));
  const out = [];
  for (const a of live ?? []) {
    const old = prev.get(a.address);
    if (old && old.id !== a.id && old.agent === a.agent && !ids.has(old.id) && followsTo(old, a, records)) out.push([old.id, a.id]);
  }
  return out;
}

function shellOf(term) {
  const name = basename(term?.foreground?.argv?.[0]).replace(/^-/, "");
  return SHELLS.has(name) ? name : null;
}

function agentTabsOf(terms, known, childOfLive) {
  const agentTabs = new Set();
  for (const t of terms ?? []) {
    const tab = tabOfTerm(t);
    if (t && !childOfLive(t) && tab && isAgentTerm(t, known)) agentTabs.add(tab);
  }
  return agentTabs;
}

export function liveShells(terms, spaceList, known) {
  const spaceById = new Map((spaceList ?? []).map((s) => [s.id, s]));
  const liveAddr = liveAddresses(terms);
  const childOfLive = (t) => Boolean(t.parent) && liveAddr.has(t.parent);
  const agentTabs = agentTabsOf(terms, known, childOfLive);
  const out = [];
  for (const t of terms ?? []) {
    if (!t || childOfLive(t) || !isLive(t) || !shellOf(t)) continue;
    const { spaceId, tabId, space, tab, shown } = placeOfTerm(t, spaceById);
    if (tabId && agentTabs.has(tabId)) continue;
    out.push({
      address: t.address, tab: tabId, space: spaceId, spaceName: str(space?.name),
      cwd: str(t.foreground?.cwd) ?? str(t.cwd),
      title: tabTitle(tab, t, str(t.title)),
      shown,
    });
  }
  return out;
}

export function shellClose(terms, known, address) {
  const sh = str(address) ? liveShells(terms, [], known).find((x) => x.address === address) : null;
  if (!sh) return null;
  const shared = (terms ?? []).some((t) => t && t.address !== sh.address && !t.parent && isLive(t) && tabOfTerm(t) === sh.tab);
  return sh.tab && !shared ? ["tab.close", { id: sh.tab, confirmed: true }] : ["terminal.kill", { terminal: sh.address }];
}

export function spaceMatches(project, spaceName) {
  const name = typeof spaceName === "string" ? spaceName.toLowerCase() : null;
  return Boolean(name && project && (project.id.toLowerCase() === name
    || (project.folder && basename(project.folder).toLowerCase() === name)));
}

function projectOfSpace(config, spaceName) {
  for (const w of config.worlds) {
    for (const p of w.projects) if (spaceMatches(p, spaceName)) return { worldId: w.id, projectId: p.id };
  }
  return null;
}

const placeOfSpace = rememberedPer(projectOfSpace);

export function placeForSpace(config, spaceName, cwd) {
  const byFolder = placeOf(config, null, cwd);
  return byFolder.projectId ? byFolder : placeOfSpace(config, spaceName) ?? byFolder;
}

export function stubFacts(a) {
  return { id: a.id, agent: a.agent, cwd: a.cwd ?? "", branch: null, title: a.tabName ?? null,
    firstAt: 0, lastAt: 0, lastAssistantText: "", lastAssistantAt: 0, lastUserAt: 0, pendingAsk: false, turns: 0,
    askText: null, pendingTool: null, activity: null };
}

function factsFor(a, f, own) {
  if (f) return { ...f, title: f.title || a.tabName || null, cwd: f.cwd || a.cwd || "" };
  return { ...stubFacts(a), lastAt: own[a.id]?.statusAt ?? 0 };
}

function liveEntry(a, children) {
  return { bare: a.bare === true, program: a.program ?? null, status: a.status, children, address: a.address, childBlocked: a.childBlocked === true,
    tab: a.tab ?? null, space: a.space ?? null, shown: a.shown === true, settled: a.settled === true, quiet: a.quiet ?? null, commands: a.commands ?? 0 };
}

const logFactsOf = (factsById, id) => (Object.hasOwn(factsById ?? {}, id) ? factsById[id] : null);

function placeUnplacedBySpace(sessions, records, byId, config) {
  const known = new Set(config.worlds.flatMap((w) => w.projects.map((p) => p.id)));
  for (const s of sessions) {
    if (s.coordinates || known.has(records[s.id]?.projectId)) continue;
    const a = byId.get(s.id);
    Object.assign(s, placeForSpace(config, a.spaceName, a.cwd));
  }
}

export function liveSessions(live, factsById, store, { config, exists, now } = {}) {
  const byId = new Map();
  for (const a of live) if (!byId.has(a.id)) byId.set(a.id, a);
  const facts = [];
  const liveMap = {};
  const records = {};
  const own = store?.records ?? {};
  for (const [id, a] of byId) {
    const f = logFactsOf(factsById, id);
    facts.push(factsFor(a, f, own));
    liveMap[id] = liveEntry(a, [...(a.children ?? []), ...taskChildren(f?.tasks)]);
    if (Object.hasOwn(own, id)) records[id] = own[id];
  }
  const sessions = mergeSessions(facts, { version: 1, records }, liveMap, { config, exists, now });
  placeUnplacedBySpace(sessions, records, byId, config);
  for (const s of sessions) {
    s.dir = byId.get(s.id)?.dir ?? null;
    s.address = byId.get(s.id)?.address ?? null;
  }
  return sessions;
}
