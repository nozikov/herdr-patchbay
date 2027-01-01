import { home } from "herdr";
import {
  CLEAN_HOLD_MS, CLEAN_MOVE_TURN_MS, CLEAN_POLL_MS, CLEAN_READY_MS, CLEAN_REPEATS, CLEAN_TURN_MS,
  notebookAnswer, noteProgress, openQuestion, typedSinceNote,
} from "../lib/clean-slate.js";
import { cleanSlateAgain, cleanSlateNote } from "../lib/clean-slate-texts.js";
import { coordinatorFolder } from "../lib/coordinator.js";
import { copyStamp, isTooBig, notebookFaults, unnamedStarts } from "../lib/notebook.js";
import { isMoved } from "../lib/notebooks-moved.js";
import { copyNotebook, noteMoved, readMoved, readNotebook } from "../io.js";
import { sessionOf } from "./clean-slate-guard.js";
import { blocked, factsOf, ownerCameBack, ownerTypes, ownerWrote, recordOf, send, stopped } from "./clean-slate-kit.js";
import { noteStep } from "./clean-slate-runs.js";
import { shareSlates } from "./clean-slate-share.js";

const finishedAtOf = (view, id) => recordOf(view, id)?.finishedAt ?? 0;

export async function keepCopies(view, run) {
  if (!run.leads) return null;
  const now = Date.now();
  run.folder = coordinatorFolder(home(), run.worldId);
  run.isMove = !isMoved(await readMoved(), run.worldId);
  run.turnMs = run.isMove ? CLEAN_MOVE_TURN_MS : CLEAN_TURN_MS;
  const error = await copyNotebook(run.folder, copyStamp(now));
  return error === null ? null : stopped("copy", { error });
}

function holdForTurn(view, run) {
  run.slate.until = Date.now() + CLEAN_HOLD_MS + run.turnMs - CLEAN_TURN_MS;
  shareSlates(view);
  view.publish();
}

async function boxIsTaken(view, run, cx) {
  if (!run.auto) return ownerTypes(view, run, cx);
  return run.noteAt ? ownerCameBack(view, run, cx) : null;
}

async function ask(view, run, text, cx) {
  const stop = await boxIsTaken(view, run, cx) ?? blocked(view, run.sessionId) ?? ownerWrote(run);
  if (stop) return stop;
  holdForTurn(view, run);
  run.inputs = factsOf(view, run.sessionId)?.inputs;
  run.noteAt = Date.now();
  const sent = await send(run.address, text);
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
    const step = noteProgress({ session, finishedAt, sentAt, now: Date.now(), sawWork, turnMs: run.turnMs });
    if (step === "next") return null;
    if (step !== "wait") return stopped(step, { minutes: run.turnMs / 60000 });
  }
}

async function readAnswer(view, run, cx) {
  const deadline = Date.now() + CLEAN_READY_MS;
  for (;;) {
    if (ownerWrote(run)) return { stop: ownerWrote(run) };
    const facts = factsOf(view, run.sessionId), answer = notebookAnswer(facts, run.noteAt), isLate = Date.now() >= deadline;
    if (answer === "wait" && isLate) return { stop: stopped("notReady") };
    if (answer === "ready" || isLate) return typedSinceNote(facts, run.inputs) ? { stop: stopped("interrupted") } : { isReadySaid: answer === "ready" };
    view.request(run.sessionId);
    await cx.sleep(CLEAN_POLL_MS);
  }
}

async function askedAndAnswered(view, run, text, cx) {
  noteStep(view, run, "note");
  const unsent = await ask(view, run, text, cx);
  if (unsent) return { stop: unsent };
  noteStep(view, run, "turn");
  const unfinished = await waitForTurn(view, run, cx);
  if (unfinished) return { stop: unfinished };
  noteStep(view, run, "notebook");
  return readAnswer(view, run, cx);
}

function afterLastRepeat(run, faults, isReadySaid) {
  run.isSpent = true;
  if (!isReadySaid) return stopped("notReady");
  if (run.auto || !isTooBig(faults)) return stopped("notebook", { faults });
  run.tooBig = true;
  return null;
}

async function checked(view, run) {
  if (!run.leads) return [];
  const notes = await readNotebook(run.folder);
  run.unnamed = unnamedStarts(view.sessions(), run.worldId, notes);
  return notebookFaults(notes);
}

export async function putInOrder(view, run, cx) {
  run.question = openQuestion(factsOf(view, run.sessionId), recordOf(view, run.sessionId));
  let text = cleanSlateNote(run.question, run.isMove);
  for (let repeatsLeft = CLEAN_REPEATS; ; repeatsLeft--) {
    const { stop, isReadySaid } = await askedAndAnswered(view, run, text, cx);
    if (stop) return stop;
    const faults = await checked(view, run);
    if (isReadySaid && !faults.length) return null;
    if (repeatsLeft === 0) return afterLastRepeat(run, faults, isReadySaid);
    text = cleanSlateAgain(faults, isReadySaid);
  }
}

export async function settleMove(run) {
  if (run.isMove && !run.tooBig) await noteMoved(run.worldId, Date.now());
}
