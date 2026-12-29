const trim = (p) => (typeof p === "string" ? p.replace(/\/+$/, "") || "/" : null);
const base = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop() || String(p ?? "");
const dirname = (p) => { const s = trim(p); const i = s.lastIndexOf("/"); return i > 0 ? s.slice(0, i) : "/"; };

export function parsePorcelain(text) {
  const out = [];
  let cur = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: trim(line.slice(9)), head: null, branch: null, detached: false, bare: false, locked: false, prunable: false };
      out.push(cur);
    } else if (!cur) continue;
    else if (line.startsWith("HEAD ")) cur.head = line.slice(5).trim();
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, "");
    else if (line === "detached") cur.detached = true;
    else if (line === "bare") cur.bare = true;
    else if (line === "locked" || line.startsWith("locked ")) cur.locked = true;
    else if (line === "prunable" || line.startsWith("prunable ")) cur.prunable = true;
  }
  return out;
}

export function mainRepoOf(commonDir) {
  const d = trim(String(commonDir ?? "").trim());
  if (!d || !d.startsWith("/") || base(d) !== ".git") return null;
  return dirname(d);
}

const MAIN_NAMES = ["main", "master"];
const REMOTE = "refs/remotes/origin/", LOCAL = "refs/heads/";
const HIDDEN_CHANGES = 'git -C "$1" ls-files -v | awk \'/^[a-zS] /{f++} END{print NR, f+0}\'';

export const factArgs = {
  top: (path) => ["-C", path, "rev-parse", "--show-toplevel"],
  common: (path) => ["-C", path, "rev-parse", "--path-format=absolute", "--git-common-dir"],
  list: (repo) => ["-C", repo, "worktree", "list", "--porcelain"],
  status: (path) => ["-C", path, "--no-optional-locks", "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"],
  originHead: (path) => ["-C", path, "symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"],
  mains: (path, names) => ["-C", path, "for-each-ref", "--format=%(refname)", ...names.flatMap((name) => [REMOTE + name, LOCAL + name])],
  isIn: (path, ref) => ["-C", path, "merge-base", "--is-ancestor", "HEAD", ref],
  missing: (path, refs) => ["-C", path, "rev-list", "--count", "HEAD", "--not", ...refs],
  remove: (repo, path) => ["-C", repo, "worktree", "remove", path],
};
export const hiddenArgs = (path) => ["-c", HIDDEN_CHANGES, "patchbay-disk", path];

export const mainNamesFor = (originHead) => (originHead.startsWith(REMOTE) ? [originHead.slice(REMOTE.length)] : MAIN_NAMES);

export function mainOf(names, refs) {
  const name = names.find((one) => refs.includes(REMOTE + one)) ?? names.find((one) => refs.includes(LOCAL + one));
  return name ? { name, refs: [REMOTE + name, LOCAL + name].filter((ref) => refs.includes(ref)) } : null;
}
