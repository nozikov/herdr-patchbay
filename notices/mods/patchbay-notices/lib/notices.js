export const MOST = 3;
export const STACK = Object.freeze({ width: 380, right: 56, top: 88 });
export const KEEP_CHOICES = Object.freeze([5, 10, 30, 0]);
export const DEFAULT_KEEP = 10;
const SECOND = 1000;
const WAITING = "waiting";
const STAYS = new Set([WAITING, "error"]);
export const ANSWER_GRACE = 2000;
const AGENT_FOCUS = "agent.focus";
const KIND_OF_STATUS = { blocked: "waiting", done: "done" };
const KIND_OF_LEVEL = { error: "error", warning: "warning", success: "success" };
const LOGIN = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/;

const terminalOf = (p) => (p?.action?.name === AGENT_FOCUS ? p.action.args?.terminal ?? null : null);

const HERDR_SAYS = [[/\bneeds you$/i, "waiting"], [/\bfinished$/i, "done"]];
const kindOfTitle = (title) => HERDR_SAYS.find(([re]) => re.test(String(title ?? "")))?.[1] ?? null;

export function kindOf(p, agent) {
  if (!agent) return KIND_OF_LEVEL[p?.level] ?? "info";
  return kindOfTitle(p?.title) ?? KIND_OF_STATUS[agent.status] ?? KIND_OF_LEVEL[p?.level] ?? "info";
}

export const keepMsOf = (keep) => (KEEP_CHOICES.includes(keep) ? keep : DEFAULT_KEEP) * SECOND;

export function untilOf(p, keep, now) {
  if (Number.isFinite(p?.timeout) && p.timeout > 0) return now + p.timeout;
  const ms = keepMsOf(keep);
  return ms > 0 ? now + ms : null;
}

function markOf(from) {
  return { hue: from?.hue ?? null, ...(from?.pic ? { pic: from.pic } : {}) };
}

function sessionOf(agent, tabs) {
  if (!agent) return { tab: null, session: null, glyph: null, hue: null, project: null };
  const tab = (tabs ?? {})[agent.tab] ?? {};
  return { tab: agent.tab ?? null, session: tab.name ?? agent.tab_name ?? null, glyph: tab.glyph ?? null, ...markOf(tab), project: tab.project ?? null,
    ask: tab.asked?.text ?? tab.ask ?? null, told: tab.told ?? null };
}

const actionOf = (p) => (p?.action?.name ? { name: p.action.name, args: p.action.args ?? {} } : null);
const MOD_ICON = /^mods\/[\w-]+\/icons\/[\w-]+\.svg$/;
const iconOf = (p) => (MOD_ICON.test(p?.icon ?? "") ? { icon: p.icon } : {});
const textOf = (v) => (typeof v === "string" ? v : "");

const askedBy = (agent, tabs) => (agent ? tabs?.[agent.tab]?.asked?.key ?? null : null);

function whatHappened(p, agent, tabs) {
  const kind = kindOf(p, agent), asked = kind === "done" ? askedBy(agent, tabs) : null;
  return asked ? { kind: WAITING, asked } : { kind, asked: "" };
}

export function noticeOf(p, { agents = [], tabs = {}, now, keep, id }) {
  const terminal = terminalOf(p);
  const agent = terminal ? agents.find((a) => a.address === terminal) ?? null : null;
  const { kind, asked } = whatHappened(p, agent, tabs);
  const title = String(p?.title ?? "");
  const body = textOf(p?.body);
  return {
    id, kind, title, body, terminal, at: now, until: STAYS.has(kind) ? null : untilOf(p, keep, now), count: 1,
    ...sessionOf(agent, tabs), ...iconOf(p), action: actionOf(p), login: LOGIN.exec(body)?.[1] ?? null, ...(asked ? { asked } : {}),
    key: JSON.stringify([kind, terminal ?? title, terminal ? asked : body]),
  };
}

export function admit(list, n, merge = true) {
  const same = merge ? list.find((x) => x.key === n.key) : null;
  const added = same ? { ...n, id: same.id, count: same.count + 1 } : n;
  return [added, ...list.filter((x) => x !== same)].slice(0, MOST);
}

export const expire = (list, now) => list.filter((n) => n.until == null || n.until > now);

export const without = (list, id) => list.filter((n) => n.id !== id);

export const stretch = (list, now, ms) => list.map((n) => (n.until == null ? n : { ...n, until: Math.max(n.until, now + ms) }));

export function stackAt(viewport, zoom) {
  const z = Number(zoom) || 1;
  return { x: Math.max(0, viewport.width - (STACK.width + STACK.right) * z), y: STACK.top * z };
}

export function saidNow(n, tabs) {
  const tab = n.tab ? (tabs ?? {})[n.tab] ?? {} : {};
  if (n.asked) return n.ask;
  if (n.kind === WAITING) return tab.ask ?? n.ask ?? null;
  if (n.kind === "done") return tab.told ?? n.told ?? null;
  return null;
}

export function unanswered(list, agents, now, tabs = {}) {
  const live = new Map((agents ?? []).map((a) => [a.address, a.status]));
  const stillAsks = (n) => (n.asked ? tabs[n.tab]?.asked?.key === n.asked : live.get(n.terminal) === "blocked");
  const answered = (n) => n.kind === WAITING && n.terminal && now - n.at > ANSWER_GRACE && !stillAsks(n);
  return list.filter((n) => !answered(n));
}
