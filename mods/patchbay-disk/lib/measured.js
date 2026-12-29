import { baseName } from "./paths.js";

export const COORDINATOR_DEPTH = 3;

export function parseMeasured(text) {
  const kb = new Map(), at = new Map();
  for (const line of String(text ?? "").split("\n")) {
    const [, size, path] = line.match(/^(\d+)\t(.+)$/) ?? [];
    if (path) kb.set(path, Number(size));
    const [, seconds, folder] = line.match(/^@(\d+) (.+)$/) ?? [];
    if (folder) at.set(folder, Number(seconds) * 1000);
  }
  return { kb, at };
}

export function coordinatorRows(world, { kb, at }) {
  const folders = [...kb.keys()].filter((path) => path !== world.id);
  const parents = new Set(folders.map((path) => path.slice(0, path.lastIndexOf("/"))));
  const { group, title } = world;
  const rows = folders.filter((path) => !parents.has(path)).map((path) => ({ id: path, kind: "files", group, title, name: baseName(path), kb: kb.get(path), at: at.get(path) ?? null }));
  const loose = (kb.get(world.id) ?? 0) - rows.reduce((sum, row) => sum + row.kb, 0);
  return loose > 0 ? [...rows, { id: `${world.id}/`, kind: "files", group, title, name: null, kb: loose, at: null }] : rows;
}
