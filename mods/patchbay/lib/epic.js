import { lookup, prefixOf } from "./board-base.js";
import { queryWords } from "./tasks.js";
import { epicContext, placed, reasonOf, repoName } from "./epic-rows.js";
import { epicTitle, parseEpicRef } from "./epic-ref.js";

export { shortRepos } from "./epic-rows.js";

const byKey = (a, b) => a.key.localeCompare(b.key, "en", { numeric: true });
const byWaits = (a, b) => b.waits - a.waits || byKey(a, b);

function markOfEpic(C) {
  const { epic, B } = C;
  if (!C.gh) return B.markOf(B.prefixWorld.get(prefixOf(epic.key)));
  const first = C.items[0];
  return B.markOf(first ? lookup(C.index, { source: "github", repo: first.repo })?.worldId : null);
}

export function epicMark(ref, ctx) {
  const r = parseEpicRef(ref);
  if (!r) return { hue: null };
  const items = r.source === "github" ? [{ key: r.key, repo: `${r.owner}/${r.repo}` }] : [];
  return markOfEpic(epicContext({ ref: r.ref, source: r.source, key: r.key, items }, ctx));
}

function epicKey(C) {
  return C.gh ? C.keyOf(C.epic.key) : C.epic.key;
}

function sortTasks(C) {
  const groups = { need: [], auto: [], ready: [] };
  const queued = [];
  for (const item of C.tasks) {
    const { group, row } = placed(C, item);
    if (row) groups[group].push(row);
    else if (group === "queue") queued.push(item);
  }
  groups.need.sort(byWaits);
  groups.ready.sort(byWaits);
  return { groups, queued };
}

function topOf(C) {
  let top = null;
  for (const item of C.tasks) {
    const n = C.waits(item.key);
    if (!item.done && n > 0 && n > (top?.n ?? 0)) top = { key: C.keyOf(item.key), n };
  }
  return top;
}

function queueOf(C, queued, keep) {
  if (!C.gh) return { count: 0, top: null, repos: [] };
  const repos = [...new Set(C.items.map((i) => i.repo))].map((repo) => {
    const own = C.items.filter((i) => i.repo === repo);
    const rows = queued.filter((i) => i.repo === repo)
      .map((i) => ({ id: i.key, key: C.keyOf(i.key), title: i.title, reason: reasonOf(C, i) })).filter(keep);
    return { name: repoName(C, repo), done: own.filter((i) => i.done).length, all: own.length, rows };
  });
  return { count: repos.reduce((n, r) => n + r.rows.length, 0), top: topOf(C), repos };
}

const storyRow = (C, i) => ({ id: i.key, key: i.key, title: i.title, person: i.assignee?.name ?? "", mine: i.assignee?.me === true, status: i.status });

function storiesOf(C, keep) {
  if (C.gh) return [];
  return C.items.filter((s) => !s.parent).map((s) => {
    const subs = C.items.filter((i) => i.parent === s.key);
    const own = subs.length ? subs : [s];
    const rows = own.filter((i) => !i.done).map((i) => storyRow(C, i)).filter(keep);
    return { key: s.key, title: s.title, status: s.status, done: own.filter((i) => i.done).length, all: own.length, rows };
  });
}

export function buildEpic(epic, { mrs, sessions, config, index, query = "" }) {
  const C = epicContext(epic, { mrs, sessions, config, index });
  const words = queryWords(query);
  const keep = (row) => words.every((w) => `${row.key} ${row.id} ${row.title}`.toLowerCase().includes(w));
  const { groups, queued } = sortTasks(C);
  const done = C.tasks.filter((i) => i.done);
  return {
    ref: epic.ref, source: epic.source, key: epicKey(C), title: epicTitle(epic.title), url: epic.url, ...markOfEpic(C),
    error: epic.error ?? null, loaded: (epic.at ?? 0) > 0, done: done.length, all: C.tasks.length,
    groups: { need: groups.need.filter(keep), auto: groups.auto.filter(keep), ready: groups.ready.filter(keep) },
    queue: queueOf(C, queued, keep), stories: storiesOf(C, keep),
    doneRows: done.map((i) => ({ id: i.key, key: C.keyOf(i.key), title: i.title })).filter(keep),
  };
}
