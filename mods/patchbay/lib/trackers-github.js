import { DAY, PER_PAGE, isObj, str, time, reviewTargets } from "./tracker-base.js";

const PR_FIELDS = `number title url isDraft isCrossRepository headRefName headRefOid updatedAt
  author { login } repository { nameWithOwner }
  comments(last: 50) { totalCount nodes { author { login } createdAt } } commits(last: 1) { nodes { commit { committedDate statusCheckRollup { contexts(first: 40) { nodes { __typename ... on CheckRun { name status conclusion } ... on StatusContext { context state } } } } } } }
  reviewDecision
  reviews(last: 50) { totalCount nodes { author { login } submittedAt state commit { oid } } }`;
const ISSUE_FIELDS = "number title url updatedAt createdAt repository { nameWithOwner }";
const gql = (search, fields, type) =>
  `query { viewer { login } search(type: ISSUE, query: ${JSON.stringify(search)}, first: ${PER_PAGE}) { nodes { ... on ${type} { ${fields} } } } }`;
const since = (now, days = 30) => new Date(now - days * DAY).toISOString().slice(0, 10);

export function githubRequests(cfg, now = Date.now()) {
  const call = (name, query, label = null) => ({ name, label, args: ["api", "graphql", "-f", `query=${query}`] });
  const out = [
    call("issues", gql("is:issue is:open assignee:@me archived:false sort:updated-desc", ISSUE_FIELDS, "Issue")),
    call("mine", gql("is:pr is:open author:@me archived:false sort:updated-desc", PR_FIELDS, "PullRequest")),
  ];
  for (const t of reviewTargets(cfg?.reviewRepos).github) {
    const scope = t.name ? `repo:${t.owner}/${t.name}` : `user:${t.owner}`;
    out.push(call("repo", gql(`is:pr is:open ${scope} updated:>=${since(now)} archived:false sort:updated-desc`, PR_FIELDS, "PullRequest"), `${t.owner}/${t.name ?? "*"}`));
  }
  return out;
}

const nodesOf = (json) => (Array.isArray(json?.data?.search?.nodes) ? json.data.search.nodes.filter((n) => isObj(n) && Number.isFinite(n.number)) : []);
export const githubViewer = (json) => str(json?.data?.viewer?.login) || null;

export function parseGithubIssues(json) {
  return nodesOf(json).map((n) => ({
    source: "github", key: `${str(n.repository?.nameWithOwner)}#${n.number}`, title: str(n.title), url: str(n.url), status: "", type: "", parent: null,
    repo: str(n.repository?.nameWithOwner) || null, updatedAt: time(n.updatedAt) ?? 0, createdAt: time(n.createdAt) ?? 0,
  }));
}

const myReview = (r, me) => isObj(r) && Boolean(me) && r.author?.login === me && r.state !== "PENDING";

export function githubReviewed(reviews, me) {
  let best = null;
  for (const r of Array.isArray(reviews) ? reviews : []) {
    if (!myReview(r, me)) continue;
    const t = time(r.submittedAt);
    if (t != null && (!best || t > best.at)) best = { at: t, head: str(r.commit?.oid) || null };
  }
  return { reviewedAt: best?.at ?? null, reviewedHead: best?.head ?? null };
}
export function githubCommentedAt(comments, me) {
  let at = null;
  for (const c of Array.isArray(comments) ? comments : []) {
    const t = isObj(c) && me && c.author?.login === me ? time(c.createdAt) : null;
    if (t != null && (at == null || t > at)) at = t;
  }
  return at;
}
const VERDICTS = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);

function talkOf(reviews, comments) {
  const list = (nodes) => (Array.isArray(nodes) ? nodes.filter(isObj) : []);
  const said = list(reviews).filter((r) => r.state !== "PENDING").map((r) => ({ who: r.author?.login, at: time(r.submittedAt), state: r.state }));
  return [...said, ...list(comments).map((c) => ({ who: c.author?.login, at: time(c.createdAt), state: "COMMENTED" }))].filter((x) => x.at != null);
}

export function githubMarks(reviews, comments, me) {
  const talk = me ? talkOf(reviews, comments) : [];
  const verdict = talk.filter((x) => x.who === me && VERDICTS.has(x.state)).sort((a, b) => b.at - a.at)[0];
  const mine = talk.filter((x) => x.who === me && x.state === "COMMENTED").map((x) => x.at);
  const lastMine = mine.length ? Math.max(...mine) : null;
  const replies = lastMine == null ? 0 : talk.filter((x) => x.who !== me && x.at > lastMine).length;
  return { approvedByMe: verdict?.state === "APPROVED", commentedByMe: lastMine != null, replies };
}

const mineIn = (nodes, me) => (Array.isArray(nodes) ? nodes : []).filter((x) => isObj(x) && x.author?.login === me).length;

const latestAt = (...ts) => {
  const found = ts.filter((t) => t != null);
  return found.length ? Math.max(...found) : null;
};
const othersCount = (n, me) => {
  const total = (c, nodes) => Math.max(0, (Number.isFinite(c?.totalCount) ? c.totalCount : 0) - mineIn(nodes, me));
  return total(n.comments, n.comments?.nodes) + total(n.reviews, n.reviews?.nodes);
};

const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const checkRunOutcome = (c) => {
  if (c.status !== "COMPLETED") return "run";
  return PASSED.has(c.conclusion) ? "ok" : "fail";
};
const STATUS_OUTCOMES = { SUCCESS: "ok", PENDING: "run", EXPECTED: "run" };
const statusOutcome = (c) => STATUS_OUTCOMES[c.state] ?? "fail";

export function githubChecks(n) {
  const nodes = n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes;
  const out = [];
  for (const c of Array.isArray(nodes) ? nodes : []) {
    if (!isObj(c)) continue;
    if (c.__typename === "CheckRun") out.push({ name: str(c.name), outcome: checkRunOutcome(c) });
    else if (c.__typename === "StatusContext") out.push({ name: str(c.context), outcome: statusOutcome(c) });
  }
  return out;
}

const APPROVALS = { APPROVED: "approved", CHANGES_REQUESTED: "changes" };
export const githubApproval = (n) => ({ state: APPROVALS[n.reviewDecision] ?? "none", have: null, need: null });

function githubPr(n, me) {
  const repo = str(n.repository?.nameWithOwner);
  const reviews = n.reviews?.nodes, comments = n.comments?.nodes;
  const review = githubReviewed(reviews, me);
  const commented = githubCommentedAt(comments, me);
  return {
    source: "github", id: `github:${repo}!${n.number}`, iid: n.number, repo, title: str(n.title), url: str(n.url),
    author: str(n.author?.login), mine: Boolean(me) && n.author?.login === me, draft: n.isDraft === true, fork: n.isCrossRepository === true,
    branch: str(n.headRefName) || null, updatedAt: time(n.updatedAt) ?? 0, notes: othersCount(n, me),
    head: str(n.headRefOid) || null, headAt: time(n.commits?.nodes?.[0]?.commit?.committedDate),
    reviewedAt: latestAt(review.reviewedAt, commented), reviewedHead: review.reviewedHead,
    checks: githubChecks(n), approval: githubApproval(n), ...githubMarks(reviews, comments, me),
  };
}

export const parseGithubPrs = (json, me = githubViewer(json)) => nodesOf(json).map((n) => githubPr(n, me));
