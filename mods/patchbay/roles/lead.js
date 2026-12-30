import { machines } from "./now.js";
import { splitLead, leadRow, missingLead, LEAD_SETTLE_MS } from "../lib/lead.js";
import { isCoordinatorStarting } from "./coordinator.js";

const REDRAW_SLACK_MS = 50;

const coreIsSlow = () => {
  const here = machines().find((m) => m.name === null);
  return Boolean(here) && here.layout !== "ready";
};

function noteSeen(view, sessions, now) {
  view.leadSeen ??= new Map();
  for (const s of sessions) if (s.coordinates != null && !s.archived) view.leadSeen.set(s.coordinates, now);
}

function redrawIn(view, ms) {
  if (ms === null || view.leadTimer || !view.readCx?.timer) return;
  view.leadTimer = true;
  view.readCx.timer.after(ms + REDRAW_SLACK_MS, (cx) => { view.leadTimer = false; cx.notify(); });
}

function missing(view, worldId, now) {
  if (view.agentsUnnamed || coreIsSlow()) view.coreSlowAt = now;
  const { kind, waitMs } = missingLead({ now, boot: view.boot ?? 0, slowAt: view.coreSlowAt, seenAt: view.leadSeen.get(worldId), starting: isCoordinatorStarting(view, worldId) });
  redrawIn(view, waitMs === null ? null : Math.min(waitMs, LEAD_SETTLE_MS));
  return { kind, worldId };
}

export const leadMethods = {
  leadOf({ sessions, chosen, picked, options }) {
    const now = Date.now(), { worldId, session, rest } = splitLead(chosen, picked);
    noteSeen(this, sessions, now);
    if (worldId === null) return { lead: null, rest };
    return { lead: session ? { kind: "row", worldId, ...leadRow(session, this.config, options) } : missing(this, worldId, now), rest };
  },
};
