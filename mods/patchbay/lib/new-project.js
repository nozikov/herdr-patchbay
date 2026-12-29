import { slugId, newWorldId, newProjectId, addWorld } from "./worlds.js";
import { addProject } from "./worlds-projects.js";

const trim = (v) => (typeof v === "string" ? v.trim() : "");
const noSlash = (p) => String(p ?? "").replace(/\/+$/, "");
const parentOf = (p) => noSlash(p).replace(/\/[^/]*$/, "");

function commonParent(folders) {
  const count = new Map();
  for (const f of folders) if (f) count.set(parentOf(f), (count.get(parentOf(f)) ?? 0) + 1);
  let best = null;
  for (const [p, n] of count) if (best === null || n > count.get(best)) best = p;
  return best || null;
}

export function projectsRoot(config, home, worldId) {
  const worlds = config?.worlds ?? [];
  const folders = (list) => list.flatMap((w) => w.projects.map((p) => p.folder));
  return commonParent(folders(worlds.filter((w) => w.id === worldId))) ?? commonParent(folders(worlds)) ?? noSlash(home);
}

export const folderFor = (name, root) => `${noSlash(root)}/${slugId(name) || "project"}`;

export function newProjectError(input, config) {
  if (!trim(input?.name)) return "new.error.project-name";
  const worlds = config?.worlds ?? [];
  if (input.worldNew ? !trim(input.worldName) : !worlds.some((w) => w.id === input.worldId)) {
    return input.worldNew ? "new.error.world-name" : "new.error.no-world";
  }
  const folder = noSlash(trim(input.folder));
  if (!folder.startsWith("/")) return "new.error.folder";
  const taken = worlds.some((w) => w.projects.some((p) => [p.folder, ...(p.repos ?? [])].some((f) => noSlash(f) === folder)));
  return taken ? "new.error.folder-taken" : null;
}

export function projectType({ made, repo, branches }) {
  if (made) return "code-work";
  if (!repo) return "no-git";
  return branches?.length ? "code-product" : "code-work";
}

export function addNewProject(raw, { worldId, worldNew, worldName, name, folder, type }) {
  let text = raw;
  let wid = worldId;
  if (worldNew) {
    wid = newWorldId(text, trim(worldName));
    text = addWorld(text, { id: wid, name: trim(worldName) });
  }
  const projectId = newProjectId(text, trim(name));
  text = addProject(text, wid, { id: projectId, name: trim(name), folder, type });
  return { raw: text, worldId: wid, projectId };
}
