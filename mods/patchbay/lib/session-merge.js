import { markOf } from "./world-mark.js";
import { projectForCwd } from "./config.js";
import { rememberedPer } from "./memo.js";
import { taskOf } from "./task.js";
import { sessionState, restsThoughReportedWorking, replyParts, withoutCode, asksItself } from "./state.js";
import { VIEWS } from "./store.js";
import { formerOf, starOf, talkOf } from "./record-base.js";
import { priorityOf } from "./priority.js";
import { coordinatedWorld } from "./coordinator.js";

export const UNTITLED = "Untitled";

const placeOfCwd = rememberedPer(projectForCwd);

export function placeOf(config, record, cwd) {
  if (record?.projectId) {
    const world = config.worlds.find((w) => w.projects.some((p) => p.id === record.projectId));
    if (world) return { worldId: world.id, projectId: record.projectId };
  }
  return placeOfCwd(config, cwd) ?? { worldId: null, projectId: null };
}

function waitingFor(facts, live) {
  if (facts?.pendingAsk === true) return "ask";
  if (live?.status === "blocked") return "permission";
  if (live?.childBlocked === true) return "subagent";
  return null;
}

const text = (v) => (typeof v === "string" && v ? v : null);

const bareSeenAt = (record) => record?.statusAt ?? record?.firstSeenAt ?? 0;

const readTimes = (r) => ({ seenAt: r.seenAt ?? 0, unreadAt: r.unreadAt ?? 0, dismissedAt: r.dismissedAt ?? 0, finishedAt: r.finishedAt ?? 0 });

function stateInput(facts, record, live, config, now) {
  const [f, r, l] = [facts ?? {}, record ?? {}, live ?? {}];
  return {
    live: l.status ?? null,
    commands: l.commands ?? 0,
    quiet: l.quiet ?? null,
    lastAt: f.lastAt ?? 0,
    agent: f.agent,
    turnState: f.turnState,
    pendingAsk: f.pendingAsk === true,
    childBlocked: l.childBlocked === true,
    childWorking: Array.isArray(l.children) && l.children.some((c) => c?.state === "working"),
    lastAssistantText: f.lastAssistantText ?? "",
    lastAssistantAt: l.bare ? bareSeenAt(r) : f.lastAssistantAt ?? 0,
    lastUserAt: f.lastUserAt ?? 0,
    ...readTimes(r),
    logExists: Boolean(facts),
    now,
    highlight: config?.sidebar?.highlightUntilOpened !== false,
  };
}

const restOf = (input, now) => (restsThoughReportedWorking(input, now) ? { rests: true, ...(input.commands ? { commands: input.commands } : {}) } : {});

const named = (facts, record, branch, cwd) => ({
  name: record?.name || facts?.title || UNTITLED,
  task: taskOf(record, branch, cwd),
  ...(record?.noTask === true ? { noTask: true } : {}),
  review: record?.review || null,
  idea: record?.idea || null,
  ideaAt: record?.ideaAt ?? 0,
});

function kept(record, live) {
  let position = "asleep";
  if (record) position = record.position;
  else if (live) position = "tab";
  return {
    position,
    view: VIEWS.includes(record?.view) ? record.view : null,
    archived: record?.archived ?? false,
    pinnedAt: record?.pinnedAt > 0 ? record.pinnedAt : 0,
    shownAt: record?.shownAt ?? 0,
    ...starOf(record),
    ...talkOf(record),
    ...priorityOf(record),
    ...formerOf(record),
  };
}

const parkedOf = (record) => ({
  parked: record?.parkedAt > 0 ? { at: record.parkedAt, reason: record.parkedReason ?? "" } : null,
  notes: Array.isArray(record?.notes) ? record.notes : [],
});

const liveRest = (live) => ({
  children: Array.isArray(live?.children) ? live.children : [],
  childBlocked: live?.childBlocked === true,
  tab: live?.tab ?? null,
  space: live?.space ?? null,
  shown: live?.shown === true,
  settled: live?.settled === true,
});

const saidOf = (why, facts) => (why === "ask" ? text(facts?.askText) : null) ?? text(withoutCode(facts?.lastAssistantText).trim());
const turnAtOf = (facts) => facts?.lastUserAt ?? 0;

function told(why, state, faded, facts) {
  const reply = () => replyParts(facts?.lastAssistantText).short;
  let question = null;
  if (why === "ask") question = text(facts?.askText) ?? reply();
  else if (why === null && !faded && (state === "waiting" || state === "seen")) question = reply();
  return {
    waitingFor: why,
    question,
    command: why === "permission" ? text(facts?.pendingTool) : null,
    outcome: state === "done" || state === "idle" || faded ? text(reply()) : null,
    said: saidOf(why, facts),
  };
}

const lastAtOf = (facts, record, live) => (live?.bare ? bareSeenAt(record) : facts?.lastAt ?? 0);
const shownState = (state, live) => (live?.bare && state === "idle" && live.status === "done" ? "seen" : state);

export function sessionPlace(config, record, cwd) {
  const led = coordinatedWorld(config, record, cwd);
  return led ? { worldId: led, projectId: null, coordinates: led } : placeOf(config, record, cwd);
}

export function sessionProgram(live, coordinates, config) {
  if (!coordinates) return live?.program ?? null;
  const { pic } = markOf(config?.worlds?.find((w) => w.id === coordinates));
  return { ...live?.program, coordinator: true, ...(pic ? { pic } : {}) };
}
const startOrigin = (record) => ({ startedBy: record?.startedBy ?? null, startedFrom: record?.startedFrom ?? null });

const unseenAsk = (why, live) => (live?.quiet && asksItself({ waitingFor: why }) ? { asking: true } : {});

function buildSession(id, facts, record, live, env) {
  const cwd = facts?.cwd || null;
  const branch = facts?.branch ?? null;
  const input = stateInput(facts, record, live, env.config, env.now);
  const { state, blocking, faded } = sessionState(input);
  const place = sessionPlace(env.config, record, cwd);
  const why = state === "waiting" && blocking ? waitingFor(facts, live) : null;
  return {
    id,
    agent: facts?.agent ?? null,
    ...named(facts, record, branch, cwd),
    ...place,
    ...startOrigin(record),
    cwd,
    cwdExists: cwd ? Boolean(env.exists(cwd)) : false,
    branch,
    bare: live?.bare === true,
    program: sessionProgram(live, place.coordinates, env.config),
    lastAt: lastAtOf(facts, record, live),
    state: shownState(state, live),
    blocking,
    ...restOf(input, { state, blocking }),
    ...unseenAsk(why, live),
    ...kept(record, live),
    ...parkedOf(record),
    ...liveRest(live),
    ...told(why, state, faded, facts),
    activity: facts?.activity ?? null,
    turnAt: turnAtOf(facts),
  };
}

export function mergeSessions(facts, store, live, env) {
  const records = store?.records ?? {};
  const liveMap = live ?? {};
  const out = [];
  const seen = new Set();
  const own = (map, id) => (Object.hasOwn(map, id) ? map[id] : undefined);
  for (const f of facts) {
    seen.add(f.id);
    out.push(buildSession(f.id, f, own(records, f.id), own(liveMap, f.id), env));
  }
  for (const [id, record] of Object.entries(records)) {
    if (!seen.has(id)) out.push(buildSession(id, null, record, own(liveMap, id), env));
  }
  return out.sort((a, b) => b.lastAt - a.lastAt);
}
