import { ALL_WORLDS, NO_WORLD } from "./world-filter.js";
import { coordinatorsOf } from "./coordinator.js";
import { FOLDED, buildStatus, groupOf } from "./status-tree.js";

export const LEAD_SETTLE_MS = 15000;

const newestFirst = (a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0);

function leadSession(sessions, worldId) {
  const own = sessions.filter((s) => s.coordinates === worldId && !s.archived);
  return coordinatorsOf(own, worldId)[0] ?? own.sort(newestFirst)[0] ?? null;
}

export function splitLead(sessions, picked) {
  if (picked === ALL_WORLDS || picked === NO_WORLD) return { worldId: null, session: null, rest: sessions };
  const session = leadSession(sessions, picked);
  return { worldId: picked, session, rest: session ? sessions.filter((s) => s !== session) : sessions };
}

const quietly = (s) => (FOLDED.has(s.state) || groupOf(s) === null ? { ...s, state: "idle" } : s);

export function leadRow(session, config, options) {
  const [group] = buildStatus([quietly(session)], config, { ...options, by: "state" }).groups;
  const [row] = group.rows;
  return { group: group.id, row: row.live ? { ...row, line: row.live, lineKind: "activity", live: null } : row };
}

export function missingLead({ now, boot, slowAt, seenAt, starting }) {
  if (starting) return { kind: "starting", waitMs: LEAD_SETTLE_MS };
  const waitMs = Math.max(boot, slowAt ?? 0, seenAt ?? 0) + LEAD_SETTLE_MS - now;
  return waitMs > 0 ? { kind: "looking", waitMs } : { kind: "none", waitMs: null };
}
