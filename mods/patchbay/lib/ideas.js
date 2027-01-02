import { t } from "./i18n.js";
import { MESSAGES, fillMessage } from "./trackers.js";
import { projectForCwd } from "./config.js";
import { defaultWhere } from "./new-session.js";
import { knownProject } from "./tasks-start.js";
import { rowLine } from "./tree.js";
import { glyphOf } from "./glyph.js";
import { markOf } from "./world-mark.js";

export const IDEA_LIMITS = { title: 120, body: 4000, file: 64 * 1024 };
export const BY_COORDINATOR = "coordinator";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max).trim() : "");
const orNull = (v) => (typeof v === "string" && v ? v : null);
const writtenBy = (by) => (by === BY_COORDINATOR ? { by } : {});

export function cleanIdea(e) {
  if (!isObj(e) || typeof e.id !== "string" || !e.id) return null;
  const title = text(e.title, IDEA_LIMITS.title);
  if (!title) return null;
  return { id: e.id, title, body: text(e.body, IDEA_LIMITS.body), projectId: orNull(e.projectId), session: orNull(e.session),
    at: Number.isFinite(e.at) ? e.at : 0, ...writtenBy(e.by) };
}

export function parseIdeas(src) {
  let raw;
  try { raw = JSON.parse(src); } catch { return { version: 1, ideas: [] }; }
  const list = isObj(raw) && Array.isArray(raw.ideas) ? raw.ideas : [];
  return { version: 1, ideas: list.map(cleanIdea).filter(Boolean) };
}

export const serializeIdeas = (doc) => `${JSON.stringify(doc, null, 1)}\n`;

export function cleanRequest(o) {
  if (!isObj(o)) return null;
  const title = text(o.title, IDEA_LIMITS.title);
  if (!title) return null;
  return { title, body: text(o.body, IDEA_LIMITS.body), cwd: text(o.cwd, 4096), session: orNull(o.session), terminal: orNull(o.terminal),
    projectId: orNull(o.projectId), at: Number.isFinite(o.at) ? o.at : null };
}

export function addIdea(doc, req, { config, id, now, parent, by }) {
  const projectId = knownProject(config, req.projectId) ?? projectForCwd(config, req.cwd)?.projectId ?? null;
  const idea = { id, title: req.title, body: req.body, projectId, session: parent ?? req.session ?? null, at: req.at ?? now, ...writtenBy(by) };
  return { ...doc, ideas: [idea, ...doc.ideas] };
}

export const sameIdea = (doc, { title, body, projectId }) => doc.ideas.some((i) => i.title === title && i.body === body && i.projectId === projectId);

export function removeIdea(doc, id) {
  return doc.ideas.some((i) => i.id === id) ? { ...doc, ideas: doc.ideas.filter((i) => i.id !== id) } : doc;
}

export function describeIdea(doc, id, body) {
  const b = text(body, IDEA_LIMITS.body);
  const i = doc.ideas.find((x) => x.id === id);
  if (!i || i.body === b) return doc;
  return { ...doc, ideas: doc.ideas.map((x) => (x === i ? { ...x, body: b } : x)) };
}

export function moveIdea(doc, id, projectId, config) {
  const to = knownProject(config, projectId);
  const i = doc.ideas.find((x) => x.id === id);
  if (!to || !i || i.projectId === to) return doc;
  return { ...doc, ideas: doc.ideas.map((x) => (x === i ? { ...x, projectId: to } : x)) };
}

export function ideaPrefill(idea, action, { config, lang = "en" } = {}) {
  if (!isObj(idea) || !["start", "issue"].includes(action)) return null;
  const { title, body } = idea;
  const projectId = knownProject(config, idea.projectId);
  if (action === "start") {
    return { name: title, projectId, where: defaultWhere(config, projectId), message: body ? `${title}\n\n${body}` : title, idea: idea.id };
  }
  if (!projectId) return null;
  const tpl = config?.trackers?.messages?.ideaIssue || (MESSAGES[lang] ?? MESSAGES.en).ideaIssue;
  return { name: t(lang, "ideas.name.issue", { title }), projectId, where: "project", message: fillMessage(tpl, { title, body }), dropIdea: idea.id };
}

export function ideaRows(ideas, config, work = null) {
  const known = new Map((config?.worlds ?? []).flatMap((w) => w.projects.map((p) => [p.id, { name: p.name || p.id, ...markOf(w) }])));
  return [...(ideas ?? [])].sort((a, b) => b.at - a.at).map((i) => {
    const p = i.projectId ? known.get(i.projectId) : null;
    return { id: i.id, title: i.title, body: typeof i.body === "string" ? i.body : "", projectId: p ? i.projectId : null,
      project: p?.name ?? null, ...markOf(p), at: i.at, byCoordinator: i.by === BY_COORDINATOR, work: work?.[i.id] ?? null };
  });
}

export const IDEA_ACTIONS = ["start", "issue", "delete", "restore", "describe", "project"];
const ACT_FIELDS = {
  describe: (a) => ({ body: typeof a.body === "string" ? a.body.slice(0, IDEA_LIMITS.body) : "" }),
  project: (a) => ({ projectId: orNull(a.projectId) }),
  delete: (a) => ({ offered: idList(a.offered) }),
  restore: (a) => ({ items: (Array.isArray(a.items) ? a.items : []).map(cleanIdea).filter((i) => i && idsOf(a).includes(i.id)) }),
};
const idList = (ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && id) : []);
const idsOf = (a) => (Array.isArray(a.ids) ? idList(a.ids) : [a.id]);
export function newActs(v, last) {
  if (!isObj(v)) return [];
  const all = [...(Array.isArray(v.earlier) ? v.earlier : []), v];
  return all.filter((a) => isObj(a) && typeof a.id === "string" && a.id && IDEA_ACTIONS.includes(a.action)
    && Number.isFinite(a.at) && a.at > last).map((a) => ({ id: a.id, ids: idsOf(a), action: a.action, at: a.at, ...ACT_FIELDS[a.action]?.(a) }))
    .sort((a, b) => a.at - b.at);
}

const withoutItems = ({ items: _items, ...act }) => act;
export function lighterActs(v) {
  const earlier = Array.isArray(v?.earlier) ? v.earlier : [];
  if (![v, ...earlier].some((a) => isObj(a) && a.items)) return v;
  return { ...withoutItems(v), earlier: earlier.map((a) => (isObj(a) ? withoutItems(a) : a)) };
}

const WORK_ORDER = ["waiting", "working", "done"];
export function ideaGroups(rows) {
  const rank = (r) => { const i = WORK_ORDER.indexOf(r.work.state); return i < 0 ? WORK_ORDER.length : i; };
  const rest = rows.filter((r) => !r.work);
  const work = rows.filter((r) => r.work).sort((a, b) => rank(a) - rank(b));
  return { rest, work, order: [...rest, ...work] };
}

export const ideaNote = (state) => (WORK_ORDER.includes(state) ? state : "free");

function workLine(l, tr) {
  if (!l) return null;
  if (l.kind === "permission") return tr("queue.permission");
  if (l.kind === "subagent") return tr("queue.subagent");
  if (l.kind === "command") return tr("queue.allow", { cmd: l.line });
  return l.line;
}

export function ideaWork(sessions, tr) {
  const best = {};
  for (const s of sessions ?? []) {
    if (typeof s.idea !== "string" || !s.idea || !s.tab || s.archived === true) continue;
    if (!best[s.idea] || (s.ideaAt ?? 0) > (best[s.idea].ideaAt ?? 0)) best[s.idea] = s;
  }
  const out = {};
  for (const [id, s] of Object.entries(best)) {
    const l = rowLine(s, tr);
    out[id] = { id: s.id, tab: s.tab, state: s.state, glyph: glyphOf(s.program), line: workLine(l, tr) };
  }
  return out;
}

export function ideaChildIndex(groups, i) {
  const n = groups.rest.length;
  return i + (n ? 1 : 0) + (i >= n ? 1 : 0);
}
