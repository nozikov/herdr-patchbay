import { askerOf } from "./state-summary.js";
import { defaultWhere } from "./new-session.js";
import { OWN } from "./coordinator-settings.js";
import { briefWithTail } from "./coordinator-texts.js";

export const START_CLAIM_MS = 120000;
export const START_LATE_MS = 10000;

const worldById = (config, id) => (config?.worlds ?? []).find((w) => w.id === id);

export function starter(config, cards, { terminal, cwd }) {
  const who = askerOf(config, cards, { terminal, cwd });
  if (who.error || !who.card) return { error: "Only a Patchbay session can start sessions." };
  const world = worldById(config, who.worldId);
  if (!world) return { error: "Only a Patchbay session can start sessions." };
  return { world, card: who.card };
}

export function busyStarts({ cards, inFlight, worldId, now }) {
  const list = cards ?? [];
  const names = list
    .filter((c) => c && !c.closed && c.startedBy === worldId && c.state === "working")
    .map((c) => c.name);
  for (const entry of inFlight ?? []) {
    if (!entry || entry.worldId !== worldId || now - entry.at >= START_CLAIM_MS) continue;
    const card = entry.tab
      ? list.find((c) => c && c.tab === entry.tab)
      : list.find((c) => c && !c.closed && c.startedBy === worldId && c.name === entry.name);
    if (card && (card.state === "working" || card.state === "waiting" || card.state === "done")) continue;
    names.push(`${entry.name} (starting)`);
  }
  return names;
}

export function limitError(world, busy) {
  const name = world?.name || world?.id || "";
  const names = (busy ?? []).map((n) => `"${n}"`).join(", ");
  return `${(busy ?? []).length} sessions started in "${name}" are working: ${names}. Start this one when one of them finishes.`;
}

export function startInput(args, config, worldName, parent) {
  const projectId = args.project;
  const where = args.where === "folder" ? "project" : args.where ?? (args.talk === true ? "project" : defaultWhere(config, projectId));
  const starts = config.sessionStarts, talk = args.talk === true;
  return {
    name: args.name,
    projectId,
    where,
    task: args.task ?? null,
    branch: args.branch ?? null,
    agent: args.agent ?? (starts.agent === OWN ? null : starts.agent),
    firstMessage: briefWithTail(args.brief, worldName, talk ? { ...parent, talk } : parent),
    ...(talk ? { talk } : {}),
    launch: { perm: starts.perm, model: null, effort: null },
  };
}

function parentsOf(psText) {
  const parent = new Map();
  for (const line of String(psText ?? "").split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const p = Number(parts[0]);
    const pp = Number(parts[1]);
    if (Number.isInteger(p) && Number.isInteger(pp)) parent.set(p, pp);
  }
  return parent;
}

function terminalsByPid(terms) {
  const byPid = new Map();
  for (const term of terms ?? []) {
    for (const key of [term?.pid, term?.foreground?.pid]) {
      if (Number.isInteger(key)) byPid.set(key, term);
    }
  }
  return byPid;
}

function walkToTerm(parent, byPid, pid) {
  let current = pid;
  const seen = new Set();
  for (let i = 0; i < 32; i += 1) {
    if (!Number.isInteger(current) || seen.has(current)) return null;
    seen.add(current);
    const term = byPid.get(current);
    if (term) return term.address ?? null;
    current = parent.get(current);
  }
  return null;
}

export function terminalOfPid(psText, terms, pid) {
  return walkToTerm(parentsOf(psText), terminalsByPid(terms), pid);
}

export function startedText({ name, projectId, plan, address }) {
  const place = plan?.createWorktree
    ? `worktree ${plan.cwd} on branch ${plan.createWorktree.branch}`
    : `folder ${plan?.cwd}`;
  const terminal = address
    ? `Terminal ${address}; it gets your brief as its first message.`
    : `Its terminal is not known yet; patchbay-state will show it.`;
  return `Started "${name}" in project ${projectId}, ${place}. ${terminal}`;
}
