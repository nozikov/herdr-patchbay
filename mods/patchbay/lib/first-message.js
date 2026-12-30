import { placeOfTerm } from "./live.js";
import { namedAs } from "./new-session.js";

export const FIRST = "patchbay.first";
export const FIRST_MAX = 60000;
export const FIRST_RETRY = 2000;
export const FIRST_LOOKS_MAX = 3;
export const FIRST_KEEP = 8;
export const FIRST_BARE = 5000;

const base = (x) => String(x ?? "").split("/").pop().replace(/^-/, "");
const SHELL = /^(zsh|bash|fish|sh|dash|ksh|nu|pwsh|xonsh)$/;

const isUntakenTopLevelLive = (t, taken) => !t.parent && (!t.state || t.state === "live") && !taken.has(t.address);
const cwdOf = (t) => t.labels?.["revive.cwd"] ?? t.foreground?.cwd ?? t.cwd;

function inNewTab(entry, t, { tabId, spaceId, tab }) {
  if (!tabId || (entry.space != null && spaceId !== entry.space) || !namedAs(entry, tab)) return false;
  return !(entry.before ?? []).includes(tabId) && cwdOf(t) === entry.cwd;
}

const fitsEntry = (entry, t, place) => (entry.tab ? place.tabId === entry.tab : inNewTab(entry, t, place));

const silentProgramInFront = (status, front) => status == null && Boolean(front) && !SHELL.test(base(front));

function targetOf(t) {
  const status = typeof t.status === "string" ? t.status : null;
  const front = t.foreground?.argv?.[0] ?? t.foreground?.name;
  return { address: t.address, status, bare: silentProgramInFront(status, front) };
}

export function firstTarget(entry, terms, spaceList, taken) {
  const byId = new Map(spaceList.map((s) => [s.id, s]));
  const t = terms.find((x) => isUntakenTopLevelLive(x, taken) && fitsEntry(entry, x, placeOfTerm(x, byId)));
  return t ? targetOf(t) : null;
}

const ranOutOfTries = (entry, now) => (entry.heldAt ? (entry.looks ?? 0) > FIRST_LOOKS_MAX : now - (entry.absentAt ?? entry.at) >= FIRST_MAX);
const silentIsReady = (entry, target, { bareAt }, now) => Boolean(!entry.heldAt && target.bare && bareAt != null && now - bareAt >= FIRST_BARE);

export function firstStep(entry, target, tabs, state, now) {
  if (entry.lost) return "keep";
  if (entry.tab && !tabs.has(entry.tab)) return "drop";
  if (state.sending) return "wait";
  if (entry.out && target) return "look";
  if (ranOutOfTries(entry, now)) return "fail";
  if (!target || now - state.triedAt < FIRST_RETRY) return "wait";
  if (target.status === "idle") return "send";
  return silentIsReady(entry, target, state, now) ? "send" : "wait";
}

export function foundAbsent({ out: _out, ...entry }, now) {
  const looks = (entry.looks ?? 0) + 1;
  return looks > FIRST_LOOKS_MAX && !entry.heldAt ? entry : { ...entry, looks, absentAt: now };
}

export const firstArgs = (address, text) => ["send", address, "--json", "--", text];
export function firstSent(r) {
  try { return r?.code === 0 && JSON.parse(r.stdout).started !== false; } catch { return false; }
}
