import { hc, shared } from "herdr";
import { spaces } from "./now.js";
import { hold, isHeld } from "../lib/hold.js";
import { fallStopped } from "../lib/asleep-store.js";
import { liveSessions } from "../lib/live.js";
import { outdatedLabels, withSeats, lastRuns, leftConversations, vanishedRuns, waitBeforeStopped, processLeft, diedAlone, wasCutShort, flagsLeft, rowLeft } from "../lib/stopped.js";
import { flagsAfterStop } from "../lib/launch-flags.js";
import { resumeFolder } from "../lib/sleep-rules.js";
import { coreStateArgs } from "../lib/worktrees.js";
import { fileWrittenAt, processList, rightsOfProcess } from "../io.js";
import { placedTerminals } from "./placed.js";

const CHAT_RESTARTS = "patchbay.chat.restarting";
const LOOK_AGAIN_MS = 600000;
const CLOSED_WITHIN_MS = 15000;

const restartedByChat = (address, now) => {
  const restart = shared(CHAT_RESTARTS);
  return restart?.addr === address && now < restart.until;
};

function leftNow(view, terms) {
  const { live, store, knownKeys: known, closing } = view;
  const left = leftConversations({ terms, live, records: store.records, known });
  return left.filter((x) => !closing?.has(x.id));
}

function keepSeats(view, terms) {
  const seated = withSeats(view.store, view.live, terms);
  if (seated === view.store) return;
  view.store = seated;
  view.dirty = true;
  view.flush();
}

function dropOutdatedLabels(view, terms) {
  const asked = view.labelsDropped ?? new Set();
  const outdated = outdatedLabels({ terms, live: view.live, records: view.store.records, known: view.knownKeys });
  view.labelsDropped = new Set(outdated);
  for (const address of outdated) if (!asked.has(address)) hc(["label", address, "revive.session="]).catch(() => {});
}

function noteLeft(view, left, runs, now) {
  const was = view.leftAt ?? new Map();
  const kept = [...was.values()].filter((x) => x.vanished && !view.closing?.has(x.id) && !view.live.some((a) => a.id === x.id));
  view.leftAt = new Map([...kept, ...left].map((x) => {
    const known = was.get(x.id);
    const run = runs?.get(x.term.address);
    return [x.id, known ? { ...known, term: x.term } : { ...x, at: now, run: run?.id === x.id ? run : null, lookAt: now + waitBeforeStopped(x.term, now) }];
  }));
}

async function coreState(address) {
  try {
    const answer = await hc(coreStateArgs(address));
    return answer?.code === 0 ? JSON.parse(answer.stdout) : null;
  } catch { return null; }
}

async function stoppedAt(left, facts) {
  if (left.run) return left.at;
  const changed = (await coreState(left.term.address))?.status_ms;
  return Math.max(changed ?? 0, facts.lastAt ?? 0) || left.at;
}

async function sureItStopped(left, processes) {
  if (left.vanished) return diedAlone(await coreState(left.term.address));
  return processLeft(processes, left.term.pid, left.run?.pid) === true;
}

const closedAtTheStop = (writtenAt, at) => writtenAt !== null && Math.abs(writtenAt - at) <= CLOSED_WITHIN_MS;

function snapOfLeft(view, left, log, { process, sure }) {
  const row = rowLeft(left, spaces(), view.knownIcons);
  const [session] = liveSessions([row], { [left.id]: log.facts }, view.store, { config: view.config, exists: () => true, now: Date.now() });
  return { session, cwd: resumeFolder(left.agent, log.path, [log.facts.cwd, row.cwd, left.term.foreground?.cwd]),
    flags: flagsAfterStop(left.agent, flagsLeft(left.agent, left.term, left.run, view.store.records[left.id]), { ...log.facts.running, process }, sure), tabName: log.facts.title ? undefined : row.ownTabName };
}

async function lookAt(view, left, processes, cx) {
  if (!await sureItStopped(left, processes)) return false;
  const log = await view.readConversation(left.agent, left.id, cx);
  if (!log) return false;
  const [at, writtenAt, process] = await Promise.all([stoppedAt(left, log.facts), fileWrittenAt(log.path), rightsOfProcess(left.agent, left.id, left.run?.pid)]);
  if (!view.leftAt.has(left.id) || view.live.some((a) => a.id === left.id)) return false;
  const { session, cwd, flags, tabName } = snapOfLeft(view, left, log, { process, sure: closedAtTheStop(writtenAt, at) });
  if (!cwd) return false;
  view.store = fallStopped(view.store, session, { cwd, flags, tabName, cut: wasCutShort(log.facts, left.run, left.at), at }, Date.now());
  view.dirty = true;
  view.leftAt.delete(left.id);
  return true;
}

function setNextLook(view, left) {
  const now = view.leftAt.get(left.id);
  if (left.vanished) view.leftAt.delete(left.id);
  else if (now) now.lookAt = Date.now() + LOOK_AGAIN_MS;
}

async function lookAtAll(view, due, cx) {
  const processes = due.some((x) => !x.vanished) ? await processList() : "";
  let stopped = 0;
  for (const left of due) {
    if (await lookAt(view, left, processes, cx)) stopped++;
    else setNextLook(view, left);
  }
  if (!stopped) return;
  view.publish();
  await view.flush();
  cx.notify();
}

const LOOK_HELD_MS = 120000;

export const stoppedMethods = {
  watchStopped(cx) {
    if (!cx || this.role !== "sidebar" || !this.store || !this.config || this.agentsUnnamed) return;
    const now = Date.now(), terms = placedTerminals(), runs = this.lastRuns;
    keepSeats(this, terms);
    dropOutdatedLabels(this, terms);
    noteLeft(this, [...leftNow(this, terms), ...vanishedRuns(runs, this.live, terms)], runs, now);
    this.lastRuns = lastRuns(runs, this.live, terms, now);
    if (isHeld(this, "look at stopped")) return;
    const due = [...this.leftAt.values()].filter((x) => now >= x.lookAt && !restartedByChat(x.term.address, now));
    if (!due.length) return;
    const looking = hold(this, "look at stopped", LOOK_HELD_MS);
    cx.spawn(async (cx) => {
      try { await lookAtAll(this, due, cx); } finally { looking.free(); }
    });
  },
};
