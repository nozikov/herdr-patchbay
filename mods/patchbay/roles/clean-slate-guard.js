import { markOfTry, NO_TRY, LAST_TRY } from "../lib/clean-slate-auto.js";
import { withRecord } from "../lib/record-base.js";
import { commandRuns } from "../lib/sleep-rules.js";
import { hasChatDraft, processList } from "../io.js";
import { CLEAN_JUST_WROTE_MS } from "../lib/clean-slate.js";
import { ownerWroteSince } from "./clean-slate-share.js";
import { boxWithoutSuggestion } from "./box-probe.js";

export const sessionOf = (view, id) => view.sessions().find((s) => s.id === id);

const STATE_REFUSALS = { working: "busy", waiting: "answerFirst" };

function sessionRefusal(session) {
  if (!session) return "gone";
  return session.shown ? "shown" : STATE_REFUSALS[session.state] ?? null;
}

export async function handsOff(view, id, cx, asksAgain = false) {
  const live = view.live.find((a) => a.id === id);
  if (!live) return "gone";
  const [draft, processes] = await Promise.all([hasChatDraft(id), processList()]);
  if (draft) return "typed";
  if (commandRuns(processes, live.pid, live.agent) !== false) return "commands";
  const refusal = sessionRefusal(sessionOf(view, id));
  if (refusal) return refusal;
  const box = await boxWithoutSuggestion(view, { ...live, asksAgain }, cx);
  if (ownerWroteSince(live.address, Date.now() - CLEAN_JUST_WROTE_MS)) return "typed";
  return sessionRefusal(sessionOf(view, id)) ?? (box === "empty" ? null : box);
}

function mark(view, id, change) {
  view.store = withRecord(view.store, id, change);
  view.dirty = true;
}

export const markTry = (view, id) => mark(view, id, markOfTry(view.store?.records?.[id], id, Date.now()));
export const forgetTry = (view, id) => mark(view, id, NO_TRY);
export function markLastTry(view, id) {
  if (view.store?.records?.[id]) mark(view, id, LAST_TRY);
}
