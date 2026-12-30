import { FOLDED } from "./folded.js";
import { goesToSession } from "./owner-asks.js";

const newest = (a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0);

export function leadOf(sessions, worldId) {
  const own = sessions.filter((s) => s.coordinates === worldId && !s.archived);
  const live = own.filter((s) => s.tab);
  return (live.length ? live : own).sort(newest)[0] ?? null;
}

const canWait = (s) => Boolean(s && !s.archived && !s.parked && !FOLDED.has(s.state));
const isUnanswered = (ask) => !ask.answer || Boolean(ask.answer.failed);

function shared(sessions, asks) {
  const byId = new Map(sessions.map((s) => [s.id, s])), led = new Map(), asked = new Map();
  for (const [worldId, open] of Object.entries(asks)) {
    const isItsOwn = (ask) => goesToSession(ask) && canWait(byId.get(ask.session.id));
    for (const ask of open) if (isItsOwn(ask) && isUnanswered(ask) && !asked.has(ask.session.id)) asked.set(ask.session.id, { key: `${worldId}/${ask.id}/${ask.at}`, text: ask.text });
    const rest = open.filter((ask) => !isItsOwn(ask)), lead = rest.length ? leadOf(sessions, worldId) : null;
    if (lead) led.set(lead.id, rest);
  }
  return { led, asked };
}

const leading = (s, own) => ({ ...s, asks: { n: own.length, text: own[0].text, at: own[0].at } });
const RESTS = new Set(["idle", "seen", "done"]);
const waiting = (s, asked) => ({ ...s, asked, ...(RESTS.has(s.state) ? { state: "waiting", blocking: false, waitingFor: null, question: asked.text } : {}) });

export function withAsks(sessions, asks) {
  const { led, asked } = shared(sessions, asks ?? {});
  if (!led.size && !asked.size) return sessions;
  return sessions.map((s) => {
    const own = asked.has(s.id) ? waiting(s, asked.get(s.id)) : s;
    return led.has(s.id) ? leading(own, led.get(s.id)) : own;
  });
}

export const asksRest = (s) => Boolean(s.asks) && s.state !== "working";
export const countedByAsks = (s) => Boolean(s.asks) && s.state === "waiting" && s.blocking !== true;
