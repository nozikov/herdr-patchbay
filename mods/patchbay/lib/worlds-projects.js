import { editConfig } from "./json-edit.js";
import { goodRef } from "./config.js";
import {
  DEFAULT_TYPE, TYPES, GROUPINGS, rootOf, fail, folderError, worldAt, projectAt, checkName, checkProjectId,
} from "./worlds-base.js";

const PATH_KEYS = ["repos", "worktreeRoots"];

export function removeProject(raw, worldId, projectId) {
  return editConfig(raw, projectAt(raw, worldId, projectId), undefined);
}

export function addProject(raw, worldId, { id, name, folder, type = DEFAULT_TYPE }) {
  const w = worldAt(raw, worldId);
  const err = checkName(name) ?? checkProjectId(id, raw) ?? (folder?.trim() ? null : folderError());
  if (err) fail(err);
  if (!TYPES.includes(type)) fail("type");
  const ws = rootOf(raw).worlds[w.i];
  const n = Array.isArray(ws.projects) ? ws.projects.length : 0;
  return editConfig(raw, ["worlds", w.i, "projects", n], { id: id.normalize("NFC").toLowerCase(), name: name.trim(), type, folder: folder.trim() });
}

export function setProject(raw, worldId, projectId, key, value) {
  const at = [...projectAt(raw, worldId, projectId), key];
  const set = PROJECT_KEYS.get(key);
  return set ? set(raw, at, value) : fail(`key ${key}`);
}

function setBaseBranch(raw, at, value) {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return editConfig(raw, at, undefined);
  return goodRef(v) ? editConfig(raw, at, v) : fail("settings.worlds.err.branch");
}

function setGrouping(raw, at, value) {
  if (value === null) return editConfig(raw, at, undefined);
  return GROUPINGS.includes(value) ? editConfig(raw, at, value) : fail("grouping");
}

const PROJECT_KEYS = new Map([
  ["name", (raw, at, value) => (checkName(value) ? fail(checkName(value)) : editConfig(raw, at, value.trim()))],
  ["folder", (raw, at, value) => (value?.trim() ? editConfig(raw, at, value.trim()) : fail(folderError()))],
  ["type", (raw, at, value) => (TYPES.includes(value) ? editConfig(raw, at, value) : fail("type"))],
  ["baseBranch", setBaseBranch],
  ["grouping", setGrouping],
]);

const same = (a, b) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

export function addProjectPath(raw, worldId, projectId, key, path) {
  if (!PATH_KEYS.includes(key)) fail(`key ${key}`);
  if (typeof path !== "string" || !path.trim()) fail(folderError());
  const at = projectAt(raw, worldId, projectId);
  const p = rootOf(raw).worlds[at[1]].projects[at[3]];
  const list = Array.isArray(p[key]) ? p[key] : null;
  if (list?.some((x) => typeof x === "string" && same(x, path))) return raw;
  return editConfig(raw, [...at, key, list ? list.length : 0], path.trim());
}

export function removeProjectPath(raw, worldId, projectId, key, path) {
  if (!PATH_KEYS.includes(key)) fail(`key ${key}`);
  const at = projectAt(raw, worldId, projectId);
  const list = rootOf(raw).worlds[at[1]].projects[at[3]][key];
  const k = Array.isArray(list) ? list.indexOf(path) : -1;
  return k < 0 ? raw : editConfig(raw, [...at, key, k], undefined);
}
