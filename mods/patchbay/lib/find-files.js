import { projectForCwd } from "./config.js";
import { markOf } from "./world-mark.js";

export const MAX_FILES = 100000;
export const MAX_FILE_ROWS = 200;

const lastSegment = (path) => String(path).replace(/\/+$/, "").split("/").pop();
const dirOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);

function findProject(config, { projectId, cwd }) {
  const projects = (config?.worlds ?? []).flatMap((w) => w.projects.map((p) => ({ world: w, project: p })));
  const id = projectId ?? projectForCwd(config, cwd)?.projectId ?? null;
  return projects.find((x) => x.project.id === id) ?? null;
}

function worktreeOf(project, at) {
  if (typeof at !== "string") return null;
  return project.worktreeRoots.some((r) => at.startsWith(`${r}/`)) ? at : null;
}

export function fileScope(config, session) {
  const found = findProject(config, session ?? {});
  if (!found) return null;
  const { world, project } = found;
  const tree = worktreeOf(project, session?.dir ?? session?.cwd);
  const first = tree
    ? { dir: tree, label: `${lastSegment(project.folder ?? tree)} (${lastSegment(tree)})` }
    : project.folder && { dir: project.folder, label: lastSegment(project.folder) };
  const all = [first, ...project.repos.map((dir) => ({ dir, label: lastSegment(dir) }))].filter(Boolean);
  const folders = all.filter((f, i) => all.findIndex((g) => g.dir === f.dir) === i);
  return { projectId: project.id, name: project.name, ...markOf(world), folders };
}

export const scopeLabel = (scope) => (scope?.folders ?? []).map((f) => f.label).join(", ");

export function gitListArgs(dir, wide) {
  const base = ["-C", dir, "ls-files", "-z"];
  const lists = [base];
  if (wide) lists.push([...base, "--others", "--exclude-standard"], [...base, "--others", "--ignored", "--exclude-standard"]);
  return lists;
}

export const shortened = (path, home) => (home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path);

export function fileRows(folder, paths, outside, scope, home = "") {
  return paths.slice(0, MAX_FILES).map((path) => {
    const full = `${folder.dir}/${path}`;
    const title = baseOf(path);
    return { id: full, kind: "files", title, lower: title.toLowerCase(), dir: dirOf(path), meta: folder.label, ...markOf(scope), outside: outside.has(path),
      where: shortened(full, home), path: full };
  });
}
