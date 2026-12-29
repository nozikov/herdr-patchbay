import { whatOf, isPython } from "./what.js";
import { tabOfTerm } from "./term-place.js";

const SYSTEM_PATH = /^\/(System|usr|Library|opt|Applications)\//;
const SESSION_WORKTREES_HOME = ".herdr";
const APP_BINARY = /^\/(?:[^ ]| (?![-/]))*?\.app\/Contents\/MacOS\//;

export const trimmed = (path) => (typeof path === "string" ? path.replace(/\/+$/, "") : "");

export const under = (folder, root) => {
  const at = trimmed(folder);
  const base = trimmed(root);
  return Boolean(at) && Boolean(base) && (at === base || at.startsWith(`${base}/`));
};

export const isLive = (term) => Boolean(term) && (!term.state || term.state === "live");

export const tabOf = tabOfTerm;
export const folderOf = (term) => trimmed(term?.foreground?.cwd ?? term?.cwd);
export function isAgent(term, agentKeys) {
  const program = term?.program;
  if (!program?.key) return false;
  return program.agent === true || (Boolean(agentKeys?.has(program.key)) && program.shell !== true);
}

function sessionTerms(terminals, tabs, agentKeys) {
  return (terminals ?? []).filter((term) => {
    const tab = tabOf(term);
    if (!tab) return false;
    return tabs ? Object.hasOwn(tabs, tab) : isAgent(term, agentKeys);
  });
}

function ancestry(pid, procs) {
  const seen = new Set();
  const chain = [];
  for (let at = pid; Number.isInteger(at) && at > 1 && !seen.has(at); at = procs.get(at)?.ppid) {
    seen.add(at);
    chain.push(at);
  }
  return chain;
}

function byAgent({ pid }, { terminals, agentKeys }) {
  const hit = (terminals ?? []).find((term) => isAgent(term, agentKeys) && term.foreground?.pid === pid);
  return hit ? { kind: "agent", name: hit.program.name ?? hit.program.key, tab: tabOf(hit) } : null;
}

function termAbove(pid, { terms, procs }) {
  const chain = new Set(ancestry(pid, procs));
  return terms.find((term) => chain.has(term.foreground?.pid) || chain.has(term.pid)) ?? null;
}

const programName = (path) => path.split("/").pop().replace(/\.exe$/, "");

function byAgentProgram({ pid, exe, command }, context) {
  const name = [command, exe].map((path) => context.agentNames?.get(programName(path))).find(Boolean);
  return name ? { kind: "agent", name, tab: tabOf(termAbove(pid, context)) } : null;
}

function byAncestry({ pid }, context) {
  const hit = termAbove(pid, context);
  return hit ? { kind: "session", tab: tabOf(hit) } : null;
}

function byFolder({ cwd }, { terms, home, agentKeys }) {
  const inside = terms.filter((term) => isAgent(term, agentKeys) && folderOf(term) !== home && under(cwd, folderOf(term)));
  const deepest = Math.max(0, ...inside.map((term) => folderOf(term).length));
  const tabs = new Set(inside.filter((term) => folderOf(term).length === deepest).map(tabOf));
  return tabs.size === 1 ? { kind: "session", tab: [...tabs][0] } : null;
}

export const rootsOf = (project) => [project.folder, ...(project.repos ?? []), ...(project.worktreeRoots ?? [])];

const deepestRoot = (folder, project) =>
  Math.max(-1, ...rootsOf(project).filter((root) => under(folder, root)).map((root) => trimmed(root).length));

export function projectFor(folder, worlds) {
  let best = null;
  for (const world of worlds ?? []) {
    for (const project of world.projects ?? []) {
      const depth = deepestRoot(folder, project);
      if (depth >= 0 && depth > (best?.depth ?? -1)) best = { world, project, depth };
    }
  }
  return best;
}

function byProject({ cwd }, { worlds }) {
  const found = projectFor(cwd, worlds);
  return found ? { kind: "project", world: found.world.id, project: found.project.id } : null;
}

const inAppFolder = (cwd, home) => {
  if (!under(cwd, home) || trimmed(cwd) === home) return false;
  const [top] = trimmed(cwd).slice(home.length + 1).split("/");
  return top === "Library" || (top.startsWith(".") && top !== SESSION_WORKTREES_HOME);
};

const isAppBinary = (args, command) => APP_BINARY.test(args) && !isPython(command);

function byApp({ cwd, exe, args, command }, { home }) {
  const system = SYSTEM_PATH.test(exe) && !under(cwd, home);
  const app = !cwd || cwd === "/" || system || isAppBinary(args, command) || inAppFolder(cwd, home);
  return app ? { kind: "app", name: command } : null;
}

function outside({ cwd }, { home }) {
  const folder = under(cwd, home) ? `~${trimmed(cwd).slice(home.length)}` : cwd;
  return { kind: "outside", folder };
}

const RULES = [byProject, byApp, outside];

const ownerOf = (facts, context) =>
  [byAncestry, byFolder, ...RULES].reduce((found, rule) => found ?? rule(facts, context), null);

export function portsOf(input) {
  const { listeners, cwds, procs, home } = input;
  const terminals = (input.terminals ?? []).filter(isLive);
  const terms = sessionTerms(terminals, input.tabs, input.agentKeys);
  const context = { ...input, terminals, terms, home: trimmed(home) };
  return listeners.map(({ pid, port, command }) => {
    const args = procs.get(pid)?.args;
    const facts = { pid, cwd: cwds.get(pid) ?? null, exe: (args ?? "").trim().split(/\s+/)[0], args: args ?? "", command };
    const agent = byAgent(facts, context) ?? byAgentProgram(facts, context);
    if (agent) return { pid, port, command, name: agent.name, what: agent.name, owner: agent };
    return { pid, port, command, name: command, what: whatOf(command, args ?? command), owner: ownerOf(facts, context) };
  });
}
