import { exec } from "herdr";

export async function isFolder(path) {
  try { return (await exec("test", ["-d", path])).code === 0; } catch { return false; }
}

const failed = (step, r) => ({ ok: false, error: (r.stderr || r.stdout || `${step}: ${r.code}`).trim() });

export async function makeFolder(path, { init } = {}) {
  try {
    const made = await exec("mkdir", ["-p", "--", path]);
    if (made.code !== 0) return failed("mkdir", made);
    if (!init) return { ok: true };
    const r = await exec("git", ["-C", path, "init"], { timeout: 60000 });
    return r.code === 0 ? { ok: true } : failed("git init", r);
  } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
}

const BIG_REPO_CHECKOUT_MS = 600000;
const SYMREF = "symbolic-ref";

export async function gitInfo(repo) {
  try {
    const names = (r) => r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
    const list = await exec("git", ["-C", repo, "branch", "--format=%(refname:short)"]);
    if (list.code !== 0) return null;
    const head = await exec("git", ["-C", repo, SYMREF, "--quiet", "--short", "HEAD"]);
    const remote = await exec("git", ["-C", repo, "for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin/"]);
    const oh = await exec("git", ["-C", repo, SYMREF, "--quiet", "--short", "refs/remotes/origin/HEAD"]);
    const ohName = oh.code === 0 ? oh.stdout.trim().replace(/^origin\//, "") : "";
    return { branches: names(list),
      remotes: remote.code === 0 ? names(remote).filter((n) => n !== "HEAD") : [],
      originHead: ohName || null,
      current: head.code === 0 ? head.stdout.trim() || null : null };
  } catch { return null; }
}

const gitIn = (repo) => async (args) => {
  const r = await exec("git", ["-C", repo, ...args], { timeout: BIG_REPO_CHECKOUT_MS });
  return r.code === 0 ? { ok: true } : { ok: false, error: (r.stderr || r.stdout).trim(), code: r.code };
};

export async function worktreeIsWhole(path, branch) {
  try {
    const head = await exec("git", ["-C", path, SYMREF, "--quiet", "--short", "HEAD"]);
    if (head.code !== 0 || head.stdout.trim() !== branch) return false;
    const changed = await exec("git", ["-C", path, "status", "--porcelain", "--untracked-files=no"], { timeout: BIG_REPO_CHECKOUT_MS });
    return changed.code === 0 && changed.stdout.trim() === "";
  } catch { return false; }
}

export async function addWorktree({ repo, path, branch, from, existing, local }) {
  const git = gitIn(repo);
  try {
    if (local) return await git(["worktree", "add", path, branch]);
    return existing ? await reviewWorktree(repo, { path, branch }, git) : await newWorktree(repo, { path, branch, from }, git);
  } catch (e) { return { ok: false, error: String(e?.message ?? e), code: null }; }
}

async function newWorktree(repo, { path, branch, from }, git) {
  const originBranch = /^origin\/(.+)$/.exec(from)?.[1];
  if (originBranch) await exec("git", ["-C", repo, "fetch", "origin", `+refs/heads/${originBranch}:refs/remotes/origin/${originBranch}`], { timeout: BIG_REPO_CHECKOUT_MS });
  return await git(["worktree", "add", "--no-track", "-b", branch, path, from]);
}

async function reviewWorktree(repo, { path, branch }, git) {
  const fetched = await git(["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
  if (!fetched.ok) return fetched;
  const placed = await placeReview(repo, { path, branch }, git);
  if (placed) return placed;
  const ff = await exec("git", ["-C", path, "merge", "--ff-only", `origin/${branch}`], { timeout: BIG_REPO_CHECKOUT_MS });
  return ff.code === 0 ? { ok: true } : { ok: false, reason: "wt-behind", path, error: "", code: null };
}

const hasGitEntry = async (path) => (await exec("test", ["-e", `${path}/.git`])).code === 0;

async function placeReview(repo, { path, branch }, git) {
  if (await hasGitEntry(path)) {
    const reason = await worktreeMismatch(repo, path, branch);
    return reason ? { ok: false, reason, error: "", code: null } : null;
  }
  const local = await exec("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { timeout: 10000 });
  if (local.code !== 0) return await git(["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`]);
  const behind = await exec("git", ["-C", repo, "merge-base", "--is-ancestor", branch, `origin/${branch}`], { timeout: BIG_REPO_CHECKOUT_MS });
  if (behind.code !== 0) return { ok: false, reason: "branch-diverged", branch, error: "", code: null };
  const added = await git(["worktree", "add", path, branch]);
  return added.ok ? null : added;
}

async function worktreeMismatch(repo, path, branch) {
  const head = await exec("git", ["-C", path, SYMREF, "--short", "HEAD"], { timeout: 10000 });
  if (head.code !== 0 || head.stdout.trim() !== branch) return "wt-other-branch";
  const commonOf = async (dir) => {
    const r = await exec("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], { timeout: 10000 });
    const out = r.code === 0 ? r.stdout.trim().replace(/\/+$/, "") : "";
    return out || null;
  };
  const mine = await commonOf(path);
  const theirs = mine ? await commonOf(repo) : null;
  return mine && theirs && mine === theirs ? null : "wt-other-repo";
}
