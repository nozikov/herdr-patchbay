import { editConfig } from "./json-edit.js";
import { HUES } from "./config.js";
import { tilde } from "./new-session.js";
import {
  ID, fail, folderError, rootOf, rawWorlds, projectIds, checkName, checkProjectId, worldAt, projectAt,
} from "./worlds-base.js";
import { isPictureName } from "./world-mark.js";

export { TYPES, rawWorlds, checkName, checkProjectId } from "./worlds-base.js";

export function slugId(name) {
  return String(name ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^[-\p{M}]+|-+$/gu, "");
}

export function uniqueId(base, taken, fallback = "world") {
  const b = base || fallback;
  const used = new Set(taken);
  if (!used.has(b)) return b;
  let n = 2;
  while (used.has(`${b}-${n}`)) n++;
  return `${b}-${n}`;
}

export const newWorldId = (raw, name) => uniqueId(slugId(name), rawWorlds(raw).map((w) => w.id), "world");
export const newProjectId = (raw, name) => uniqueId(slugId(name), projectIds(raw), "project");

export function errorKey(message) {
  const m = String(message ?? "");
  if (/^settings\.[\w.]+$/.test(m)) return m;
  if (/^no (world|project) /.test(m)) return "settings.worlds.err.stale";
  return null;
}
export function checkFolder(folder, folderExists) {
  if (typeof folder !== "string" || !folder.trim()) return folderError();
  return folderExists ? null : "settings.worlds.err.noFolder";
}
export function checkNewProject({ name, id, folder }, raw, folderExists) {
  const out = {};
  const n = checkName(name), i = checkProjectId(id, raw), f = checkFolder(folder, folderExists);
  if (n) out.name = n;
  if (i) out.id = i;
  if (f) out.folder = f;
  return out;
}

const worldCount = (raw) => {
  const ws = rootOf(raw)?.worlds;
  return Array.isArray(ws) ? ws.length : 0;
};

export function addWorld(raw, { id, name, hue }) {
  if (checkName(name)) fail(checkName(name));
  const ws = rawWorlds(raw);
  if (!ID.test(id ?? "")) fail("settings.worlds.err.id");
  if (ws.some((w) => w.id === id)) fail("settings.worlds.err.idTaken");
  const h = hue ?? HUES.find((x) => !ws.some((w) => w.hue === x)) ?? HUES[0];
  if (!HUES.includes(h)) fail("hue");
  return editConfig(raw, ["worlds", worldCount(raw)], { id, name: name.trim(), hue: h, projects: [] });
}

export function setWorld(raw, worldId, key, value) {
  const at = ["worlds", worldAt(raw, worldId).i, key];
  if (key === "name") {
    if (checkName(value)) fail(checkName(value));
    return editConfig(raw, at, value.trim());
  }
  if (key === "hue") return HUES.includes(value) ? editConfig(raw, at, value) : fail("hue");
  if (key === "picture") {
    if (value != null && !isPictureName(value)) fail("picture");
    return editConfig(raw, at, value ?? undefined);
  }
  if (key === "collapsed") return editConfig(raw, at, value === true ? true : undefined);
  return fail(`key ${key}`);
}

export function deleteWorld(raw, worldId) {
  const w = worldAt(raw, worldId);
  if (w.count > 0) fail("settings.worlds.err.hasProjects");
  return editConfig(raw, ["worlds", w.i], undefined);
}

export const tildePath = tilde;

export function expandPath(path, home) {
  let p = String(path ?? "").trim();
  const h = String(home ?? "").replace(/\/+$/, "");
  if (p === "~") p = h;
  else if (p.startsWith("~/")) p = h + p.slice(1);
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

export function moveWorld(raw, worldId, beforeId = null) {
  const from = worldAt(raw, worldId).i;
  if (beforeId === worldId) return raw;
  const worlds = rootOf(raw).worlds;
  const list = worlds.slice();
  const [w] = list.splice(from, 1);
  const to = beforeId == null ? list.length : list.findIndex((x) => x?.id === beforeId);
  if (to < 0) fail(`no world ${beforeId}`);
  list.splice(to, 0, w);
  return list.every((x, i) => x === worlds[i]) ? raw : editConfig(raw, ["worlds"], list);
}

const copyOf = (list) => (Array.isArray(list) ? list.slice() : []);

export function moveProject(raw, worldId, projectId, toWorldId, beforeId = null) {
  const at = projectAt(raw, worldId, projectId);
  if (beforeId === projectId) return raw;
  const to = worldAt(raw, toWorldId).i;
  const worlds = rootOf(raw).worlds;
  const p = worlds[at[1]].projects[at[3]];
  const source = worlds[at[1]].projects.filter((x) => x !== p);
  const target = to === at[1] ? source : copyOf(worlds[to].projects);
  const k = beforeId == null ? target.length : target.findIndex((x) => x?.id === beforeId);
  if (k < 0) fail(`no project ${beforeId}`);
  target.splice(k, 0, p);
  if (to === at[1]) return target.every((x, i) => x === worlds[to].projects[i]) ? raw : editConfig(raw, ["worlds", to, "projects"], target);
  return editConfig(editConfig(raw, ["worlds", at[1], "projects"], source), ["worlds", to, "projects"], target);
}

export function dropOver(drag, target, upper) {
  if (!drag || !target?.id || (target.kind === drag.kind && target.id === drag.id)) return null;
  const where = upper ? "before" : "after";
  if (drag.kind === "world") return target.kind === "world" ? { kind: "world", id: target.id, where } : null;
  if (drag.kind !== "project") return null;
  if (target.kind === "project") return { kind: "project", id: target.id, worldId: target.worldId, where };
  return target.kind === "world" ? { kind: "world", id: target.id, where: "into" } : null;
}

export function dropEdit(config, drag, over) {
  if (!drag || !over) return null;
  const worlds = config?.worlds ?? [];
  const next = (list, id) => {
    const rest = list.filter((x) => x.id !== drag.id || x.id === id);
    return rest[rest.findIndex((x) => x.id === id) + 1]?.id ?? null;
  };
  if (drag.kind === "world") {
    if (over.kind !== "world") return null;
    const before = over.where === "before" ? over.id : next(worlds, over.id);
    return (raw) => moveWorld(raw, drag.id, before);
  }
  const from = worlds.find((w) => w.projects?.some((p) => p.id === drag.id))?.id;
  if (from == null) return null;
  if (over.kind === "world") return (raw) => moveProject(raw, from, drag.id, over.id, null);
  const to = worlds.find((w) => w.id === over.worldId);
  if (!to) return null;
  const before = over.where === "before" ? over.id : next(to.projects ?? [], over.id);
  return (raw) => moveProject(raw, from, drag.id, to.id, before);
}
