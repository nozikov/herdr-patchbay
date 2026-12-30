import { trackerPriority } from "../lib/priority.js";
import { exec } from "herdr";
import * as T from "../lib/trackers.js";
import * as GL from "../lib/trackers-gitlab.js";
import * as GH from "../lib/trackers-github.js";
import { findTask, githubRepoOf } from "../lib/tasks-start.js";
import { readTasks } from "./data.js";
import { readToken } from "./keychain.js";

export async function repoRemotes(folders) {
  const out = {};
  await Promise.all([...new Set(folders ?? [])].filter((f) => typeof f === "string" && f).map(async (folder) => {
    try {
      const r = await exec("git", ["-C", folder, "remote", "get-url", "origin"], { timeout: 5000 });
      const key = r.code === 0 ? T.remoteKey(r.stdout.trim()) : null;
      if (key) out[folder] = key;
    } catch {}
  }));
  return out;
}

export async function openUrl(url) {
  if (!/^https?:\/\//i.test(String(url ?? ""))) return false;
  try { return (await exec("open", [String(url)], { timeout: 5000 })).code === 0; } catch { return false; }
}

export const SOURCE_CUT_MS = 30000;
const ENRICH_PARALLEL = 5;
const SHELL_COMMAND_NOT_FOUND = 127;
const UNREADABLE = "unreadable answer";

export async function cutAfter(promise, ms, sleep) {
  const timeout = Symbol("timeout");
  if ((await Promise.race([promise, sleep(ms).then(() => timeout)])) === timeout) throw new SourceError("timed out");
  return promise;
}

export class SourceError extends Error {}
export async function getJson(url, headers, token) {
  let res;
  try { res = await globalThis.fetch(url, { method: "GET", headers }); } catch (e) { throw new SourceError(T.scrub(T.networkError(e), token)); }
  if (!res.ok) throw new SourceError(T.scrub(T.trackerError(res.status, T.scrub(await res.text().catch(() => ""), token)), token));
  try { return await res.json(); } catch { throw new SourceError(UNREADABLE); }
}

async function jiraSource(cfg, token) {
  const req = T.jiraRequest(cfg);
  return { issues: T.parseJira(await getJson(req.url, req.headers(token), token), cfg.url) };
}

async function gitlabSource(cfg, token, { now, freshDays }) {
  const headers = GL.gitlabHeaders(token);
  const me = await getJson(GL.gitlabUserUrl(cfg), headers, token);
  if (me?.id == null) throw new SourceError(UNREADABLE);
  const lists = await Promise.all(GL.gitlabRequests(cfg, me, now).map(async (r) => {
    try { return GL.parseGitlabMrs(await getJson(r.url, headers, token), me); } catch (e) {
      throw r.repo && e instanceof SourceError ? new SourceError(`${r.repo}: ${e.message}`) : e;
    }
  }));
  const mrs = await enrichAll(cfg, headers, token, T.dedupe(lists.flat(), (m) => m.id), { now, freshDays, me });
  return { mrs };
}

const quiet = (url, headers, token) => getJson(url, headers, token).catch(() => null);

async function enrichOne(cfg, headers, token, { m, own }, me) {
  const get = (url) => quiet(url, headers, token);
  const notesUrl = GL.gitlabNotesUrl(cfg, m.repo, m.iid);
  if (!own) {
    const [notes, versions] = await Promise.all([get(notesUrl), get(GL.gitlabVersionsUrl(cfg, m.repo, m.iid))]);
    return notes ? GL.enrichGitlabMr(m, me, notes, versions) : null;
  }
  const [notes, detail, approvals] = await Promise.all([get(notesUrl), get(GL.gitlabMrUrl(cfg, m.repo, m.iid)), get(GL.gitlabApprovalsUrl(cfg, m.repo, m.iid))]);
  return notes || detail || approvals ? GL.enrichOwnGitlabMr(m, me, { notes, detail, approvals }) : null;
}

async function enrichAll(cfg, headers, token, mrs, { now, freshDays, me }) {
  const jobs = [...GL.toEnrich(mrs, { now, freshDays }).map((m) => ({ m, own: false })), ...GL.toEnrichOwn(mrs, { now }).map((m) => ({ m, own: true }))];
  const done = new Map();
  for (let i = 0; i < jobs.length; i += ENRICH_PARALLEL) {
    await Promise.all(jobs.slice(i, i + ENRICH_PARALLEL).map(async (job) => {
      const enriched = await enrichOne(cfg, headers, token, job, me);
      if (enriched) done.set(job.m.id, enriched);
    }));
  }
  return mrs.map((m) => done.get(m.id) ?? m);
}

export async function runGh(q) {
  let r;
  try { r = await exec("gh", q.args, { timeout: SOURCE_CUT_MS }); } catch (e) {
    return { q, fail: T.ghError(/ENOENT|not found/i.test(String(e?.message ?? e)) ? SHELL_COMMAND_NOT_FOUND : 1, String(e?.message ?? e)) };
  }
  if (r.code !== 0) return { q, fail: T.ghError(r.code, r.stderr || r.stdout) };
  try { return { q, json: JSON.parse(r.stdout) }; } catch { return { q, fail: { error: UNREADABLE, connected: true } }; }
}

function failText(failed) {
  if (!failed) return null;
  return failed.q.label ? `${failed.q.label}: ${failed.fail.error}` : failed.fail.error;
}

async function githubSource(cfg, { now }) {
  const runs = GH.githubRequests(cfg, now);
  const results = await Promise.all(runs.map(runGh));
  const ghMissingOrSignedOut = results.find((r) => r.fail && !r.fail.connected);
  if (ghMissingOrSignedOut) return { error: ghMissingOrSignedOut.fail.error, connected: false, issues: [], mrs: [] };
  const error = failText(results.find((r) => r.fail));
  const ok = results.filter((r) => r.json);
  const me = ok.map((r) => GH.githubViewer(r.json)).find(Boolean) ?? null;
  const issues = ok.filter((r) => r.q.name === "issues").flatMap((r) => GH.parseGithubIssues(r.json));
  const mrs = T.dedupe(ok.filter((r) => r.q.name !== "issues").flatMap((r) => GH.parseGithubPrs(r.json, me)), (m) => m.id);
  return { error, connected: true, issues, mrs };
}

export async function fetchTrackers(config, { now = Date.now(), sleep } = {}) {
  if (typeof sleep !== "function") throw new TypeError("fetchTrackers needs sleep(ms): without it nothing bounds a stuck request");
  const tr = config?.trackers ?? {};
  const ctx = { now, freshDays: tr.freshDays ?? 14 };
  const stamp = (extra) => ({ at: now, error: null, connected: false, ...extra });
  const guard = async (run) => {
    try { return await cutAfter(run(), SOURCE_CUT_MS, sleep); } catch (e) {
      return { source: stamp({ error: e instanceof SourceError ? e.message : "failed", connected: true }) };
    }
  };
  const withToken = (account, cfg, body) => async () => {
    const token = cfg?.url ? await readToken(account) : null;
    if (!cfg?.url || !token) return { source: stamp() };
    return { ...(await body(token)), source: stamp({ connected: true }) };
  };
  const [jira, gitlab, github] = await Promise.all([
    guard(withToken("jira", tr.jira, (token) => jiraSource(tr.jira, token))),
    guard(withToken("gitlab", tr.gitlab, (token) => gitlabSource({ ...tr.gitlab, reviewRepos: tr.reviewRepos }, token, ctx))),
    guard(async () => {
      const r = await githubSource(tr, ctx);
      return { ...r, source: stamp({ connected: r.connected, error: r.error }) };
    }),
  ]);
  const own = (r) => ({ issues: r.issues ?? [], mrs: r.mrs ?? [] });
  const parts = [jira, gitlab, github].map(own);
  return {
    issues: parts.flatMap((p) => p.issues), mrs: parts.flatMap((p) => p.mrs),
    sources: { jira: jira.source, gitlab: gitlab.source, github: github.source },
  };
}

const TASK_LOOKUP_CUT_MS = 10000;

export async function lookupTask(look, { config, projectId, sleep } = {}) {
  if (typeof sleep !== "function" || !look) return null;
  try {
    const snap = await readTasks();
    const repo = look.kind === "github" ? githubRepoOf(config, projectId, snap?.remotes?.map) : null;
    if (look.kind === "github" && !repo) return null;
    const hit = findTask(snap, look, repo);
    if (hit) return hit;
    return look.kind === "jira" ? await jiraLookup(look, config, sleep) : await githubLookup(look, repo, sleep);
  } catch { return null; }
}

async function jiraLookup(look, config, sleep) {
  const cfg = config?.trackers?.jira;
  if (!cfg?.url || !/^[A-Z][A-Z0-9]{1,9}-\d{1,9}$/.test(look.key)) return null;
  const token = await readToken("jira");
  if (!token) return null;
  const req = T.jiraRequest(cfg);
  const base = String(cfg.url).replace(/\/+$/, "");
  const json = await cutAfter(getJson(`${base}/rest/api/2/issue/${look.key}?fields=summary,priority`, req.headers(token), token), TASK_LOOKUP_CUT_MS, sleep);
  const title = typeof json?.fields?.summary === "string" ? json.fields.summary : "";
  return title ? { title, url: `${base}/browse/${look.key}`, ...trackerPriority(json.fields.priority) } : null;
}

async function githubLookup(look, repo, sleep) {
  const r = await cutAfter(exec("gh", ["api", `repos/${repo}/issues/${look.n}`], { timeout: TASK_LOOKUP_CUT_MS }), TASK_LOOKUP_CUT_MS, sleep);
  if (r.code !== 0) return null;
  const json = JSON.parse(r.stdout);
  return typeof json?.title === "string" && json.title ? { title: json.title, url: typeof json.html_url === "string" ? json.html_url : "" } : null;
}
