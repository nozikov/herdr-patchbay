import { hc, notify } from "herdr";
import { t } from "../lib/i18n.js";
import { cutShort, unsettled } from "../lib/arrival.js";
import { newConversationOf } from "../lib/models.js";
import { cleanSlateNote } from "../lib/coordinator-texts.js";
import {
  CLEAN_POLL_MS, CLEAN_ID_MS, CLEAN_READY_MS, CLEAN_HOLD_MS, CLEAN_JUST_WROTE_MS, cleanSlateRefusal, cleanSlateArgs,
  sendOutcome, sendBlock, noteProgress, openQuestion, notebookAnswer, typedSinceNote,
} from "../lib/clean-slate.js";
import { isInterruption, triesLeft } from "../lib/clean-slate-auto.js";
import { handsOff, forgetTry, markLastTry, sessionOf } from "./clean-slate-guard.js";
import { isMoving } from "./update-hold.js";
import { deliverFirstNote } from "./clean-slate-first.js";
import { refreshRole, settleRole } from "./clean-slate-role.js";
import { noteStep, noteEnd } from "./clean-slate-runs.js";
import { beginNewTalk, endSlate, ownerWroteSince, shareSlates } from "./clean-slate-share.js";

const ANSWER_FIRST = "cleanSlate.answerFirst";
const stopped = (kind, params) => ({ kind, params });

function say(view, key, params) {
  return t(view.config?.language, key, params);
}

function refuse(view, key) {
  notify({ title: say(view, key), level: "warning" });
}

const recordOf = (view, id) => view.store?.records?.[id];
const factsOf = (view, id) => view.logs?.get(id)?.facts ?? null;
const finishedAtOf = (view, id) => recordOf(view, id)?.finishedAt ?? 0;

function blocked(view, id) {
  const kind = sendBlock(sessionOf(view, id));
  return kind && stopped(kind);
}

const ownerWrote = (run) => (ownerWroteSince(run.address, run.slate.at) ? stopped("interrupted") : null);

async function send(address, text) {
  let result;
  try { result = await hc(cleanSlateArgs(address, text)); } catch (e) {
    const late = cutShort(e);
    return { ok: false, late, kind: late ? "cut" : "failed", message: String(e?.message ?? e) };
  }
  return { ...sendOutcome(result), late: unsettled(result) };
}

async function sendNote(view, run) {
  const facts = factsOf(view, run.sessionId);
  run.question = openQuestion(facts, recordOf(view, run.sessionId));
  run.inputs = facts?.inputs;
  run.noteAt = Date.now();
  const sent = await send(run.address, cleanSlateNote(run.question));
  if (sent.ok) return null;
  return sent.kind === "blocked" ? stopped("answerFirst") : stopped("send", { error: sent.message, cause: sent.kind });
}

async function waitForTurn(view, run, cx) {
  const sentAt = Date.now();
  let sawWork = false;
  for (;;) {
    await cx.sleep(CLEAN_POLL_MS);
    if (ownerWrote(run)) return ownerWrote(run);
    const session = sessionOf(view, run.sessionId);
    const finishedAt = finishedAtOf(view, run.sessionId);
    sawWork = sawWork || session?.state === "working" || finishedAt > sentAt;
    const step = noteProgress({ session, finishedAt, sentAt, now: Date.now(), sawWork });
    if (step === "next") return null;
    if (step !== "wait") return stopped(step);
  }
}

async function waitForNotebook(view, run, cx) {
  const deadline = Date.now() + CLEAN_READY_MS;
  for (;;) {
    if (ownerWrote(run)) return ownerWrote(run);
    const facts = factsOf(view, run.sessionId);
    if (notebookAnswer(facts, run.noteAt) === "ready") return typedSinceNote(facts, run.inputs) ? stopped("interrupted") : null;
    if (Date.now() >= deadline) return stopped("notReady");
    view.request(run.sessionId);
    await cx.sleep(CLEAN_POLL_MS);
  }
}

async function ownerStillAway(view, run, cx) {
  if (!run.auto) return null;
  const kind = await handsOff(view, run.sessionId, cx);
  return kind && stopped(kind);
}

async function startNew(view, run) {
  if (typedSinceNote(factsOf(view, run.sessionId), run.inputs)) return stopped("interrupted");
  const block = blocked(view, run.sessionId) ?? ownerWrote(run);
  if (block) return block;
  beginNewTalk(view, run);
  const sent = await send(run.address, newConversationOf(run.agent));
  const failed = sent.ok ? null : stopped("send", { error: sent.message, cause: sent.kind });
  if (failed && !sent.late) return failed;
  run.cleared = sent.ok;
  run.clearInDoubt = failed;
  return null;
}

function newSessionOnAddress(view, address, oldId) {
  return view.sessions().find((s) => s.address === address && s.id !== oldId && !s.closed) ?? null;
}

async function waitForNewId(view, run, cx) {
  const deadline = Date.now() + CLEAN_ID_MS;
  for (;;) {
    await cx.sleep(CLEAN_POLL_MS);
    view.needPids = true;
    run.nextId = newSessionOnAddress(view, run.address, run.sessionId)?.id;
    if (run.nextId) { run.cleared = true; return null; }
    if (Date.now() >= deadline) return run.clearInDoubt ?? stopped("newId");
  }
}

async function sendFirst(view, run, cx) {
  const kind = await deliverFirstNote(view, run, send, cx);
  return kind && stopped(kind);
}

const STEPS = [["note", sendNote], ["turn", waitForTurn], ["notebook", waitForNotebook], ["role", refreshRole], ["owner", ownerStillAway], ["clear", startNew],
  ["newId", waitForNewId], ["first", sendFirst]];

async function runSteps(view, run, cx) {
  for (const [name, step] of STEPS) {
    noteStep(view, run, name);
    const stop = await step(view, run, cx);
    if (stop) return stop;
  }
  return null;
}

function tellFailure(view, run, { kind, params }) {
  if (params?.error) console.log(`patchbay: clean slate: ${params.error}`);
  const reason = say(view, `cleanSlate.reason.${params?.cause === "cut" ? "tooBusy" : kind}`);
  const again = triesLeft(recordOf(view, run.sessionId), run.sessionId) > 0;
  const key = again ? "cleanSlate.autoFailedForNow" : "cleanSlate.autoFailed";
  const title = run.auto ? say(view, key, { world: run.world, reason }) : say(view, "cleanSlate.failed", { reason });
  notify({ title, level: "error" });
}

function tellEnd(view, run, stop) {
  if (stop && run.auto && run.cleared) markLastTry(view, run.sessionId);
  if (!stop) notify({ title: say(view, "cleanSlate.done", { world: run.world }), level: "info" });
  else if (run.auto && !run.cleared && isInterruption(stop.kind)) forgetTry(view, run.sessionId);
  else if (stop.kind === "answerFirst") refuse(view, ANSWER_FIRST);
  else tellFailure(view, run, stop);
}

function release(view, run) {
  if (view.cleanSlates.get(run.address) !== run.slate) return false;
  endSlate(view, run);
  view.publish();
  return true;
}

function endRun(view, run, stop) {
  if (!release(view, run)) return;
  noteEnd(view, run, stop);
  settleRole(view, run);
  tellEnd(view, run, stop);
}

export function dropLostSlates(view) {
  const now = Date.now();
  for (const [address, { until, run }] of view.cleanSlates) {
    if (until <= now && run?.cleared) endRun(view, run, stopped("firstUnsure"));
    else if (until <= now) {
      view.cleanSlates.delete(address);
      shareSlates(view);
    }
  }
}

async function runCleanSlate(view, run, cx) {
  let stop;
  try { stop = await runSteps(view, run, cx); } catch (e) { stop = stopped("send", { error: e?.message || String(e), cause: "threw" }); }
  endRun(view, run, stop);
}

const worldNameOf = (view, id) => view.config?.worlds?.find((w) => w.id === id)?.name || id;

export function spawnCleanSlate(view, session, cx, auto = false) {
  const { id, address, agent } = session;
  const worldId = session.coordinates ?? session.worldId ?? null;
  const run = { sessionId: id, address, agent, auto, worldId, world: worldNameOf(view, worldId) };
  run.slate = { id, address, worldId, at: Date.now(), phase: "notebook", until: Date.now() + CLEAN_HOLD_MS, run };
  view.cleanSlates.set(address, run.slate);
  shareSlates(view);
  try {
    cx.spawn((taskCx) => runCleanSlate(view, run, taskCx));
    view.publish();
    if (!auto) notify({ title: say(view, "cleanSlate.started"), level: "info", timeout: 3000 });
  } catch (e) {
    release(view, run);
    tellEnd(view, run, stopped("send", { error: e?.message || String(e) }));
  }
}

export const cleanSlateMethods = {
  cleanSlate(sessionId, cx) {
    this.cleanSlates ??= new Map();
    dropLostSlates(this);
    const session = sessionOf(this, sessionId);
    if (session?.address && this.cleanSlates.has(session.address)) { refuse(this, "cleanSlate.running"); return; }
    const refusal = cleanSlateRefusal(session);
    if (refusal === "answerFirst") { refuse(this, ANSWER_FIRST); return; }
    if (refusal === "working" || (refusal === null && isMoving(session.id)) || (refusal === null && ownerWroteSince(session.address, Date.now() - CLEAN_JUST_WROTE_MS))) { refuse(this, "cleanSlate.working"); return; }
    if (refusal !== null) return;
    spawnCleanSlate(this, session, cx);
  },
};
