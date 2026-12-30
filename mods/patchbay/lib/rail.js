import { markOf } from "./world-mark.js";

const LIVE_GROUPS = ["waiting", "done", "working"];
const REST_GROUP = "free";

const rowsOf = (status, id) => status?.groups?.find((g) => g.id === id)?.rows ?? [];

export const railSession = (r) => ({ id: r.sessionId, tab: r.tab ?? null, state: r.state, name: r.name, project: r.project ?? null,
  ...markOf(r), ...(r.program ? { program: r.program } : {}), ...(r.asks ? { asks: r.asks, coordinates: r.coordinates } : {}), shown: r.shown === true, canOpen: Boolean(r.tab || r.asleep), row: r });

export function railModel(status) {
  const groups = LIVE_GROUPS.map((id) => ({ id, sessions: rowsOf(status, id).map(railSession) }));
  const free = rowsOf(status, REST_GROUP).map(railSession);
  return { groups: groups.filter((g) => g.sessions.length), rest: free.length, free };
}
