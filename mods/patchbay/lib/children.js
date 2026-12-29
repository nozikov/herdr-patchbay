import { isSide } from "./side.js";
import { oneLine } from "./activity.js";
import { tabOfTerm } from "./term-place.js";

export const CHILD_ROWS = 8;
export const SCREEN_LINES = 12;
const TASK_PROMPT_CODE_POINTS = 400;
const SIGNAL_OF_HERDR_WORD = { working: "working", blocked: "waiting", error: "waiting", done: "done" };

const str = (v) => (typeof v === "string" && v ? v : null);
const isLive = (t) => !t?.state || t.state === "live";

export function childState(word) {
  return SIGNAL_OF_HERDR_WORD[word] ?? "idle";
}

export const isChildTerm = (t) => Boolean(t?.parent) && isLive(t) && !isSide(t);

function herdrStatusWord(t, agent) {
  if (agent?.status != null) return agent.status;
  return typeof t.status === "string" ? t.status : t.status?.state ?? null;
}

function programOf(t) {
  const p = t.program;
  if (!str(p?.key)) return null;
  return { key: p.key, name: str(p.name) ?? p.key, icon: str(p.icon) };
}

const nameOf = (t, agent) => str(t.name) ?? str(t.title) ?? str(agent?.title) ?? t.address;
const whatOf = (t, agent) => str(t.program?.name) ?? str(agent?.program?.name) ?? str(t.agent) ?? null;
const ownTabOf = (t) => tabOfTerm(t);

export function terminalChild(t, agent) {
  return {
    id: t.address, address: t.address, kind: "terminal",
    name: nameOf(t, agent),
    state: childState(herdrStatusWord(t, agent)),
    what: whatOf(t, agent),
    tab: ownTabOf(t),
    program: programOf(t),
  };
}

export function taskChildren(tasks) {
  return (Array.isArray(tasks) ? tasks : []).filter((x) => x && typeof x.id === "string")
    .map((x) => ({ id: x.id, kind: "task", name: str(x.name) ?? str(x.type) ?? x.id, state: "working", what: null,
      agentId: str(x.agentId), task: taskText(x.task), startedAt: x.startedAt ?? 0 }));
}

export function shownChildren(children, max = CHILD_ROWS) {
  const all = Array.isArray(children) ? children : [];
  return { rows: all.slice(0, max), more: Math.max(0, all.length - max) };
}

export const taskText = (task) => (str(task) ? oneLine(task, TASK_PROMPT_CODE_POINTS) : null);

const FRAME_ONLY = /^[\s─-▟⠀-⣿|+\-=_~·.:]*$/u;
const LEADING_EDGE = /^[\s─-▟|]+/u;
const TRAILING_EDGE = /[\s─-▟|]+$/u;
const edgesCut = (l) => l.replace(TRAILING_EDGE, "").replace(LEADING_EDGE, (m) => " ".repeat(m.length));

export function screenTail(text, n = SCREEN_LINES) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/u, ""))
    .filter((l) => !FRAME_ONLY.test(l)).slice(-n)
    .map(edgesCut);
  const indent = Math.min(...lines.map((l) => /^ */.exec(l)[0].length));
  return Number.isFinite(indent) && indent > 0 ? lines.map((l) => l.slice(indent)) : lines;
}

export function killTarget(terms, sessionAddress, childAddress) {
  if (!str(sessionAddress) || !str(childAddress) || sessionAddress === childAddress) return null;
  const t = (terms ?? []).find((x) => x?.address === childAddress);
  if (!t || !isChildTerm(t) || t.parent !== sessionAddress) return null;
  return t.address;
}

export function goTarget(terms, agentList, address) {
  const t = (terms ?? []).find((x) => x?.address === address);
  const tab = tabOfTerm(t);
  if (tab) return [["tab.select", { id: tab }], ["pane.focus", { terminal: address }]];
  if ((agentList ?? []).some((x) => x?.address === address)) return [["agent.focus", { terminal: address }]];
  return [["terminal.peek", { terminal: address }]];
}

export function unfoldBeside(sessions, seen, open) {
  for (const s of sessions ?? []) {
    for (const k of s.children ?? []) {
      if (!k.beside || k.kind !== "terminal" || seen.has(k.address)) continue;
      seen.add(k.address);
      open.add(s.id);
    }
  }
}
