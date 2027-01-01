import { hc } from "herdr";
import { cutShort, unsettled } from "../lib/arrival.js";
import { cleanSlateArgs, sendBlock, sendOutcome } from "../lib/clean-slate.js";
import { boxWithoutSuggestion } from "./box-probe.js";
import { handsOff, sessionOf } from "./clean-slate-guard.js";
import { ownerWroteSince } from "./clean-slate-share.js";

export const stopped = (kind, params) => ({ kind, params });
export const recordOf = (view, id) => view.store?.records?.[id];
export const factsOf = (view, id) => view.logs?.get(id)?.facts ?? null;

export function blocked(view, id) {
  const kind = sendBlock(sessionOf(view, id));
  return kind && stopped(kind);
}

export const ownerWrote = (run) => (ownerWroteSince(run.address, run.slate.at) ? stopped("interrupted") : null);

export const lostHold = (view, run) => (view.cleanSlates.get(run.address) === run.slate && Date.now() < run.slate.until ? null : stopped("lost"));

export async function ownerTypes(view, { sessionId, address, agent }, cx) {
  return await boxWithoutSuggestion(view, { id: sessionId, address, agent, onScreen: true, asksAgain: true }, cx) === "typed" ? stopped("draft") : null;
}

export async function ownerCameBack(view, run, cx) {
  const kind = await handsOff(view, run.sessionId, cx, true);
  return kind && stopped(kind);
}

export async function send(address, text) {
  let result;
  try { result = await hc(cleanSlateArgs(address, text)); } catch (e) {
    const late = cutShort(e);
    return { ok: false, late, kind: late ? "cut" : "failed", message: String(e?.message ?? e) };
  }
  return { ...sendOutcome(result), late: unsettled(result) };
}
