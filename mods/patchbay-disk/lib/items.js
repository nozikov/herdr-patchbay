import { baseName, trimmed } from "./paths.js";

export const COPIES = "worktrees";
export const COORDINATORS = "coordinators";
const LIST = `find "$1/${COPIES}" -mindepth 2 -maxdepth 5 -name node_modules -prune -o -type d -exec test -e '{}/.git' ';' -print -prune
echo --
find "$1/${COPIES}" -mindepth 2 -maxdepth 2 -type d -not -empty
echo --
find "$1/${COORDINATORS}" -mindepth 1 -maxdepth 1 -type d
echo --
find "$1" -mindepth 1 -maxdepth 1 -type d`;

export const listArgs = (root) => ["-c", LIST, "patchbay-disk", root];

const isUnder = (path, folder) => path.startsWith(`${folder}/`);

function titlesOf(worlds) {
  const titles = new Map();
  for (const project of worlds.flatMap((world) => world.projects ?? [])) for (const root of project.worktreeRoots ?? []) titles.set(trimmed(root), project.name || project.id);
  return titles;
}

export function itemsOf(text, { root, worlds, worldNames }) {
  const [copies = [], folders = [], coordinators = [], tops = []] = text.split(/^--$/m).map((part) => part.split("\n").filter(Boolean));
  const titles = titlesOf(worlds);
  const inProject = (kind) => (path) => {
    const repo = `${root}/${COPIES}/${path.slice(root.length + COPIES.length + 2).split("/")[0]}`;
    const title = titles.get(repo) ?? baseName(repo);
    return { id: path, kind, group: `p:${title}`, title, name: baseName(path) };
  };
  const isCopyOrHoldsOne = (folder) => copies.some((copy) => copy === folder || isUnder(copy, folder) || isUnder(folder, copy));
  return [
    ...coordinators.map((path) => ({ id: path, kind: "world", group: `c:${path}`, title: worldNames[baseName(path)] ?? baseName(path), name: baseName(path) })),
    ...copies.map(inProject("copy")),
    ...folders.filter((folder) => !isCopyOrHoldsOne(folder)).map(inProject("folder")),
    ...tops.filter((path) => ![COPIES, COORDINATORS].includes(baseName(path))).map((path) => ({ id: path, kind: "rest", group: "rest", title: null, name: baseName(path) })),
  ];
}
