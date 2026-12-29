import { taskKeyOf } from "./board-base.js";
import { shortRepos } from "./epic-rows.js";

const lc = (s) => String(s ?? "").toLowerCase();
const ME = { name: "", me: true };

function shortKeyOf(items, item) {
  const short = shortRepos(items.map((i) => i.repo));
  return (key) => {
    const at = String(key).lastIndexOf("#");
    if (at < 0) return key;
    const repo = key.slice(0, at), n = key.slice(at + 1);
    if (lc(repo) === lc(item.repo)) return `#${n}`;
    return `${short.get(repo) ?? repo.split("/").pop()}#${n}`;
  };
}

function epicLinks(items, item) {
  const keyOf = item.repo ? shortKeyOf(items, item) : (k) => k;
  const doneOf = new Map(items.map((i) => [lc(i.key), i.done]));
  const deps = (item.deps ?? []).map((d) => ({ key: keyOf(d.key), done: doneOf.get(lc(d.key)) ?? d.done === true }));
  const waits = items.filter((i) => !i.done && (i.deps ?? []).some((d) => lc(d.key) === lc(item.key))).map((i) => ({ key: keyOf(i.key), done: false }));
  return { deps, waits };
}

export function epicSubject(epic, id, { mrs, prUrl } = {}) {
  const items = epic?.items ?? [];
  const item = items.find((i) => i.key === id);
  if (!item) return null;
  const gh = epic.source === "github";
  const parent = item.parent ? items.find((i) => i.key === item.parent) : null;
  const mr = prUrl ? (mrs ?? []).find((m) => m.url === prUrl) ?? null : null;
  return { kind: gh ? "issue" : "jira", item, mr, ...epicLinks(items, item),
    story: parent ? { key: parent.key, title: parent.title } : null, person: gh ? null : item.assignee ?? null };
}

function issueSubject(issue, mine, issues) {
  const gh = issue?.source === "github";
  const parent = issue?.parent ? issues.find((i) => i.key === issue.parent) : null;
  return { kind: gh ? "issue" : "jira", item: issue ?? null, mr: gh ? null : mine, deps: [], waits: [],
    story: issue?.parent ? { key: issue.parent, title: parent?.title ?? "" } : null, person: ME };
}

function taskSubject(card, mrs, issues) {
  const key = String(card.taskKey ?? "").toUpperCase();
  const mine = mrs.find((m) => m.mine && taskKeyOf(m) === key) ?? null;
  const issue = issues.find((i) => String(i.key).toUpperCase() === key) ?? null;
  if (card.kind === "task-mrs") return mine ? issueSubject(issue ?? { source: "jira", key }, mine, issues) : null;
  return issue ? issueSubject(issue, mine, issues) : null;
}

export function cardSubject(card, snap) {
  if (!card) return null;
  const mrs = snap?.mrs ?? [], issues = snap?.issues ?? [];
  if (card.kind !== "mr") return taskSubject(card, mrs, issues);
  const mr = mrs.find((m) => m.id === card.id);
  return mr ? { kind: "mr", item: null, mr } : null;
}
