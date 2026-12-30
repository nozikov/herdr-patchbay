import { machines } from "./now.js";
import { splitLead, leadRow, missingLead, LEAD_SETTLE_MS } from "../lib/lead.js";
import { blockedCoordinator } from "../lib/parked.js";
import { startingLead } from "./coordinator.js";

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
  const { starting, hasTab } = startingLead(view, worldId);
  const { kind, waitMs } = missingLead({ now, boot: view.boot ?? 0, slowAt: view.coreSlowAt, seenAt: view.leadSeen.get(worldId), starting });
  redrawIn(view, waitMs === null ? null : Math.min(waitMs, LEAD_SETTLE_MS));
  return { kind, worldId, ...(hasTab ? { hasTab } : {}) };
}

function leadShown(view, { worldId, session, sessions, options }, now) {
  const row = (found) => ({ kind: "row", worldId, ...leadRow(found, view.config, options) });
  if (session) return row(session);
  const lead = missing(view, worldId, now);
  const blocked = lead.kind === "none" ? blockedCoordinator(view.store, sessions.map((s) => s.id), view.config, worldId) : null;
  return blocked ? row(blocked) : lead;
}

export const leadMethods = {
  leadOf({ sessions, chosen, picked, options }) {
    const now = Date.now(), { worldId, session, rest } = splitLead(chosen, picked);
    noteSeen(this, sessions, now);
    if (worldId === null) return { lead: null, rest };
    return { lead: leadShown(this, { worldId, session, sessions, options }, now), rest };
  },
};
