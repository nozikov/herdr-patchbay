import { formerOf, starOf, talkOf } from "./record-base.js";
import { priorityOf } from "./priority.js";
import { isAsleepRecord, stoppedMark } from "./asleep-store.js";
import { updateLeftOf } from "./update-left.js";
import { isParkedRecord } from "./parked-store.js";
import { sessionPlace, sessionProgram, UNTITLED } from "./session-merge.js";
import { taskOf } from "./task.js";
import { replyParts } from "./state.js";
import { isUnread } from "./store.js";
import { historyAgentOf } from "./history-agents.js";
import { programOf } from "./live.js";
import { knownId } from "./session-id.js";

export const agentProgram = (key, icon = null) => (historyAgentOf(key) ? programOf({ key, name: historyAgentOf(key).name, icon }) : null);

function updateOfRow(record) {
  const left = updateLeftOf(record);
  return left ? { update: { to: left.to, failed: left.failed, asks: left.asks === true, address: left.address, tab: left.tab } } : {};
}

const lookOf = (record) => ({
  pinnedAt: record.pinnedAt ?? 0, seenAt: record.seenAt ?? 0, shownAt: record.shownAt ?? 0,
  parked: isParkedRecord(record) ? { at: record.parkedAt, reason: record.parkedReason ?? "" } : null,
  notes: record.notes ?? [], startedBy: record.startedBy ?? null, startedFrom: record.startedFrom ?? null,
  ...starOf(record),
  ...talkOf(record),
  ...priorityOf(record),
  ...formerOf(record),
  ...(record.noTask === true ? { noTask: true } : {}),
});

function asleepState(record, stopped) {
  if (!isUnread(record)) return "idle";
  return stopped?.cut ? "waiting" : "done";
}

function asleepSession(id, record, config) {
  const snap = record.asleepSnap, stopped = stoppedMark(record);
  const place = sessionPlace(config, { ...record, projectId: record.projectId ?? snap.projectId }, snap.cwd);
  return {
    id, agent: snap.agent, name: record.name || snap.name || UNTITLED, task: taskOf(record, snap.branch, snap.cwd),
    ...place, ...lookOf(record),
    program: sessionProgram({ program: agentProgram(snap.agent, snap.icon) }, place.coordinates, config), cwd: snap.cwd, dir: snap.cwd, cwdExists: true, branch: snap.branch, bare: false,
    state: asleepState(record, stopped), blocking: false, waitingFor: null, question: null, command: null, activity: null,
    said: snap.said, outcome: replyParts(snap.said).short || null, lastAt: snap.lastAt, turnAt: 0, archived: false,
    children: [], childBlocked: false, tab: null, space: null, address: null, shown: false, settled: false,
    asleep: { at: record.asleepAt, ...updateOfRow(record), ...(stopped ? { stopped: true, cut: stopped.cut } : {}) },
  };
}

export function asleepSessions(store, live, config) {
  const records = store?.records ?? {};
  const taken = new Set((live ?? []).flatMap((s) => [s.id, records[s.id]?.parkedFrom]));
  return Object.entries(records).filter(([id, r]) => isAsleepRecord(r) && !r.archived && !taken.has(id))
    .map(([id, r]) => asleepSession(id, r, config));
}

export const inTheirTabs = (asleep) => asleep.filter((s) => s.asleep.update?.tab).map((s) => ({ ...s, tab: s.asleep.update.tab }));

export function withoutLeft(shells, asleep) {
  const left = new Set(asleep.map((s) => s.asleep?.update?.address).filter(Boolean));
  return left.size ? shells.filter((sh) => !left.has(sh.address)) : shells;
}

export function namedBack(live, store) {
  const known = new Set(live.map((a) => a.id)), back = new Map();
  for (const [id, record] of Object.entries(store?.records ?? {})) {
    const left = updateLeftOf(record);
    if (left && !left.failed && !known.has(id)) back.set(left.address, id);
  }
  return back.size ? live.map((a) => (!knownId(a.id) && back.has(a.address) ? { ...a, id: back.get(a.address) } : a)) : live;
}

export const withAsleep = (sessions, store, config) => {
  const asleep = asleepSessions(store, sessions, config);
  return asleep.length ? [...sessions, ...asleep].sort((a, b) => b.lastAt - a.lastAt) : sessions;
};
