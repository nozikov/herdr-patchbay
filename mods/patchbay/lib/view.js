import { VIEWS } from "./store.js";
import { isAfter } from "./compare.js";

export const STACK = "work-view";
export const START = "start";
export const TABS = "patchbay.tabs";
export const OPENING = "patchbay.view.opening";
const CHILD = { terminal: "main", chat: "chat" };

export const childFor = (view) => (view === "chat" ? CHILD.chat : CHILD.terminal);
export const flip = (view) => (view === "chat" ? "terminal" : "chat");

export function takeAct(act, seenAt, { now, ready, late }) {
  if (!act || typeof act !== "object" || typeof act.at !== "number" || !isAfter(act.at, seenAt)) return { take: null, at: seenAt };
  if (!VIEWS.includes(act.view)) return { take: null, at: act.at };
  if (!ready) return { take: null, at: now - act.at > late ? act.at : seenAt };
  return { take: act, at: act.at };
}

export function stackActive(tree, id) {
  const stack = [tree];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    if (n.id === id && Array.isArray(n.children)) return typeof n.active === "string" ? n.active : n.children[0]?.id ?? null;
    if (Array.isArray(n.children)) stack.push(...n.children);
  }
  return null;
}

export function hasStartScreen(tree) {
  const stack = [tree];
  while (stack.length) {
    const n = stack.pop();
    if (n?.id === STACK) return Boolean(n.children?.some((child) => child.id === START));
    stack.push(...(n?.children ?? []));
  }
  return false;
}

export function openRuns(tree, view, opens) {
  const active = stackActive(tree, STACK), child = childFor(view);
  const shows = active === null || view === null || active === child;
  return shows ? opens : [["layout.select", { stack: STACK, child }], ...opens];
}

export function viewOfTab(tabs, tab) {
  if (!tabs || !tab) return null;
  return tabs[tab]?.view === "chat" ? "chat" : "terminal";
}

export function behind(tree, view, spaceList, { space = null, tabName = null }, at) {
  const active = stackActive(tree, STACK);
  if (active === null || view === null || (view !== "chat" && active === childFor(view))) return null;
  return { at, view, space, tabName, known: (spaceList ?? []).flatMap((s) => (s.tabs ?? []).map((x) => x.id)) };
}

export function wantedView(row, local, dflt = "terminal") {
  if (!row?.id || chatless(row)) return "terminal";
  const mine = local?.get(row.id);
  if (VIEWS.includes(mine)) return mine;
  if (VIEWS.includes(row.view)) return row.view;
  return dflt === "chat" && CHAT_AGENTS.includes(row.agent) ? "chat" : "terminal";
}
export const viewOfNew = (agent, view, dflt) => wantedView({ id: "new", agent, view }, null, dflt);
export const CHAT_AGENTS = ["claude", "codex", "opencode", "pi", "antigravity"];
export const chatless = (row) => row?.bare === true && !CHAT_AGENTS.includes(row.agent);

export function actForTab(act, tab, agents, current) {
  if (act?.addr && act.addr === current?.address) return true;
  if (act?.addr) {
    const t = (agents ?? []).find((x) => x.address === act.addr);
    if (t) return Boolean(tab) && t.tab === tab;
  }
  return Boolean(act?.id) && act.id === current?.id;
}

export function actSession(act, live) {
  const list = live ?? [];
  const at = act?.addr ? list.find((x) => x.address === act.addr) : null;
  if (at) return at.id;
  return act?.id && list.some((x) => x.id === act.id) ? act.id : null;
}

const TRIES = 3;
const FORGET_MISSING_AFTER = 60000;

export function resendView(unsaved, { fresh, rows }, now, gap) {
  if (!fresh) return { act: null };
  for (const [id, u] of [...unsaved]) {
    const row = (rows ?? []).find((r) => r.id === id);
    if (!row) { if (now - u.at > FORGET_MISSING_AFTER) unsaved.delete(id); continue; }
    if (row.view === u.view || u.tries >= TRIES) { unsaved.delete(id); continue; }
    if (now - u.at < gap) continue;
    u.at = now; u.tries++;
    return { act: { id, addr: u.addr ?? null, view: u.view, at: now } };
  }
  return { act: null };
}

export function restartHold(hold, tab, now) {
  return Boolean(hold && tab && hold.tab === tab && typeof hold.until === "number" && now < hold.until);
}

export function hasChatAgent(tab, agents) {
  return Boolean(tab) && (agents ?? []).some((a) => a.tab === tab && ["codex", "claude", "claude-code", "opencode", "pi", "antigravity"].includes(a.app));
}
