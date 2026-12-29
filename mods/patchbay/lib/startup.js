import { logAgentOf } from "./live.js";
import { waitingRows } from "./tree.js";
import { tabOfTerm } from "./term-place.js";

export const LAUNCH = Object.freeze({ appAge: 20, wait: 10000 });

export function startupTarget(startup, sessions, status, focusedTab, terms) {
  if (agentOnFocusedTab(focusedTab, sessions, terms)) return null;
  if (startup === "waiting") {
    const c = waitingRows(status).find((x) => x.tab);
    return c ? { id: c.sessionId, tab: c.tab, state: c.state } : null;
  }
  if (startup === "last") {
    const best = shownLast(sessions);
    return best ? { id: best.id, tab: best.tab, state: best.state } : null;
  }
  return null;
}

function agentOnFocusedTab(tab, sessions, terms) {
  if (!tab) return false;
  return sessions.some((s) => s.tab === tab) || (terms ?? []).some((t) => tabOfTerm(t) === tab && logAgentOf(t));
}

function shownLast(sessions) {
  let best = null;
  for (const s of sessions) if (s.tab && s.shownAt > 0 && (!best || s.shownAt > best.shownAt)) best = s;
  return best;
}

export function parseEtime(s) {
  const m = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s*$/.exec(typeof s === "string" ? s : "");
  if (!m) return null;
  const [, d = 0, h = 0, mi, se] = m;
  return Number(d) * 86400 + Number(h) * 3600 + Number(mi) * 60 + Number(se);
}

const HERDR = /(^|\/)(Herdr|herdr-app)$/;
const herdrProcesses = (text) => text.split("\n").map((l) => /^\s*(\S+)\s+(.+?)\s*$/.exec(l)).filter(Boolean)
  .map(([, etime, comm]) => ({ age: parseEtime(etime), comm })).filter((x) => x.age !== null && HERDR.test(x.comm));

export function herdrAge(text) {
  if (typeof text !== "string") return null;
  const [parent = "", all = ""] = text.split("\n---\n");
  const own = herdrProcesses(parent);
  if (own.length === 1) return own[0].age;
  const apps = herdrProcesses(all);
  return apps.length === 1 ? apps[0].age : null;
}

export function launchDue({ now, boot, appAgeAtBoot, pidsOk, live, read }) {
  if (appAgeAtBoot === null || appAgeAtBoot > LAUNCH.appAge) return "skip";
  if (now - boot > LAUNCH.wait) return "skip";
  if (appAgeAtBoot === undefined) return "wait";
  return pidsOk && live.every((id) => read.has(id)) ? "go" : "wait";
}

export function shownNow(live, prev) {
  const id = live.find((a) => a.shown)?.id ?? null;
  return id && id !== prev ? id : null;
}
