import { fallAsleep, forgetSleep } from "../lib/asleep-store.js";
import { CLEAN_JUST_WROTE_MS } from "../lib/clean-slate.js";
import { resumeRequestOf } from "../lib/parked.js";
import { knownId } from "../lib/session-id.js";
import { quotesAsPosix } from "../lib/shell-line.js";
import { boxWords } from "../lib/sleep-rules.js";
import { heldByDaemon, onlyBoxHolds } from "../lib/update-rules.js";
import { leaveMark, markAsks, markFailed, opened, withoutMark } from "../lib/update-left.js";
import { withRecord } from "../lib/record-base.js";
import { screenOf } from "../io.js";
import { boxWithoutSuggestion } from "./box-probe.js";
import { refreshRole, settleRole } from "./clean-slate-role.js";
import { ownerWroteSince } from "./clean-slate-share.js";
import { factsOf, stored } from "./sleep.js";
import { holdSession, isSentTo, letGo } from "./update-hold.js";
import { RUN, takeLead } from "./update-lead.js";
import { terminalAt } from "./update-look.js";
import { endAgent, startLine, typeStart, waitUp } from "./update-steps.js";
import { holdLeft } from "./update-watch.js";

const ID_WAIT_MS = 20000;
const ID_POLL_MS = 500;
const RESTS = new Set(["idle", "done"]);
const UP = { kind: "up" };
const LOST = { kind: "lost" };
const ASKS = { kind: "asks" };
const OTHER_TALK = { kind: "other" };
const UNKNOWN = { kind: "unknown" };
const OUTCOMES = new Map([["up", UP], ["asks", ASKS], ["shell", LOST], ["ended", LOST]]);
const GOES_ON = new Set([ASKS, UNKNOWN]);
const kept = (reason) => ({ kind: "kept", reason });

function change(view, store) {
  view.store = store;
  view.dirty = true;
}

const hasShellBehind = (terminal) => quotesAsPosix(terminal?.argv?.[0]) && terminal.foreground?.pid !== terminal.pid;

export async function placeFacts(view, session, alone, cx) {
  const { id, address, agent } = session;
  const [facts, terminal] = await Promise.all([factsOf(view, session), terminalAt(address)]);
  Object.assign(facts, { shell: hasShellBehind(terminal), copies: view.live.filter((a) => a.id === id).length, pid: terminal?.foreground?.pid,
    inDaemon: heldByDaemon(agent, terminal?.foreground?.argv) });
  if (ownerWroteSince(address, Date.now() - CLEAN_JUST_WROTE_MS)) facts.draft = true;
  facts.words = facts.box === "empty" ? "" : boxWords(agent, await screenOf(address));
  if (onlyBoxHolds(facts)) facts.box = await boxWithoutSuggestion(view, { id, address, agent, onScreen: !alone }, cx);
  return facts;
}

async function isTouched(run) {
  const terminal = await terminalAt(run.address);
  if (terminal?.foreground?.pid !== run.pid || !RESTS.has(terminal.status?.state ?? "idle")) return true;
  const words = boxWords(run.agent, await screenOf(run.address));
  if (words === null || (words !== "" && words !== run.words)) return true;
  return isSentTo(run.address) || ownerWroteSince(run.address, Date.now() - CLEAN_JUST_WROTE_MS);
}

async function talkIsBack(view, run, cx) {
  for (const start = Date.now(); Date.now() - start < ID_WAIT_MS;) {
    view.needPids = true;
    const id = knownId(view.live.find((a) => a.address === run.address)?.id);
    if (id) return id === run.sessionId;
    await cx.sleep(ID_POLL_MS);
  }
  return true;
}

async function openInPlace(view, run, cx) {
  if (!await typeStart(run, cx)) return UNKNOWN;
  const outcome = OUTCOMES.get(await waitUp(view, run, cx)) ?? UNKNOWN;
  return outcome === UP && !await talkIsBack(view, run, cx) ? OTHER_TALK : outcome;
}

async function swapProgram(view, run, cx) {
  if (!await stored(view, cx)) return kept("failed");
  await refreshRole(view, run);
  if (!await startLine(view, run, resumeRequestOf(run.sessionId, view.store.records[run.sessionId]))) return kept("failed");
  if (await isTouched(run)) return kept("typed");
  if (!takeLead(view, RUN)) return kept("another");
  run.ending = true;
  const end = await endAgent(run, cx);
  if (end === "alive") return kept("alive");
  return end === "shell" ? openInPlace(view, run, cx) : OUTCOMES.get(end) ?? UNKNOWN;
}

function keepOutcome(view, run, { kind, reason }) {
  const { sessionId: id } = run;
  if (kind === "lost") change(view, markFailed(view.store, id));
  else if (kind === "up") change(view, opened(view.store, id));
  else if (kind === "other") change(view, withoutMark(view.store, id));
  else if (kind === "asks") change(view, markAsks(view.store, id));
  else if (kind === "kept") change(view, withRecord(forgetSleep(view.store, id), id, reason === "alive" ? {} : { updatedAt: run.updatedBefore }));
}

async function runHeld(view, run, steps, cx) {
  let outcome = UNKNOWN;
  try { holdSession(view, run); outcome = await steps(view, run, cx); } catch (e) {
    console.log(`patchbay: update: ${e?.message ?? e}`);
    if (!run.ending) outcome = kept("failed");
  } finally {
    if (view.store.records[run.sessionId]?.updateLeft) keepOutcome(view, run, outcome);
    letGo(view, run);
    if (GOES_ON.has(outcome) && view.store.records[run.sessionId]?.updateLeft) holdLeft(view, run.sessionId);
    run.cleared = outcome === UP;
    settleRole(view, run);
    view.tick(cx);
    await view.flush();
    cx.notify();
  }
  return outcome;
}

const worldNameOf = (view, id) => view.config?.worlds?.find((w) => w.id === id)?.name || id;

function runOf(view, session, { from, to }) {
  const worldId = session.coordinates ?? null;
  return { sessionId: session.id, agent: session.agent, worldId, world: worldNameOf(view, worldId), from, to };
}

export function moveSession(view, session, facts, versions, cx) {
  const { id, address, tab, space } = session;
  const run = { ...runOf(view, session, versions), address, tab, pid: facts.pid, words: facts.words, updatedBefore: view.store.records?.[id]?.updatedAt ?? 0 };
  const now = Date.now(), { from, to } = versions;
  change(view, leaveMark(fallAsleep(view.store, session, facts, now), id, { at: now, address, tab, space, from, to, pid: facts.pid }));
  return runHeld(view, run, swapProgram, cx);
}

export function openAgain(view, session, left, cx) {
  const run = { ...runOf(view, session, left), address: left.address, tab: left.tab, ending: true };
  change(view, leaveMark(view.store, session.id, { ...left, at: Date.now() }));
  return runHeld(view, run, async () => (
    await startLine(view, run, resumeRequestOf(session.id, view.store.records[session.id])) ? openInPlace(view, run, cx) : LOST), cx);
}
