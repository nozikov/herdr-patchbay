import { DAY, PER_PAGE, MAX_ENRICHED, isObj, str, time, base, reviewTargets } from "./tracker-base.js";

export const gitlabHeaders = (token) => ({ "PRIVATE-TOKEN": token, Accept: "application/json" });
const api = (cfg) => `${base(cfg?.url)}/api/v4`;
export const gitlabUserUrl = (cfg) => `${api(cfg)}/user`;
export const gitlabProjectUrl = (cfg, repo, tail) => `${api(cfg)}/projects/${encodeURIComponent(repo)}/${tail}`;
export const gitlabNotesUrl = (cfg, repo, iid) => gitlabProjectUrl(cfg, repo, `merge_requests/${iid}/notes?per_page=${PER_PAGE}`);
export const gitlabVersionsUrl = (cfg, repo, iid) => gitlabProjectUrl(cfg, repo, `merge_requests/${iid}/versions?per_page=${PER_PAGE}`);
export const gitlabMrUrl = (cfg, repo, iid) => gitlabProjectUrl(cfg, repo, `merge_requests/${iid}`);
export const gitlabApprovalsUrl = (cfg, repo, iid) => gitlabProjectUrl(cfg, repo, `merge_requests/${iid}/approvals`);

export function gitlabRequests(cfg, me, now = Date.now()) {
  const after = encodeURIComponent(new Date(now - 30 * DAY).toISOString());
  const out = [{ name: "mine", repo: null, url: `${api(cfg)}/merge_requests?scope=created_by_me&state=opened&per_page=${PER_PAGE}` }];
  for (const repo of reviewTargets(cfg?.reviewRepos).gitlab) {
    out.push({ name: "repo", repo, url: gitlabProjectUrl(cfg, repo, `merge_requests?state=opened&updated_after=${after}&per_page=${PER_PAGE}`) });
  }
  return out;
}

function gitlabRepoOf(m) {
  const full = /^(.+)!\d+$/.exec(str(m.references?.full));
  if (full) return full[1];
  const web = /^https?:\/\/[^/]+\/(.+?)\/-\/merge_requests\/\d+/.exec(str(m.web_url));
  return web ? web[1] : "";
}

export function parseGitlabMrs(json, me) {
  return (Array.isArray(json) ? json : []).filter((m) => isObj(m) && Number.isFinite(m.iid)).map((m) => {
    const repo = gitlabRepoOf(m);
    return {
      source: "gitlab", id: `gitlab:${repo}!${m.iid}`, iid: m.iid, repo, title: str(m.title), url: str(m.web_url),
      author: str(m.author?.username), mine: me?.id != null && m.author?.id === me.id,
      draft: m.draft === true || m.work_in_progress === true,
      fork: Number.isFinite(m.source_project_id) && Number.isFinite(m.target_project_id) && m.source_project_id !== m.target_project_id,
      branch: str(m.source_branch) || null,
      updatedAt: time(m.updated_at) ?? 0, notes: Number.isFinite(m.user_notes_count) ? m.user_notes_count : 0,
      head: str(m.sha) || null, headAt: null, reviewedAt: null, reviewedHead: null,
      checks: [], approval: null,
    };
  });
}

export function gitlabReviewedAt(notes, me) {
  let at = null;
  for (const n of Array.isArray(notes) ? notes : []) {
    if (!isObj(n) || me?.id == null || n.author?.id !== me.id) continue;
    if (n.system === true && !/^approved this merge request/i.test(str(n.body))) continue;
    const t = time(n.created_at);
    if (t != null && (at == null || t > at)) at = t;
  }
  return at;
}
export const gitlabNotesByOthers = (notes, me) =>
  (Array.isArray(notes) ? notes : []).filter((n) => isObj(n) && n.system !== true && me?.id != null && n.author?.id !== me.id).length;
export const gitlabHeadAt = (versions) => time((Array.isArray(versions) ? versions : [])[0]?.created_at);
export function reviewedHeadOf(versions, reviewedAt, head, headAt) {
  if (reviewedAt == null) return null;
  const list = Array.isArray(versions) ? versions.filter((v) => isObj(v) && str(v.head_commit_sha)) : [];
  if (list.length) {
    const seen = list.filter((v) => (time(v.created_at) ?? Infinity) <= reviewedAt)
      .sort((a, b) => time(b.created_at) - time(a.created_at))[0];
    return seen ? seen.head_commit_sha : null;
  }
  return head != null && headAt != null && headAt <= reviewedAt ? head : null;
}
const APPROVAL_NOTE = /^(un)?approved this merge request/i;

function lastApproval(list, me) {
  let last = null;
  for (const n of list) {
    const m = n.author?.id === me.id && n.system === true ? APPROVAL_NOTE.exec(str(n.body)) : null;
    const t = m ? time(n.created_at) : null;
    if (t != null && (!last || t >= last.at)) last = { at: t, approved: !m[1] };
  }
  return Boolean(last?.approved);
}

export function gitlabMarks(notes, me) {
  const list = Array.isArray(notes) && me?.id != null ? notes.filter((n) => isObj(n) && n.system !== true) : [];
  const mineAt = list.filter((n) => n.author?.id === me.id).map((n) => time(n.created_at) ?? 0);
  const lastMine = mineAt.length ? Math.max(...mineAt) : null;
  const replies = lastMine == null ? 0 : list.filter((n) => n.author?.id !== me.id && (time(n.created_at) ?? 0) > lastMine).length;
  return { approvedByMe: Array.isArray(notes) && me?.id != null && lastApproval(notes.filter(isObj), me), commentedByMe: lastMine != null, replies };
}

export function enrichGitlabMr(mr, me, notes, versions) {
  const reviewedAt = gitlabReviewedAt(notes, me);
  const headAt = gitlabHeadAt(versions);
  return { ...mr, ...gitlabMarks(notes, me), notes: gitlabNotesByOthers(notes, me), headAt, reviewedAt, reviewedHead: reviewedHeadOf(versions, reviewedAt, mr.head, headAt) };
}
const PIPELINE_OUTCOMES = {
  success: "ok", failed: "fail", canceled: "fail",
  running: "run", pending: "run", created: "run", preparing: "run", waiting_for_resource: "run", scheduled: "run",
};
export function gitlabChecks(mr) {
  const outcome = PIPELINE_OUTCOMES[mr?.head_pipeline?.status];
  return outcome ? [{ name: "pipeline", outcome }] : [];
}
export function gitlabApproval(json) {
  const have = Array.isArray(json?.approved_by) ? json.approved_by.length : 0;
  const need = Number.isFinite(json?.approvals_required) ? json.approvals_required : 0;
  const approved = json?.approved === true || (need > 0 && have >= need);
  return { state: approved ? "approved" : "none", have, need };
}
export function enrichOwnGitlabMr(mr, me, { notes, detail, approvals }) {
  return {
    ...mr,
    notes: notes ? gitlabNotesByOthers(notes, me) : mr.notes,
    checks: detail ? gitlabChecks(detail) : [],
    approval: approvals ? gitlabApproval(approvals) : null,
  };
}
export const toEnrichOwn = (mrs, { now, max = MAX_ENRICHED }) =>
  mrs.filter((m) => m.mine && now - m.updatedAt <= 30 * DAY).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, max);
export function toEnrich(mrs, { now, freshDays, max = MAX_ENRICHED }) {
  return mrs.filter((m) => !m.mine && !m.draft && now - m.updatedAt <= freshDays * DAY)
    .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, max);
}
