import { priorityOf } from "./priority.js";
import { DAY, IDLE_DAYS, LOUD, lookup, prefixOf, taskKeyOf, mrShort, stripKey, days, lc, inList } from "./board-base.js";
import { markOf } from "./world-mark.js";

const loud = (state) => LOUD[state] ?? 0;
const newestParked = (hit) => hit.reduce((acc, s) => (s.parked && (!acc || s.parked.at > acc.at) ? s.parked : acc), null);
const louder = (a, b) => loud(b.state) > loud(a.state) || (loud(b.state) === loud(a.state) && (b.lastAt ?? 0) > (a.lastAt ?? 0));

export const namesIssue = (s, short) => s.task === short || s.folderTask === short;

function sessionsOf(sessions) {
  const live = (sessions ?? []).filter((s) => s?.tab != null);
  const sessionFor = (match) => {
    const hit = live.filter(match);
    if (!hit.length) return { session: null, state: null, program: null, parked: null };
    const best = hit.reduce((a, b) => (louder(a, b) ? b : a));
    const state = hit.reduce((acc, s) => (loud(s.state) > loud(acc) ? s.state : acc), null);
    return { program: best.program ?? null, parked: newestParked(hit), session: { id: best.id, tab: best.tab }, state: state && LOUD[state] ? state : null };
  };
  const shortOf = (key) => `#${String(key).split("#").pop()}`;
  const byTask = (key) => sessionFor((s) => key != null && String(s.task ?? "").toUpperCase() === key.toUpperCase());
  const byIssue = (i, loc) => (i.source !== "github" ? byTask(i.key)
    : sessionFor((s) => s.task === i.key || (namesIssue(s, shortOf(i.key)) && loc?.projectId != null && s.projectId === loc.projectId)));
  return { sessionFor, byTask, byIssue, shortOf };
}

function prefixWorldOf(index, sessions, mrs, projects) {
  const prefixWorld = new Map(index?.prefixWorld ?? []);
  const learn = (key, worldId) => {
    const p = prefixOf(key);
    if (p && worldId && !prefixWorld.has(p)) prefixWorld.set(p, worldId);
  };
  for (const s of sessions ?? []) learn(s.task, projects.get(s.projectId)?.worldId);
  for (const m of mrs) if (m.mine) learn(taskKeyOf(m), lookup(index, m)?.worldId);
  return prefixWorld;
}

const noteOf = (key, params = null, tone = null) => ({ key: `tasks.note.${key}`, params, tone });
const base = (o) => ({ id: "", kind: "issue", column: "", worldId: null, hue: null, key: "", title: "", meta: null, note: null, state: null,
  session: null, parked: null, fresh: false, dim: false, action: null, url: "", projectId: null, repoFolder: null, branch: null, taskKey: null, mrs: [], ...o });

export function boardContext(snapshot, { config, index, sessions }) {
  const seen = snapshot?.seen ?? {};
  const mrs = snapshot?.mrs ?? [];
  const worlds = new Map((config?.worlds ?? []).map((w) => [w.id, w]));
  const projects = new Map((config?.worlds ?? []).flatMap((w) => (w.projects ?? []).map((p) => [p.id, { ...p, worldId: w.id }])));
  return {
    index, seen, since: seen.at ?? null, mrs, issues: snapshot?.issues ?? [], worlds, projects,
    markOf: (worldId) => markOf(worldId == null ? null : worlds.get(worldId)),
    ...sessionsOf(sessions),
    prefixWorld: prefixWorldOf(index, sessions, mrs, projects),
    mrLabel: (m) => `!${m.iid} ${mrShort(lookup(index, m)?.folder, m.repo)}`,
    noteOf, WAIT: noteOf("waiting", null, "wait"), base,
  };
}

const item = (col, card, t, extra = {}) => ({ col, card, t, hide: null, fresh: false, comments: 0, ...extra });

function reviewMarks(m, newCommits) {
  const replies = m.replies ?? 0;
  return [
    ...(m.approvedByMe ? [{ icon: "check", tone: "done", tip: "tasks.mark.approved" }] : []),
    ...(m.commentedByMe ? [replies > 0 ? { icon: "comment", tone: "acc", n: replies, tip: "tasks.mark.replies" } : { icon: "comment", tone: "fg3", tip: "tasks.mark.commented" }] : []),
    ...(newCommits ? [{ icon: "commit", tone: "acc", tip: "tasks.mark.commits" }] : []),
  ];
}

function reviewNote(B, { state, reviewed, fresh }) {
  if (state === "waiting") return B.WAIT;
  if (state === "working") return B.noteOf("working");
  if (fresh && !reviewed) return B.noteOf("new");
  return null;
}

function reviewDim(m) {
  if (m.reviewedAt == null) return false;
  return m.headAt != null ? m.headAt <= m.reviewedAt : m.reviewedHead == null || m.head === m.reviewedHead;
}

export const placeOf = (B, loc) => ({ worldId: loc?.worldId ?? null, ...B.markOf(loc?.worldId), projectId: loc?.projectId ?? null, repoFolder: loc?.folder ?? null });

function reviewItem(B, m, now, T) {
  const { session, state, program } = B.sessionFor((s) => s.review === m.id);
  const reviewed = m.reviewedAt != null;
  const unchanged = reviewDim(m);
  const dim = unchanged && (m.replies ?? 0) === 0;
  const s = B.seen.mrs?.[m.id];
  const fresh = !dim && B.since != null && (!s || s.head !== m.head);
  const card = B.base({
    id: m.id, kind: "mr", column: "review", ...placeOf(B, lookup(B.index, m)), key: B.mrLabel(m), title: m.title,
    meta: { author: m.author, at: m.updatedAt }, note: reviewNote(B, { state, reviewed, fresh }), state, session, program, fresh, dim,
    marks: reviewMarks(m, reviewed && !unchanged), action: session ? "open" : "review", url: m.url,
    branch: m.fork ? null : m.branch ?? null, taskKey: taskKeyOf(m),
  });
  return item("review", card, m.updatedAt, { fresh, hide: now - m.updatedAt > T.freshDays * DAY ? "old" : null });
}

export function reviewItems(B, now, T) {
  return B.mrs.filter((m) => !m.mine && !m.draft).map((m) => reviewItem(B, m, now, T));
}

function mineNote(B, { state, fresh, comments, idle, session }) {
  if (state === "waiting") return B.WAIT;
  if (fresh) return B.noteOf("comments", { n: comments });
  if (state === "working") return B.noteOf("working");
  if (idle >= IDLE_DAYS) return B.noteOf("idle", { days: idle });
  if (session) return null;
  return B.noteOf("none");
}

function mineAction(session, key) {
  if (session) return "open";
  return key ? "start" : null;
}

function mineGroups(mrs) {
  const groups = new Map();
  for (const m of mrs) {
    if (!m.mine) continue;
    const k = taskKeyOf(m);
    const gid = k ?? m.id;
    if (!groups.has(gid)) groups.set(gid, { key: k, list: [] });
    groups.get(gid).list.push(m);
  }
  return [...groups.values()];
}

function mineItem(B, { key, list }, now, T) {
  const first = list[0];
  const loc = lookup(B.index, first);
  const proj = B.projects.get(loc?.projectId);
  const main = list.find((m) => proj && lookup(B.index, m)?.folder === proj.folder) ?? first;
  const t = Math.max(...list.map((m) => m.updatedAt));
  const comments = list.reduce((n, m) => n + Math.max(0, (m.notes ?? 0) - (B.seen.mrs?.[m.id]?.notes ?? 0)), 0);
  const fresh = B.since != null && comments > 0;
  const { session, state, program } = B.byTask(key);
  const card = B.base({
    ...placeOf(B, loc), repoFolder: lookup(B.index, main)?.folder ?? null, branch: main.branch ?? null, taskKey: key,
    id: key ? `task:${key}` : first.id, kind: key ? "task-mrs" : "mr", column: "mine",
    key: key ?? B.mrLabel(first), title: key ? stripKey(first.title, key) : first.title, meta: key ? { mrs: list.map(B.mrLabel) } : { at: first.updatedAt },
    note: mineNote(B, { state, fresh, comments, idle: days(now, t), session }), state, session, program, fresh,
    action: mineAction(session, key), url: first.url, mrs: list.map((m) => ({ label: B.mrLabel(m), url: m.url })),
  });
  return item("mine", card, t, { fresh, comments, hide: now - t > T.staleDays * DAY ? "old" : null });
}

export function mineItems(B, now, T) {
  const groups = mineGroups(B.mrs);
  const mineKeys = new Set(groups.map((g) => g.key).filter(Boolean));
  return { items: groups.map((g) => mineItem(B, g, now, T)), mineKeys };
}

function issueColumn(i, session, T) {
  if (i.source === "github") return { col: session ? "doing" : "todo", hide: null };
  if (inList(T.columns.doing, i.status)) return { col: "doing", hide: null };
  if (inList(T.columns.todo, i.status)) return { col: "todo", hide: null };
  if (inList(T.columns.blocked, i.status)) return { col: "todo", hide: "blocked" };
  return T.search ? { col: "todo", hide: null, unmapped: true } : { col: null, hide: null };
}

function placedIssues(B, mineKeys, T) {
  const placed = [];
  for (const i of B.issues) {
    if (mineKeys.has(String(i.key).toUpperCase())) continue;
    const { session } = B.byIssue(i, i.source === "github" ? lookup(B.index, i) : null);
    const { col, hide, unmapped } = issueColumn(i, session, T);
    if (col) placed.push({ col, issue: i, hide, unmapped });
  }
  for (const p of placed) {
    if (p.hide || !T.parentTypes.has(lc(p.issue.type))) continue;
    if (placed.some((q) => !q.unmapped && q.col === p.col && q.issue.parent === p.issue.key)) p.hide = "rest";
  }
  return placed;
}

function issueNote(B, { state, fresh, session }) {
  if (state === "waiting") return B.WAIT;
  if (fresh) return B.noteOf("newTask");
  if (state === "working") return B.noteOf("working");
  if (session) return null;
  return B.noteOf("none");
}

function issueAction(session, status, T) {
  if (session) return "open";
  return T.estimate.has(lc(status)) ? "estimate" : "start";
}

function issueItem(B, { col, issue: i, hide, unmapped }, T) {
  const gh = i.source === "github";
  const loc = gh ? lookup(B.index, i) : null;
  const worldId = gh ? loc?.worldId ?? null : B.prefixWorld.get(prefixOf(i.key)) ?? null;
  const { session, state, program, parked } = B.byIssue(i, loc);
  const fresh = B.since != null && !(B.seen.issues ?? []).includes(i.key);
  const note = issueNote(B, { state, fresh, session });
  const card = B.base({
    id: `issue:${i.key}`, kind: "issue", column: col, worldId, ...B.markOf(worldId), key: gh ? B.shortOf(i.key) : i.key, title: i.title, meta: gh ? { repo: i.repo } : { status: i.status },
    note, state, session, program, parked, fresh, url: i.url, projectId: loc?.projectId ?? null, repoFolder: loc?.folder ?? null, taskKey: i.key,
    action: issueAction(session, i.status, T), ...priorityOf(i),
  });
  return item(col, card, i.updatedAt, { fresh, hide, unmapped: unmapped === true });
}

export function issueItems(B, mineKeys, T) {
  return placedIssues(B, mineKeys, T).map((p) => issueItem(B, p, T));
}
