import { lookup } from "./board-base.js";
import { namesIssue } from "./board-cards.js";
import { epicContext } from "./epic-rows.js";
import { epicRefs, epicNames, tabName } from "./epic-ref.js";
import { repoIndex } from "./tasks.js";
import { folderTaskOf } from "./task.js";

const repoOfKey = (key) => String(key).slice(0, String(key).lastIndexOf("#"));
const numberOf = (key) => `#${String(key).split("#").pop()}`;
const projectOfRepo = (index, repo) => lookup(index, { source: "github", repo })?.projectId ?? null;

function githubClaims(epic, index) {
  const own = { key: epic.key, repo: repoOfKey(epic.key) };
  const items = [own, ...(epic.items ?? [])].map((i) => ({ key: i.key, short: numberOf(i.key), projectId: projectOfRepo(index, i.repo) }));
  return (s) => items.some((i) => s.task === i.key || (i.projectId != null && i.projectId === s.projectId && namesIssue(s, i.short)));
}

function jiraClaims(epic) {
  const keys = new Set([epic.key, ...(epic.items ?? []).map((i) => i.key)].map((k) => String(k).toUpperCase()));
  return (s) => s.task != null && keys.has(String(s.task).toUpperCase());
}

function epicGroup(epic, { config, index, names }) {
  const gh = epic.source === "github";
  const claims = gh ? githubClaims(epic, index) : jiraClaims(epic);
  const home = gh ? projectOfRepo(index, repoOfKey(epic.key)) : null;
  const wide = gh ? epicContext(epic, { config, index }).keyOf(epic.key) : epic.key;
  const keyFor = (s) => (home != null && home === s.projectId ? numberOf(epic.key) : wide);
  const own = names[epic.ref] ?? tabName(epic.title);
  return { claims, epicFor: (s) => ({ key: keyFor(s), name: own || keyFor(s) }) };
}

export function pinnedEpics(snapshot, config) {
  const epics = snapshot?.epics ?? {};
  return epicRefs(config?.trackers?.epics).map((ref) => epics[ref]).filter((e) => e?.key);
}

export function withEpicGroups(sessions, snapshot, config) {
  const pinned = pinnedEpics(snapshot, config);
  if (!pinned.length) return sessions;
  const ctx = { config, index: repoIndex(config, snapshot.remotes?.map), names: epicNames(config?.trackers?.epicNames) };
  const groups = pinned.map((e) => epicGroup(e, ctx));
  return sessions.map((s) => {
    const probe = { ...s, folderTask: folderTaskOf(s) };
    const hit = groups.find((g) => g.claims(probe));
    return hit ? { ...s, epic: hit.epicFor(s) } : s;
  });
}
