const under = (path, folder) => path.startsWith(`${folder}/`);
const parentOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

function nodesOf(paths) {
  const root = new Map();
  for (const p of paths) {
    let level = root, at = "";
    for (const name of p.split("/")) {
      at = at ? `${at}/${name}` : name;
      if (!level.has(name)) level.set(name, { name, path: at, kids: new Map() });
      level = level.get(name).kids;
    }
  }
  return root;
}

const folderFirst = (a, b) => (b.kids.size > 0) - (a.kids.size > 0) || a.name.localeCompare(b.name);

export function checkOf(path, checked) {
  if (checked.some((c) => c === path || under(path, c))) return true;
  return checked.some((c) => under(c, path)) ? "some" : false;
}

export function pathTree(paths, { open = {}, checked = [] } = {}) {
  const rows = [];
  const walk = (level, depth) => {
    for (const n of [...level.values()].sort(folderFirst)) {
      const folder = n.kids.size > 0;
      rows.push({ path: n.path, name: n.name, depth, folder, open: folder && Boolean(open[n.path]), check: checkOf(n.path, checked) });
      if (folder && open[n.path]) walk(n.kids, depth + 1);
    }
  };
  walk(nodesOf(paths), 0);
  return rows;
}

function childrenOf(folder, paths) {
  const kids = new Set();
  for (const p of paths) if (under(p, folder)) kids.add(`${folder}/${p.slice(folder.length + 1).split("/")[0]}`);
  return [...kids];
}

function splitAncestor(checked, ancestor, path, paths) {
  const out = checked.filter((c) => c !== ancestor);
  for (let at = path; at !== ancestor; at = parentOf(at)) {
    out.push(...childrenOf(parentOf(at), paths).filter((k) => k !== at));
  }
  return out;
}

export function togglePath(checked, path, on, paths) {
  if (on) return [...checked.filter((c) => c !== path && !under(c, path)), path];
  const ancestor = checked.find((c) => under(path, c));
  const rest = checked.filter((c) => c !== path && !under(c, path));
  return ancestor ? splitAncestor(rest, ancestor, path, paths) : rest;
}

export const pathsFromText = (text) => [...new Set((text ?? "").split("\n")
  .map((l) => l.trim().replace(/^\.\//, "").replace(/\/+$/, "")).filter(Boolean))];

export function pathsLabel(paths) {
  if (!paths?.length) return null;
  return paths.length === 1 ? paths[0] : `${paths[0]} +${paths.length - 1}`;
}
