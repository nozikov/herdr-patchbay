import { oneLine } from "./activity.js";
import { glyphOf } from "./glyph.js";
import { tilde } from "./new-session.js";
import { formatAge } from "./i18n.js";
import { fullText, rowLine, placer } from "./status-tree.js";

export const PEEK_TEXT = 160;
export const PEEK_CHILDREN = 2;
export const PEEK_CHILD_TEXT = 80;
export const PEEK_STARTED = 4;
const NEEDS_YOU_FIRST = ["waiting", "working", "done"];
const urgency = (state) => (NEEDS_YOU_FIRST.includes(state) ? NEEDS_YOU_FIRST.indexOf(state) : NEEDS_YOU_FIRST.length);

const wordOf = (state, t) => t(`peek.state.${["waiting", "working", "done"].includes(state) ? state : "idle"}`);
const textOf = (s, n = PEEK_TEXT) => (typeof s === "string" && s.trim() ? oneLine(s, n) : null);
const ownWords = (s, r) => (r.lineKind === "helpers" ? s.said ?? s.outcome : r.full ?? r.line);

function childItem(c, t) {
  return { kind: "child", id: c.id, glyph: glyphOf(c.program), name: c.name, state: c.state, word: wordOf(c.state, t), text: textOf(c.task ?? c.what, PEEK_CHILD_TEXT) };
}

const startedItem = (c, t) => ({ kind: "child", id: c.id, glyph: glyphOf(c.program), name: c.name, state: c.state, word: wordOf(c.state, t), text: null });

function helpers(s, t) {
  const all = Array.isArray(s.children) ? s.children : [];
  const shown = all.slice(0, PEEK_CHILDREN);
  return { items: shown.map((c) => childItem(c, t)), rest: all.length - shown.length };
}

function startedSessions(s, t) {
  const all = (Array.isArray(s.started) ? s.started : []).map((c, i) => ({ c, i }))
    .sort((a, b) => urgency(a.c.state) - urgency(b.c.state) || a.i - b.i).map(({ c }) => c);
  const shown = all.length > PEEK_STARTED ? all.slice(0, PEEK_STARTED - 1) : all;
  return { items: shown.map((c) => startedItem(c, t)), rest: all.length - shown.length };
}

const whereOf = (s, home) => [typeof s.cwd === "string" ? tilde(s.cwd, home) : null, s.branch].filter(Boolean).join(" · ") || null;

function wordWithTurn(state, s, t, look) {
  const word = wordOf(state, t);
  if (state !== "working" || (s.turnAt ?? 0) <= 0 || !look.lang) return word;
  return `${word} · ${formatAge(look.lang, look.now - s.turnAt)}`;
}

function selfItem(s, r, t, home, look) {
  const state = s.state ?? r.state ?? "idle";
  return { kind: "self", id: s.id ?? r.id, glyph: glyphOf(s.program ?? r.program), name: s.name ?? r.name ?? "", state, word: wordWithTurn(state, s, t, look),
    task: typeof s.task === "string" && s.task ? s.task : null, text: textOf(ownWords(s, r)), cwd: whereOf(s, home) };
}

export function peekRow(session, config, t) {
  const s = session ?? {};
  return { sessionId: s.id, name: s.name, state: s.state, project: placer(config)(s).project, full: config?.sidebar?.hidePreviews === true ? null : fullText(s, t), lineKind: rowLine(s, t)?.kind ?? null };
}

export function peekModel(session, row, t, home, look = {}) {
  const s = session ?? {}, r = row ?? {};
  const leads = s.coordinates != null;
  const self = selfItem(s, r, t, home, { now: Date.now(), ...look });
  const { items, rest } = leads ? startedSessions(s, t) : helpers(s, t);
  return { title: self.name, project: r.project ?? null, items: [leads ? { ...self, cwd: null } : self, ...items], more: rest > 0 ? t("peek.more", { n: rest }) : null };
}
