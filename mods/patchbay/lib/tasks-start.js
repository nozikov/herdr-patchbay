import { t } from "./i18n.js";
import { MESSAGES, fillMessage } from "./trackers.js";
import { stripKey, taskKeyOf } from "./board-base.js";
import { defaultWhere, goodRef, slug, projectFolders } from "./new-session.js";
import { isLevel, priorityOf } from "./priority.js";
import { resumeOf } from "./history-agents.js";

export const LIMITS = { name: 200, message: 4000, branch: 200, task: 64, review: 200, title: 500 };
const BRANCH_TITLE_MAX = 40;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const projects = (config) => (config?.worlds ?? []).flatMap((w) => (w.projects ?? []).map((p) => ({ ...p, worldId: w.id })));
export const knownProject = (config, id) => (typeof id === "string" && projects(config).some((p) => p.id === id) ? id : null);
const httpUrl = (v) => (typeof v === "string" && /^https?:\/\//i.test(v) ? v.slice(0, 2000) : "");
const shortId = (v, max) => (typeof v === "string" && v && v.length <= max ? v : null);
const goodBranch = (v) => (typeof v === "string" && v.length <= LIMITS.branch && goodRef(v) ? v : null);
const inFolders = (v, config, projectId) => (typeof v === "string" && projectFolders(config, projectId).includes(v) ? v : null);

const untag = (title) => title.replace(/^\s*\[[^\]]*\]\s*/, "").trim() || title.trim();

function shortSlug(title) {
  const s = slug(title);
  if (s.length <= BRANCH_TITLE_MAX) return s;
  const cut = s.slice(0, BRANCH_TITLE_MAX + 1);
  const at = cut.lastIndexOf("-");
  return (at > 0 ? cut.slice(0, at) : s.slice(0, BRANCH_TITLE_MAX)).replace(/-+$/, "");
}

export function branchFor(key, title) {
  const s = shortSlug(title ?? "");
  const n = /^#(\d+)$/.exec(String(key ?? ""))?.[1];
  if (n) return s ? `${n}-${s}` : n;
  return s ? `feature/${key}-${s}` : `feature/${key}`;
}

export const collapse = (text) => String(text ?? "").replace(/\s*\n\s*/g, " ").trim();

export function lastProjectOfWorld(store, config, worldId) {
  if (worldId == null) return null;
  const inWorld = new Set(projects(config).filter((p) => p.worldId === worldId).map((p) => p.id));
  let best = null, bestAt = -1;
  for (const r of Object.values(isObj(store?.records) ? store.records : {})) {
    if (!isObj(r) || !inWorld.has(r.projectId)) continue;
    const at = Math.max(...["shownAt", "liveAt", "movedAt", "firstSeenAt"].map((k) => (Number.isFinite(r[k]) ? r[k] : 0)));
    if (at > bestAt) { best = r.projectId; bestAt = at; }
  }
  return best;
}

export function prefillFor(card, action, { config, lang = "en", lastProjectOfWorld: lastOf = () => null } = {}) {
  if (!isObj(card) || !PREFILLS.has(action)) return null;
  const f = cardFields(card, config);
  const tplOf = (name) => config?.trackers?.messages?.[name] ?? (MESSAGES[lang] ?? MESSAGES.en)[name];
  const out = { name: "", projectId: f.projectId, where: "project", task: "", branch: null, message: "", repo: f.repo, existing: false, review: null };
  return Object.assign(out, PREFILLS.get(action)(f, card, { config, lang, tplOf, lastOf }));
}

function cardFields(card, config) {
  const title = str(card.title, LIMITS.title);
  const projectId = knownProject(config, card.projectId);
  return {
    title, url: httpUrl(card.url), taskKey: str(card.taskKey, LIMITS.task) || null, key: str(card.key, LIMITS.task),
    branch: goodBranch(card.branch), projectId, repo: inFolders(card.repoFolder, config, projectId), name: untag(title),
  };
}

const taskOf = (f, card) => (card.kind === "issue" && /^#\d+$/.test(f.key) ? f.key : f.taskKey ?? f.key);

function reviewFields(f, card, { lang, tplOf }) {
  const iid = /!(\d+)$/.exec(str(card.id, LIMITS.review))?.[1] ?? "";
  return {
    projectId: f.repo ? f.projectId : null,
    name: t(lang, "tasks.name.review", { iid, title: stripKey(f.title, f.taskKey) }).slice(0, LIMITS.name),
    where: "worktree", task: f.taskKey ?? "", branch: f.branch, existing: true, review: shortId(card.id, LIMITS.review),
    message: fillMessage(tplOf("review"), { key: iid ? `!${iid}` : f.key, title: f.title, url: f.url, branch: f.branch ?? "" }),
  };
}

function estimateFields(f, card, { config, lang, tplOf, lastOf }) {
  const projectId = f.projectId ?? knownProject(config, lastOf(card.worldId));
  return { name: t(lang, "tasks.name.estimate", { title: f.name }).slice(0, LIMITS.name), projectId, where: "project", task: taskOf(f, card),
    message: fillMessage(tplOf("estimate"), { key: f.taskKey ?? f.key, title: f.title, url: f.url, branch: "" }) };
}

function startFields(f, card, { config, tplOf }) {
  const task = taskOf(f, card);
  const mrBranch = card.kind === "task-mrs" ? f.branch : null;
  const branch = mrBranch ?? branchFor(task, f.name);
  const vars = { key: f.taskKey ?? f.key, title: f.title, url: f.url, branch };
  const where = defaultWhere(config, f.projectId);
  return { name: f.name.slice(0, LIMITS.name), where, task, branch, existing: Boolean(mrBranch), message: fillMessage(tplOf("start"), vars), ...(isLevel(card.priority) ? { priority: card.priority } : {}) };
}

const PREFILLS = new Map([["start", startFields], ["review", reviewFields], ["estimate", estimateFields]]);

export function cleanPrefill(p, config) {
  if (!isObj(p)) return null;
  const projectId = knownProject(config, p.projectId);
  const resume = resumeOf(p.resume);
  return {
    name: str(p.name, LIMITS.name),
    projectId,
    where: p.where === "worktree" ? "worktree" : "project",
    task: shortId(p.task, LIMITS.task) ?? "",
    branch: goodBranch(p.branch),
    message: str(p.message, LIMITS.message),
    repo: inFolders(p.repo, config, projectId),
    existing: p.existing === true,
    review: shortId(p.review, LIMITS.review),
    idea: shortId(p.idea, 64),
    dropIdea: shortId(p.dropIdea, 64),
    ...(shortId(p.agent, 64) ? { agent: p.agent } : {}),
    ...(resume ? { resume } : {}),
    ...(isLevel(p.priority) ? { priority: p.priority } : {}),
  };
}

export function lookupKey(text) {
  const s = String(text ?? "").trim();
  const j = /^([A-Za-z]{2,5})-(\d{1,9})$/.exec(s);
  if (j) return { kind: "jira", key: `${j[1].toUpperCase()}-${j[2]}` };
  const g = /^#(\d{1,9})$/.exec(s);
  return g ? { kind: "github", n: Number(g[1]) } : null;
}

export function githubRepoOf(config, projectId, remotes) {
  for (const f of projectFolders(config, projectId)) {
    const m = /^github\.com\/([\w.-]+\/[\w.-]+)$/i.exec(String(remotes?.[f] ?? ""));
    if (m && !m[1].split("/").some((x) => /^\.+$/.test(x))) return m[1];
  }
  return null;
}

export function findTask(snap, look, repo) {
  const issues = Array.isArray(snap?.issues) ? snap.issues : [];
  const mrs = Array.isArray(snap?.mrs) ? snap.mrs : [];
  const found = (title, url) => (typeof title === "string" && title ? { title, url: typeof url === "string" ? url : "" } : null);
  if (look?.kind === "jira") {
    const i = issues.find((x) => String(x?.key ?? "").toUpperCase() === look.key);
    if (i) return { ...found(i.title, i.url), ...priorityOf(i) };
    const m = mrs.find((x) => taskKeyOf(x) === look.key);
    return m ? found(stripKey(m.title, look.key), m.url) : null;
  }
  if (look?.kind === "github" && repo) {
    const r = repo.toLowerCase();
    const i = issues.find((x) => String(x?.key ?? "").toLowerCase() === `${r}#${look.n}`);
    if (i) return found(i.title, i.url);
    const m = mrs.find((x) => String(x?.id ?? "").toLowerCase() === `github:${r}!${look.n}`);
    return m ? found(m.title, m.url) : null;
  }
  return null;
}
