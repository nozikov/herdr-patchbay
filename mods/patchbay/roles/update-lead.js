import { setShared, shared } from "herdr";
import { UPDATE_HOLD_MS } from "../lib/update-rules.js";
import { UPDATE_LEAD } from "./shared.js";

export const RUN = "run";
const tokenOf = (view) => (view.updateToken ??= `${Date.now()}-${Math.random()}`);
const WATCH_LEAD_MS = 30000;
const keptFor = (what) => (what === RUN ? UPDATE_HOLD_MS : WATCH_LEAD_MS);
const isFresh = (what, lead) => Math.abs(Date.now() - lead.at) < keptFor(what);

const others = (what) => Object.fromEntries(Object.entries(shared(UPDATE_LEAD) ?? {}).filter(([name, lead]) => name !== what && isFresh(name, lead)));

export function takeLead(view, what) {
  const lead = shared(UPDATE_LEAD)?.[what];
  if (lead && lead.token !== tokenOf(view) && isFresh(what, lead)) return false;
  setShared(UPDATE_LEAD, { ...others(what), [what]: { token: tokenOf(view), at: Date.now() } });
  return true;
}

export function leaveLead(view, what) {
  if (shared(UPDATE_LEAD)?.[what]?.token === tokenOf(view)) setShared(UPDATE_LEAD, others(what));
}
