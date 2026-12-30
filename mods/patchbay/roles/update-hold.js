import { setShared, shared } from "herdr";
import { UNOPENED } from "../lib/update-left.js";
import { HeldSet, prolong } from "../lib/hold.js";
import { UPDATE_HOLD_MS, UPDATE_PHASE, isUpdating } from "../lib/update-rules.js";
import { CHAT_RESTARTS, REPORTS_SENDING, SEND_LOST_MS, SESSIONS_BOARD, SLATES } from "./shared.js";
import { RUN, takeLead } from "./update-lead.js";
import { endSlate, shareSlates } from "./clean-slate-share.js";

const showsAgain = ({ address, tab }, until) => setShared(CHAT_RESTARTS, { addr: address, tab, until });

export const isMoving = (id) => isUpdating(shared(SLATES), id, Date.now());

export const isUnopened = (id) => Boolean(id) && (shared(SESSIONS_BOARD)?.slates ?? []).some((slate) => slate.phase === UNOPENED && slate.id === id);

export const isSentTo = (address) => Date.now() - (shared(REPORTS_SENDING)?.[address] ?? 0) < SEND_LOST_MS;

export function isRestarting(address) {
  const restart = shared(CHAT_RESTARTS);
  return restart?.addr === address && Date.now() < restart.until;
}

export function holdSession(view, run) {
  const now = Date.now(), until = now + UPDATE_HOLD_MS;
  run.beganAt ??= now;
  run.slate = { id: run.sessionId, address: run.address, worldId: run.worldId, at: run.beganAt, phase: UPDATE_PHASE, to: run.to, until, run };
  view.cleanSlates.set(run.address, run.slate);
  (view.closing ??= new HeldSet(UPDATE_HOLD_MS)).add(run.sessionId);
  shareSlates(view);
  showsAgain(run, until);
  view.publish();
}

export function stillOurs(view, run) {
  if (view.cleanSlates.get(run.address) !== run.slate || !takeLead(view, RUN)) return false;
  prolong(view, RUN, UPDATE_HOLD_MS);
  if (run.slate.until - Date.now() < UPDATE_HOLD_MS / 2) holdSession(view, run);
  return true;
}

export function letGo(view, run) {
  view.closing?.delete(run.sessionId);
  if (view.cleanSlates.get(run.address) === run.slate) endSlate(view, run);
  if (shared(CHAT_RESTARTS)?.addr === run.address) showsAgain(run, 0);
}
