const newest = (a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0);

function leaders(sessions, asks) {
  const out = new Map();
  for (const worldId of Object.keys(asks)) {
    const own = sessions.filter((s) => s.coordinates === worldId && !s.archived);
    const live = own.filter((s) => s.tab);
    const lead = (live.length ? live : own).sort(newest)[0];
    if (lead && asks[worldId].length) out.set(lead.id, asks[worldId]);
  }
  return out;
}

export function withAsks(sessions, asks) {
  const led = leaders(sessions, asks ?? {});
  if (!led.size) return sessions;
  return sessions.map((s) => (led.has(s.id) ? { ...s, asks: { n: led.get(s.id).length, text: led.get(s.id)[0].text, at: led.get(s.id)[0].at } } : s));
}

export const asksRest = (s) => Boolean(s.asks) && s.state !== "working";
export const countedByAsks = (s) => Boolean(s.asks) && s.state === "waiting" && s.blocking !== true;
