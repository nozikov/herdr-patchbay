import { isObj, str, time } from "./tracker-base.js";
import { DEPENDS_HEADINGS } from "./tasks.js";

const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const REF = /(?<![\w./-])([\w.-]+\/[\w.-]+)?#(\d+)\b/g;
const headingWords = new Set(DEPENDS_HEADINGS.map((w) => w.toLowerCase()));
const isDependsHeading = (text) => headingWords.has(text.replace(/:$/, "").trim().toLowerCase());

const EPIC_ITEM_FIELDS = `number title url state updatedAt body repository { nameWithOwner }
  assignees(first: 5) { nodes { login } } blockedBy(first: 30) { nodes { number state repository { nameWithOwner } } }`;

const call = (query) => ({ args: ["api", "graphql", "-f", `query=${query}`] });

export const githubEpicRequest = (ref) =>
  call(`query { repository(owner: ${JSON.stringify(ref.owner)}, name: ${JSON.stringify(ref.repo)}) { issue(number: ${Number(ref.n)}) { title url state subIssues(first: 100) { nodes { ${EPIC_ITEM_FIELDS} } } } } viewer { login } }`);

export const githubEpicsRequest = () =>
  call(`query { search(type: ISSUE, query: ${JSON.stringify("is:issue is:open involves:@me label:EPIC archived:false")}, first: 50) { nodes { ... on Issue { number title url repository { nameWithOwner } } } } }`);

export function depsFromBody(body, repo) {
  const keys = [];
  let inside = false;
  for (const line of String(body ?? "").split(/\r?\n/)) {
    const head = HEADING.exec(line);
    if (head) {
      inside = isDependsHeading(head[1]);
      continue;
    }
    if (!inside) continue;
    for (const m of line.matchAll(REF)) keys.push(`${m[1] ?? repo}#${m[2]}`);
  }
  return [...new Set(keys)];
}

const nodeList = (v) => (Array.isArray(v?.nodes) ? v.nodes.filter((n) => isObj(n) && Number.isFinite(n.number)) : []);
const repoOf = (n, fallback) => str(n.repository?.nameWithOwner) || fallback;

function assigneeOf(node, me) {
  const logins = (Array.isArray(node.assignees?.nodes) ? node.assignees.nodes : []).map((a) => str(a?.login)).filter(Boolean);
  if (!logins.length) return null;
  const mine = Boolean(me) && logins.includes(me);
  return { name: mine ? me : logins[0], me: mine };
}

const blockers = (node, fallback) =>
  nodeList(node.blockedBy).map((b) => ({ key: `${repoOf(b, fallback)}#${b.number}`, done: b.state === "CLOSED" }));

export function parseGithubEpic(json, ref) {
  const issue = json?.data?.repository?.issue;
  const me = str(json?.data?.viewer?.login);
  const fallback = `${ref.owner}/${ref.repo}`;
  const nodes = nodeList(issue?.subIssues).map((n) => ({ n, repo: repoOf(n, fallback) }));
  const doneOf = new Map(nodes.map(({ n, repo }) => [`${repo}#${n.number}`, n.state === "CLOSED"]));
  const items = nodes.map(({ n, repo }) => {
    const own = blockers(n, repo);
    const deps = own.length ? own : depsFromBody(n.body, repo).map((key) => ({ key, done: doneOf.get(key) ?? false }));
    const done = n.state === "CLOSED";
    return {
      key: `${repo}#${n.number}`, repo, title: str(n.title), url: str(n.url), done, status: done ? "closed" : "open",
      type: "", parent: null, assignee: assigneeOf(n, me), deps, updatedAt: time(n.updatedAt) ?? 0,
    };
  });
  return { ref: ref.ref, source: "github", key: ref.key, title: str(issue?.title), url: str(issue?.url), items };
}

export function parseGithubEpics(json) {
  return nodeList(json?.data?.search).filter((n) => str(n.repository?.nameWithOwner)).map((n) => {
    const key = `${n.repository.nameWithOwner}#${n.number}`;
    return { ref: `github:${key}`, key, title: str(n.title), url: str(n.url) };
  });
}
