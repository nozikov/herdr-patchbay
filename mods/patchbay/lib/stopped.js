import { rememberedPer } from "./memo.js";
import { withRecord, num } from "./record-base.js";
import { knownId } from "./session-id.js";
import { historyAgentOf } from "./history-agents.js";
import { isAsleepRecord } from "./asleep-store.js";
import { isAgentTerm, logAgentOf, standsAlone, liveAddresses, placeOfTerm, tabTitle } from "./live.js";
import { agentProgram } from "./asleep.js";
import { isLocal, processes, descendants } from "./sleep-rules.js";
import { stoppedFlagsOf } from "./launch-flags.js";

export const LEFT_FOR_MS = 10000;
export const REVIVE_WAIT_MS = 180000;
const BUSY_BEFORE_MS = 5000;

const label = (term, name) => term.labels?.[`revive.${name}`];
const seatOf = (term) => `${term.address}@${num(term.created_ms)}`;
const seatIndex = rememberedPer((records) => new Map(Object.entries(records).filter(([, r]) => r?.seat).map(([id, r]) => [r.seat, id])));
const idAtSeat = (records, seat) => seatIndex(records, "seats").get(seat);

const sameFlags = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function takeSeat(store, { id, agent, seat, seatFlags }) {
  const records = Object.fromEntries(Object.entries(store.records).map(([key, r]) => [key, r?.seat === seat ? { ...r, seat: null } : r]));
  return withRecord({ ...store, records }, id, { seat, agent, ...(seatFlags ? { seatFlags } : {}) });
}

function copiesById(live, terms) {
  const termAt = new Map((terms ?? []).map((term) => [term?.address, term]));
  const copies = new Map();
  for (const a of live ?? []) {
    const term = termAt.get(a.address);
    if (!knownId(a.id) || !isLocal(a.address) || !term) continue;
    const copy = { id: a.id, agent: a.agent, seat: seatOf(term), seatFlags: stoppedFlagsOf(a.agent, term.foreground?.argv) };
    copies.set(a.id, [...(copies.get(a.id) ?? []), copy]);
  }
  return copies;
}

const isNoted = (record, here) => Boolean(here && record.agent) && sameFlags(here.seatFlags, record.seatFlags);

export function withSeats(store, live, terms) {
  let next = store;
  for (const [id, own] of copiesById(live, terms)) {
    const record = next.records?.[id];
    if (!record) continue;
    const here = own.find((copy) => copy.seat === record.seat);
    if (!isNoted(record, here)) next = takeSeat(next, here ?? own[0]);
  }
  return next;
}

export function lastRuns(before, live, terms, now) {
  const termAt = new Map((terms ?? []).map((term) => [term?.address, term]));
  return new Map((live ?? []).filter((a) => termAt.has(a.address)).map((a) => {
    const term = termAt.get(a.address), was = before?.get(a.address);
    const busy = a.status === "working" || a.status === "blocked";
    return [a.address, { id: a.id, agent: a.agent, term, pid: a.pid, argv: term.foreground?.argv ?? null, busyAt: busy ? now : was?.busyAt ?? 0 }];
  }));
}

const runsAgent = (term, known) => Boolean(isAgentTerm(term, known) ?? logAgentOf(term));

function conversationLeftIn(term, records) {
  const seat = seatOf(term), labelled = knownId(label(term, "session"));
  const id = labelled ?? idAtSeat(records, seat);
  if (!id) return null;
  const record = records[id];
  if (record?.archived || isAsleepRecord(record) || (record?.seat && record.seat !== seat)) return null;
  const agent = labelled ? label(term, "agent") : record?.agent;
  return historyAgentOf(agent) ? { id, agent, term } : null;
}

function emptySeats(terms, known) {
  const addresses = liveAddresses(terms);
  return (terms ?? []).filter((term) => standsAlone(term, addresses) && addresses.has(term.address) && isLocal(term.address)
    && Boolean(term.foreground?.pid) && !runsAgent(term, known));
}

export function outdatedLabels({ terms, live, records, known }) {
  const liveIds = new Set((live ?? []).map((a) => a.id));
  const isOutdated = (term) => {
    const id = label(term, "session"), seat = liveIds.has(id) ? records?.[id]?.seat : null;
    return Boolean(seat) && seat !== seatOf(term);
  };
  return emptySeats(terms, known).filter(isOutdated).map((term) => term.address);
}

export function leftConversations({ terms, live, records, known }) {
  const liveIds = new Set((live ?? []).map((a) => a.id));
  return emptySeats(terms, known).map((term) => conversationLeftIn(term, records ?? {})).filter((x) => x && !liveIds.has(x.id));
}

export function vanishedRuns(before, live, terms) {
  const liveIds = new Set((live ?? []).map((a) => a.id)), addresses = new Set((terms ?? []).map((term) => term?.address));
  return [...(before?.values() ?? [])].filter((run) => run.term.keep === false && isLocal(run.term.address) && knownId(run.id) && historyAgentOf(run.agent)
    && !addresses.has(run.term.address) && !liveIds.has(run.id)).map(({ id, agent, term }) => ({ id, agent, term, vanished: true }));
}

export function waitBeforeStopped(term, now) {
  const shell = label(term, "shell"), resumedAt = num(Number(label(term, "resumed")));
  const mayBeRevived = (shell != null && Number(shell) !== term.pid) || now - resumedAt < REVIVE_WAIT_MS;
  return mayBeRevived ? REVIVE_WAIT_MS : LEFT_FOR_MS;
}

const AGENT_PROGRAMS = new Set(["claude", "codex", "opencode", "pi", "agy"]);
const RUNNER_AND_PROGRAM = 2;
const namesAgent = (args) => args.split(/\s+/).slice(0, RUNNER_AND_PROGRAM).some((word) => AGENT_PROGRAMS.has(word.split("/").pop().replace(/\.(js|exe)$/, "")));

export function processLeft(psText, shellPid, agentPid) {
  const all = processes(psText);
  if (!all.some((p) => p.pid === shellPid)) return null;
  if (agentPid && agentPid !== shellPid && all.some((p) => p.pid === agentPid && namesAgent(p.args))) return false;
  return !descendants(all, shellPid).some((p) => namesAgent(p.args));
}

export const diedAlone = (state) => state?.state === "finished" && state.reason !== "killed" && state.exit_code !== 0;

export const wasCutShort = (facts, run, leftAt) => facts?.turnState === "running" || facts?.pendingAsk === true
  || (num(run?.busyAt) > 0 && leftAt - run.busyAt <= BUSY_BEFORE_MS);

function labelledArgv(term) {
  try {
    const flags = JSON.parse(label(term, "flags") ?? "null");
    return Array.isArray(flags) ? [label(term, "agent"), ...flags] : null;
  } catch { return null; }
}

export const flagsLeft = (agent, term, run, record) => stoppedFlagsOf(agent, run?.argv) ?? record?.seatFlags ?? stoppedFlagsOf(agent, labelledArgv(term) ?? term.argv);

export function rowLeft({ id, agent, term, run }, spaceList, icons) {
  const { spaceId, tabId, space, tab } = placeOfTerm(term, new Map((spaceList ?? []).map((s) => [s.id, s])));
  const cwd = label(term, "cwd") ?? term.foreground?.cwd ?? term.cwd ?? null;
  return { id, agent, address: term.address, program: agentProgram(agent, run?.term.program?.icon ?? icons?.get(agent)), status: "idle", children: [], cwd, dir: cwd,
    spaceName: space?.name ?? null, tabName: tabTitle(tab, term, null), tab: tabId, space: spaceId, ownTabName: tab?.named ? tab.name : undefined };
}
