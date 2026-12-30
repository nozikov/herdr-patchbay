import { boardContext, placeOf } from "./board-cards.js";
import { priorityOf } from "./priority.js";
import { lookup, inList, prefixOf, taskKeyOf } from "./board-base.js";
import { TRACKER_DEFAULTS } from "./tasks.js";
import { tabName } from "./epic-ref.js";

const ownerless = (repo) => String(repo).split("/").pop();
const splitKey = (key) => {
  const at = String(key).lastIndexOf("#");
  return [key.slice(0, at), key.slice(at + 1)];
};

function dashPrefix(names) {
  let p = names[0];
  for (const n of names) while (!n.startsWith(p)) p = p.slice(0, -1);
  return p.slice(0, p.lastIndexOf("-") + 1);
}

export function shortRepos(repos) {
  const list = [...new Set((repos ?? []).filter(Boolean))];
  const names = list.map(ownerless);
  const cut = names.length > 1 ? dashPrefix(names).length : 0;
  return new Map(list.map((r, i) => [r, names[i].slice(cut) || names[i]]));
}

function jiraTasks(items) {
  const parents = new Set(items.map((i) => i.parent).filter(Boolean));
  return items.filter((i) => i.parent || !parents.has(i.key));
}

const lower = (key) => String(key).toLowerCase();

function waitsOf(tasks) {
  const waits = new Map();
  for (const i of tasks) {
    if (i.done) continue;
    for (const d of i.deps ?? []) waits.set(lower(d.key), (waits.get(lower(d.key)) ?? 0) + 1);
  }
  return (key) => waits.get(lower(key)) ?? 0;
}

export function epicContext(epic, { mrs, sessions, config, index }) {
  const gh = epic.source === "github";
  const items = epic.items ?? [];
  const doneOf = new Map(items.map((i) => [lower(i.key), i.done]));
  const openDeps = (i) => (i.deps ?? []).filter((d) => !(doneOf.get(lower(d.key)) ?? d.done)).map((d) => d.key);
  const tasks = gh ? items : jiraTasks(items);
  const short = shortRepos(items.map((i) => i.repo));
  const keyOf = (key) => {
    if (!gh) return key;
    const [repo, n] = splitKey(key);
    return `${short.get(repo) ?? ownerless(repo)}#${n}`;
  };
  return {
    epic, gh, items, tasks, index, openDeps, keyOf, short, waits: waitsOf(tasks),
    B: boardContext({ mrs }, { config, index, sessions }), sessions: sessions ?? [],
    mrs: (mrs ?? []).filter((m) => m.mine && !m.draft),
    todo: config?.trackers?.columns?.todo ?? TRACKER_DEFAULTS.columns.todo,
    doing: config?.trackers?.columns?.doing ?? TRACKER_DEFAULTS.columns.doing,
  };
}

const locOf = (C, item) => (C.gh ? lookup(C.index, { source: "github", repo: item.repo }) : null);

export function repoName(C, repo) {
  const name = C.short.get(repo) ?? ownerless(repo);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function mrOf(C, item) {
  const matches = (m) => {
    if (!C.gh) return taskKeyOf(m) === String(item.key).toUpperCase();
    const n = splitKey(item.key)[1];
    const re = new RegExp(`#${n}(?!\\d)|(?<!\\w)${n}-`);
    return String(m.repo).toLowerCase() === String(item.repo).toLowerCase() && (re.test(m.branch ?? "") || re.test(m.title ?? ""));
  };
  return C.mrs.filter(matches).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0] ?? null;
}

const prOf = (m) => (m ? { label: m.source === "github" ? `PR #${m.iid}` : `MR !${m.iid}`, checks: m.checks ?? [], approval: m.approval ?? null } : null);
const running = (m) => (m?.checks ?? []).some((c) => c.outcome === "run");

const inHands = (found, mr) => found.session != null || mr != null;

function groupOf(C, item, found, mr) {
  if (item.done) return "done";
  if (!C.gh && !item.assignee?.me) return null;
  if (found.state === "working" || running(mr)) return "auto";
  if (inHands(found, mr)) return "need";
  if (C.openDeps(item).length) return C.gh ? "queue" : null;
  if (C.gh) return "ready";
  return inList(C.todo, item.status) || inList(C.doing, item.status) ? "ready" : "auto";
}

function wordsOf(C, { group, found, mr, item }) {
  const pr = prOf(mr);
  if (group === "need" && found.state === "waiting") return { kind: "ask", text: found.line, pr };
  if (group === "auto" && found.state === "working") return { kind: "working", text: "", pr };
  if (mr) return { kind: "pr", text: "", pr };
  if (group === "need" && found.session) return { kind: "idle", text: "", pr: null };
  if (!C.gh) return { kind: "status", text: item.status, pr: null };
  return { kind: (item.deps ?? []).length ? "ready" : "free", text: "", pr: null };
}

function actionOf(session, mr, group) {
  if (session?.tab) return "open";
  if (mr) return "review";
  return group === "ready" ? "start" : null;
}

function storyTitle(C, item) {
  const story = item.parent ? C.items.find((i) => i.key === item.parent) : item;
  return story?.title ?? item.title;
}

function cardOf(C, item, found) {
  const loc = locOf(C, item);
  const worldId = C.gh ? loc?.worldId ?? null : C.B.prefixWorld.get(prefixOf(item.key)) ?? null;
  return C.B.base({
    id: `issue:${item.key}`, kind: "issue", ...placeOf(C.B, { ...loc, worldId }),
    key: C.gh ? C.B.shortOf(item.key) : item.key, title: item.title, url: item.url, taskKey: item.key, ...priorityOf(item),
    meta: C.gh ? { repo: item.repo } : { status: item.status }, state: found.state, session: found.session, program: found.program,
  });
}

function sessionOf(C, item) {
  const found = C.gh ? C.B.byIssue({ ...item, source: "github" }, locOf(C, item)) : C.B.byTask(item.key);
  const line = C.sessions.find((s) => s.id === found.session?.id)?.line ?? "";
  return { ...found, line };
}

export function placed(C, item) {
  const found = sessionOf(C, item);
  const mr = mrOf(C, item);
  const group = groupOf(C, item, found, mr);
  if (group !== "need" && group !== "auto" && group !== "ready") return { group };
  const row = {
    id: item.key, key: C.keyOf(item.key), title: item.title,
    chip: C.gh ? null : tabName(storyTitle(C, item)),
    state: found.state, program: found.program, session: found.session,
    words: wordsOf(C, { group, found, mr, item }),
    waits: C.waits(item.key), action: actionOf(found.session, mr, group),
    url: item.url, prUrl: mr?.url ?? null, card: cardOf(C, item, found),
  };
  return { group, row };
}

export function reasonOf(C, item) {
  const after = C.openDeps(item).map((k) => (splitKey(k)[0] === item.repo ? `#${splitKey(k)[1]}` : C.keyOf(k)));
  return { after };
}
