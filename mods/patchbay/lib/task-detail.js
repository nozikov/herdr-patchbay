import { isObj, str, time, base } from "./tracker-base.js";
import { wikiToMarkdown } from "./jira-wiki.js";
import { safeLinks } from "./safe-links.js";

const REPO = "[\\w.-]+/[\\w.-]+";
const GITHUB_KEY = new RegExp(`^(?:github:)?(${REPO})#([1-9]\\d*)$`);
const MR_ID = new RegExp(`^(github|gitlab):(.+)!([1-9]\\d*)$`);
const JIRA_KEY = /^(?:jira:)?([A-Z][A-Z0-9_]*-[1-9]\d*)$/;
const REPO_ONLY = new RegExp(`^${REPO}$`);
const JIRA_ONLY = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const COMMENTS = 30;
const ELLIPSIS = "…";

export const CLIP_MAX = 20000;

const mr = (source, repo, n) => ({ source, kind: "mr", key: `${repo}!${n}`, repo, n: Number(n) });

function fromText(text) {
  const s = str(text).trim();
  const gh = GITHUB_KEY.exec(s);
  if (gh) return { source: "github", kind: "issue", key: `${gh[1]}#${gh[2]}`, repo: gh[1], n: Number(gh[2]) };
  const id = MR_ID.exec(s);
  if (id) return mr(id[1], id[2], id[3]);
  const jira = JIRA_KEY.exec(s);
  return jira ? { source: "jira", kind: "issue", key: jira[1] } : null;
}

function fromRow(x) {
  const hasRow = (x.source === "github" || x.source === "gitlab") && str(x.repo) && Number.isInteger(x.iid) && x.iid > 0;
  if (hasRow) return mr(x.source, x.repo, x.iid);
  if (x.kind === "mr") return fromText(x.id);
  return fromText(x.taskKey) ?? fromText(x.key);
}

export function detailTarget(x) {
  if (typeof x === "string") return fromText(x);
  return isObj(x) ? fromRow(x) : null;
}

export function clip(text, max = CLIP_MAX) {
  const s = str(text);
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  return `${last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut}${ELLIPSIS}`;
}

const GITHUB_NODE_FIELDS = `body state updatedAt comments(last: ${COMMENTS}) { nodes { author { login } createdAt body } }`;

export function githubDetailRequest(target) {
  if (!REPO_ONLY.test(str(target?.repo)) || !Number.isInteger(target.n)) return null;
  const [owner, name] = target.repo.split("/");
  const node = target.kind === "mr" ? "pullRequest" : "issue";
  const query = `query { repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${node}(number: ${target.n}) { ${GITHUB_NODE_FIELDS} } } }`;
  return { args: ["api", "graphql", "-f", `query=${query}`] };
}

const byTime = (a, b) => a.at - b.at;
const lastComments = (list) => list.sort(byTime).slice(-COMMENTS);

function commentsOf(list, read) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const comment = isObj(c) ? read(c) : null;
    if (comment && typeof comment.body === "string") out.push({ ...comment, body: clip(safeLinks(comment.body)) });
  }
  return lastComments(out);
}

const detail = (body, comments, status, updatedAt) => ({ body: clip(safeLinks(body)), comments, status, updatedAt: time(updatedAt) ?? 0 });

export function parseGithubDetail(json) {
  const repository = json?.data?.repository;
  const node = repository?.issue ?? repository?.pullRequest;
  if (!isObj(node)) return null;
  const comments = commentsOf(node.comments?.nodes, (c) => ({ author: str(c.author?.login), at: time(c.createdAt) ?? 0, body: c.body }));
  return detail(node.body, comments, str(node.state).toLowerCase(), node.updatedAt);
}

export function jiraDetailUrl(cfg, key) {
  if (!str(cfg?.url) || !JIRA_ONLY.test(str(key))) return null;
  return `${base(cfg.url)}/rest/api/2/issue/${key}?fields=description,comment,status,updated`;
}

export function parseJiraDetail(json) {
  const f = json?.fields;
  if (!isObj(f)) return null;
  const comments = commentsOf(f.comment?.comments, (c) => ({
    author: str(c.author?.displayName) || str(c.author?.name), at: time(c.created) ?? 0, body: typeof c.body === "string" ? wikiToMarkdown(c.body) : null,
  }));
  return detail(wikiToMarkdown(f.description), comments, str(f.status?.name), f.updated);
}

export function parseGitlabDetail({ mr: mrJson, notes }) {
  if (!isObj(mrJson)) return null;
  const comments = commentsOf((Array.isArray(notes) ? notes : []).filter((n) => !n?.system), (n) => ({
    author: str(n.author?.name) || str(n.author?.username), at: time(n.created_at) ?? 0, body: n.body,
  }));
  return detail(mrJson.description, comments, str(mrJson.state), mrJson.updated_at);
}

export const CHECKS_SHOWN = 6;
const CHECK_ORDER = { fail: 0, run: 1, ok: 2 };

const mrLabel = (m) => (m.source === "github" ? `PR #${m.iid}` : `MR !${m.iid}`);
const words = (id, parts) => {
  const kept = parts.filter(Boolean);
  return kept.length ? { id, parts: kept } : null;
};

function approvalWords(a) {
  if (a.state === "approved") return { key: "task.approval.approved" };
  if (a.state === "changes") return { key: "task.approval.changes" };
  if (a.have != null && a.need != null) return { key: "task.approval.count", params: { have: a.have, need: a.need } };
  return { key: "task.approval.none" };
}

function buildFact(row) {
  const checks = Array.isArray(row?.checks) ? row.checks : [];
  if (!checks.length) return null;
  const ordered = [...checks].sort((a, b) => (CHECK_ORDER[a.outcome] ?? 2) - (CHECK_ORDER[b.outcome] ?? 2));
  return { id: "build", checks: ordered.slice(0, CHECKS_SHOWN), more: Math.max(0, checks.length - CHECKS_SHOWN) };
}

const reviewFacts = (row) => [buildFact(row), row?.approval ? { id: "approval", parts: [approvalWords(row.approval)] } : null];
const keysFact = (id, keys) => (keys?.length ? { id, keys } : null);
const personFact = (p) => (p && (p.me || p.name) ? { id: "person", parts: [p.me ? { key: "epic.you" } : p.name] } : null);

const FACTS = {
  issue: (s) => [s.mr ? words("pr", [mrLabel(s.mr), s.mr.branch]) : null, ...reviewFacts(s.mr), keysFact("deps", s.deps), keysFact("waits", s.waits)],
  jira: (s) => [s.story ? words("story", [s.story.key, s.story.title]) : null, personFact(s.person),
    s.mr ? words("mr", [mrLabel(s.mr), s.mr.branch]) : null, ...reviewFacts(s.mr)],
  mr: (s) => [words("branch", [s.mr?.branch]), ...reviewFacts(s.mr), words("author", [s.mr?.author])],
};

export function paneFacts(subject) {
  const of = FACTS[subject?.kind];
  return of ? of(subject).filter(Boolean) : [];
}

const DETAIL_ERRORS = { "not connected": "task.error.connected", "not found": "task.error.found", failed: "task.error.failed",
  "timed out": "task.error.timeout", "unreadable answer": "task.error.unreadable" };

export function detailErrorWords(text) {
  const key = DETAIL_ERRORS[text];
  return key ? { key } : text;
}
