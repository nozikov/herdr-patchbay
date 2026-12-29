import { isPictureName } from "./world-mark.js";


export const DEFAULT_TYPE = "code-product";
export const TYPES = ["code-work", DEFAULT_TYPE, "no-git"];
export const GROUPINGS = ["auto", "always", "never"];
export const ID = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:-[\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const fail = (key) => { throw new Error(key); };
export const folderError = () => "settings.worlds.err.folder";

export function rootOf(raw) {
  let v;
  try { v = JSON.parse(raw); } catch { return null; }
  return isObj(v) ? v : null;
}

export function rawWorlds(raw) {
  const worlds = rootOf(raw)?.worlds;
  if (!Array.isArray(worlds)) return [];
  const out = [];
  worlds.forEach((w, i) => {
    if (!isObj(w)) return;
    const projects = [];
    (Array.isArray(w.projects) ? w.projects : []).forEach((p, j) => {
      if (!isObj(p)) return;
      projects.push({ j, id: String(p.id ?? ""), name: String(p.name ?? ""), type: TYPES.includes(p.type) ? p.type : DEFAULT_TYPE,
        folder: typeof p.folder === "string" ? p.folder : "",
        repos: Array.isArray(p.repos) ? p.repos.filter((x) => typeof x === "string") : [],
        worktreeRoots: Array.isArray(p.worktreeRoots) ? p.worktreeRoots.filter((x) => typeof x === "string") : [],
        baseBranch: typeof p.baseBranch === "string" ? p.baseBranch : "",
        grouping: GROUPINGS.includes(p.grouping) ? p.grouping : null });
    });
    out.push({ i, id: String(w.id ?? ""), name: String(w.name ?? ""), hue: typeof w.hue === "number" ? w.hue : null,
      ...(isPictureName(w.picture) ? { picture: w.picture } : {}),
      collapsed: w.collapsed === true, projects, count: Array.isArray(w.projects) ? w.projects.length : 0 });
  });
  return out;
}

export const projectIds = (raw) => rawWorlds(raw).flatMap((w) => w.projects.map((p) => p.id));

export const checkName = (name) => (typeof name === "string" && name.trim() ? null : "settings.worlds.err.name");
export function checkProjectId(id, raw) {
  if (typeof id !== "string" || !ID.test(id.normalize("NFC"))) return "settings.worlds.err.id";
  const low = id.normalize("NFC").toLowerCase();
  return projectIds(raw).some((x) => x.normalize("NFC").toLowerCase() === low) ? "settings.worlds.err.idTaken" : null;
}

export function worldAt(raw, worldId) {
  const w = rawWorlds(raw).find((x) => x.id === worldId);
  return w ?? fail(`no world ${worldId}`);
}
export function projectAt(raw, worldId, projectId) {
  const w = worldAt(raw, worldId);
  const p = w.projects.find((x) => x.id === projectId) ?? fail(`no project ${projectId}`);
  return ["worlds", w.i, "projects", p.j];
}
