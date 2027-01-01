import { notify } from "herdr";
import { t } from "../lib/i18n.js";
import { newConversationOf } from "../lib/models.js";
import {
  CLEAN_POLL_MS, CLEAN_ID_MS, CLEAN_HOLD_MS, CLEAN_JUST_WROTE_MS, CLEAN_TURN_MS, cleanSlateRefusal, typedSinceNote,
} from "../lib/clean-slate.js";
import { UPDATE_PHASE } from "../lib/update-rules.js";
import { bigNumber } from "../lib/big-number.js";
import { NOTES_INDEX, WORLD_NOTES } from "../lib/notebook.js";
import { isInterruption, triesLeft } from "../lib/clean-slate-auto.js";
import { forgetTry, markLastTry, sessionOf } from "./clean-slate-guard.js";
import { blocked, factsOf, lostHold, ownerCameBack, ownerTypes, ownerWrote, recordOf, send, stopped } from "./clean-slate-kit.js";
import { keepCopies, putInOrder, settleMove } from "./clean-slate-notebook.js";
import { isMoving } from "./update-hold.js";
import { deliverFirstNote } from "./clean-slate-first.js";
import { refreshRole, settleRole } from "./clean-slate-role.js";
import { noteStep, noteEnd } from "./clean-slate-runs.js";
import { beginNewTalk, endSlate, ownerWroteSince, shareSlates } from "./clean-slate-share.js";

const ANSWER_FIRST = "cleanSlate.answerFirst";
const NOTEBOOK_WORDS = new Map([[NOTES_INDEX, "cleanSlate.notebook.index"], [WORLD_NOTES, "cleanSlate.notebook.world"]]);

function say(view, key, params) {
  return t(view.config?.language, key, params);
}

function refuse(view, key) {
  notify({ title: say(view, key), level: "warning" });
}

async function ownerStillAway(view, run, cx) {
  return run.auto ? ownerCameBack(view, run, cx) : ownerTypes(view, run, cx);
}

async function startNew(view, run) {
  if (typedSinceNote(factsOf(view, run.sessionId), run.inputs)) return stopped("interrupted");
  const block = lostHold(view, run) ?? blocked(view, run.sessionId) ?? ownerWrote(run);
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
  await settleMove(run, cx);
  return kind && stopped(kind);
}

async function beginOverEmptyBox(view, run, cx) {
  if (run.auto) return null;
  const stop = await ownerTypes(view, run, cx);
  if (!stop) notify({ title: say(view, "cleanSlate.started"), level: "info", timeout: 3000 });
  return stop;
}

const STEPS = [["box", beginOverEmptyBox], ["copy", keepCopies], ["role", refreshRole], ["note", putInOrder], ["owner", ownerStillAway], ["clear", startNew],
  ["newId", waitForNewId], ["first", sendFirst]];

async function runSteps(view, run, cx) {
  for (const [name, step] of STEPS) {
    noteStep(view, run, name);
    const stop = await step(view, run, cx);
    if (stop) return stop;
  }
  return null;
}

function tellNotebook(view, run, [{ file, chars, max }]) {
  const words = chars ? NOTEBOOK_WORDS.get(file) : "cleanSlate.notebook.empty", lang = view.config?.language;
  notify({ title: say(view, "cleanSlate.notStarted", { world: run.world }), body: say(view, words, { chars: bigNumber(lang, chars), max: bigNumber(lang, max) }), level: "error" });
}

function tellFailure(view, run, { kind, params }) {
  if (params?.error) console.log(`patchbay: clean slate: ${params.error}`);
  if (params?.faults) { tellNotebook(view, run, params.faults); return; }
  const reason = say(view, `cleanSlate.reason.${params?.cause === "cut" ? "tooBusy" : kind}`, params);
  const again = triesLeft(recordOf(view, run.sessionId), run.sessionId) > 0;
  const key = again ? "cleanSlate.autoFailedForNow" : "cleanSlate.autoFailed";
  const title = run.auto ? say(view, key, { world: run.world, reason }) : say(view, "cleanSlate.failed", { reason });
  notify({ title, level: "error" });
}

function tellDone(view, { world, tooBig }) {
  if (tooBig) notify({ title: say(view, "cleanSlate.begun", { world }), body: say(view, "cleanSlate.begun.tooBig"), level: "warning" });
  else notify({ title: say(view, "cleanSlate.done", { world }), level: "info" });
}

function tellEnd(view, run, stop) {
  if (stop && run.auto && (run.cleared || run.isSpent)) markLastTry(view, run.sessionId);
  if (!stop) tellDone(view, run);
  else if (run.auto && !run.cleared && isInterruption(stop.kind, run.isAsked)) forgetTry(view, run.sessionId);
  else if (stop.kind === "answerFirst" && !run.auto) refuse(view, ANSWER_FIRST);
  else if (stop.kind === "draft") notify({ title: say(view, "cleanSlate.notStarted", { world: run.world }), body: say(view, "cleanSlate.draft"), level: "warning" });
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
  for (const [address, { until, run, phase }] of view.cleanSlates) {
    if (until <= now && run?.cleared) endRun(view, run, stopped("firstUnsure"));
    else if (until <= now && run && phase !== UPDATE_PHASE) endRun(view, run, stopped("lost"));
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
  const run = { sessionId: id, address, agent, auto, worldId, world: worldNameOf(view, worldId), leads: session.coordinates != null, turnMs: CLEAN_TURN_MS };
  run.slate = { id, address, worldId, at: Date.now(), phase: "notebook", until: Date.now() + CLEAN_HOLD_MS, run };
  view.cleanSlates.set(address, run.slate);
  shareSlates(view);
  try {
    cx.spawn((taskCx) => runCleanSlate(view, run, taskCx));
    view.publish();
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
