import { folderTaskOf } from "./task.js";
import { repoIndex } from "./tasks.js";
import { buildEpic } from "./epic.js";
import { pinnedEpics } from "./epic-of.js";

export const EPICS = "patchbay.epics";

export function epicSessions(rows) {
  return (rows ?? []).map((r, i) => ({ id: r.id, tab: r.tab ?? null, task: r.task ?? null, folderTask: folderTaskOf(r), review: r.review, state: r.state,
    ...(r.program ? { program: r.program } : {}), ...(r.line ? { line: r.line } : {}), ...(r.parked ? { parked: r.parked } : {}), projectId: r.projectId ?? null, lastAt: rows.length - i }));
}

const rowOf = (r) => ({ id: r.id, title: r.title, state: r.state ?? null, program: r.program ?? null, session: r.session ? true : null, prUrl: r.prUrl ?? null });

export function epicOf(epic, ctx) {
  const b = buildEpic(epic, ctx);
  return { ref: epic.ref, items: (epic.items ?? []).map((i) => ({ key: i.key, repo: i.repo ?? null, title: i.title, done: i.done === true })),
    built: { loaded: b.loaded, title: b.title, done: b.done, all: b.all, url: b.url ?? null,
      groups: { need: b.groups.need.map(rowOf), auto: b.groups.auto.map(rowOf) } } };
}

export function epicsCached(cache, snapshot, { config, rows, boot }) {
  const rowsText = JSON.stringify(rows ?? []);
  const hit = cache.value && cache.snapshot === snapshot && cache.config === config && cache.rowsText === rowsText && cache.boot === boot;
  if (!hit) Object.assign(cache, { snapshot, config, rowsText, boot, value: epicsShare(snapshot, { config, rows, boot }) });
  return cache.value;
}

export function epicsShare(snapshot, { config, rows, boot }) {
  const epics = {};
  if (snapshot && config) {
    const ctx = { mrs: snapshot.mrs ?? [], sessions: epicSessions(rows), config, index: repoIndex(config, snapshot.remotes?.map), query: "" };
    for (const epic of pinnedEpics(snapshot, config)) epics[epic.ref] = epicOf(epic, ctx);
  }
  return { boot, epics };
}
