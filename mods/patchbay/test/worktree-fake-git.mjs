import { parsePorcelain } from "../lib/worktrees.js";

export const REPO = "/w/repo", WT = "/wt/repo/feat-x", WT2 = "/wt/repo/old";
export const PORCELAIN = [
  `worktree ${REPO}`, "HEAD 1111", "branch refs/heads/develop", "",
  `worktree ${WT}`, "HEAD 2222", "branch refs/heads/feat/x", "",
  `worktree ${WT2}`, "HEAD 3333", "detached", "",
  "worktree /wt/repo/locked", "HEAD 4444", "branch refs/heads/l", "locked because", "",
  "worktree /wt/repo/gone", "HEAD 5555", "branch refs/heads/g", "prunable gitdir file points to non-existent location", ""].join("\n");

export const R = (code, stdout = "") => ({ code, stdout, stderr: "" });
const LISTED = parsePorcelain(PORCELAIN).map((e) => e.path);

function toplevelOfCheckout(dir) {
  if (dir.startsWith(`${WT}/`)) return WT;
  return LISTED.includes(dir) ? dir : REPO;
}

const commandWords = (rest) => rest.filter((x) => !x.startsWith("--") || x === "--show-toplevel" || x === "--is-ancestor").slice(0, 2).join(" ");

export function fakeGit(over = {}) {
  const calls = [];
  const git = async (args) => {
    calls.push(args);
    const [, dir, ...rest] = args;
    const key = commandWords(rest);
    if (over[key]) return over[key](dir, args);
    if (key === "rev-parse --show-toplevel") return R(0, `${toplevelOfCheckout(dir)}\n`);
    if (key.startsWith("rev-parse")) return R(0, `${REPO}/.git\n`);
    if (key === "worktree list") return R(0, PORCELAIN);
    if (key === "symbolic-ref refs/remotes/origin/HEAD") return R(0, "origin/develop\n");
    if (key === "status") return R(0, "");
    if (key === "rev-list HEAD") return R(0, "0\n");
    if (key === "merge-base --is-ancestor") return R(0);
    if (key === "log -1") return R(0, "1700000000\n");
    if (key === "worktree remove" || key === "branch -D") return R(0);
    return R(1);
  };
  return { git, calls };
}

export const hostGit = (over = {}) => { const f = fakeGit(over); return (cmd, args) => (cmd === "git" ? f.git(args) : R(1)); };
