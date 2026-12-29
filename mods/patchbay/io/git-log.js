import { exec } from "herdr";
import { LOG_FORMAT, logArgs, looksLikeHash, parseLog, parseRefs, fileRows, parseDiff } from "../lib/git-log.js";

const INVALID_COMMIT = "Invalid commit";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const DIFF_FLAGS = ["-U3", "--no-color", "--no-ext-diff", "--no-textconv"];
const lines = (text) => text.trim().split("\n").filter(Boolean);
const validId = (id) => /^[a-f0-9]{40}$/i.test(id);

async function git(repo, args, timeout = 30000) {
  try {
    const r = await exec("git", ["-C", repo, ...args], { timeout });
    return { ok: r.code === 0, code: r.code, text: r.stdout ?? "", error: r.code === 0 ? null : (r.stderr || r.stdout || `git: ${r.code}`).trim() };
  } catch (e) { return { ok: false, code: null, text: "", error: String(e?.message ?? e) }; }
}

export async function repoRoot(dir) {
  if (!dir) return { ok: false, error: "" };
  const r = await git(dir, ["rev-parse", "--show-toplevel"]);
  return { ...r, repo: r.ok ? r.text.trim() : null };
}

export async function readLog(repo, f = {}) {
  const remotes = await git(repo, ["remote"]);
  const r = await git(repo, logArgs(f));
  if (!r.ok) return r;
  let commits = parseLog(r.text, lines(remotes.text));
  if (looksLikeHash(f.text)) {
    const resolved = await git(repo, ["rev-parse", "--verify", `${f.text}^{commit}`]);
    if (resolved.ok) {
      const one = await git(repo, ["log", "-1", `--format=${LOG_FORMAT}`, resolved.text.trim()]);
      const first = parseLog(one.text, lines(remotes.text));
      commits = [...first, ...commits.filter((c) => c.id !== first[0]?.id)];
    }
  }
  return { ok: true, commits };
}

export async function readRefs(repo) {
  const head = await git(repo, ["rev-parse", "--verify", "HEAD"]);
  const branch = await git(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const r = await git(repo, ["for-each-ref", "--format=%(refname)%1f%(upstream:track,nobracket)", "refs/heads", "refs/remotes", "refs/tags"]);
  return { ...r, head: head.text.trim(), refs: parseRefs(r.text, branch.text.trim()) };
}

export async function readAuthors(repo) {
  const r = await git(repo, ["log", "--all", "--max-count=2000", "--format=%an"]);
  const counts = new Map();
  for (const name of lines(r.text)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return { ...r, authors: [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name) };
}

export async function commitDetail(repo, id) {
  if (!validId(id)) return { ok: false, error: INVALID_COMMIT };
  const info = await git(repo, ["show", "-s", "--format=%P%x00%an%x00%at%x00%B", id]);
  if (!info.ok) return info;
  const [parents, author, at, ...message] = info.text.split("\0");
  const parent = parents.split(" ")[0] || null;
  const files = await git(repo, ["diff", "--name-status", "-z", "-M", parent ?? EMPTY_TREE, id]);
  const branches = await git(repo, ["branch", "--contains", id, "--format=%(refname:short)"]);
  const contained = await git(repo, ["merge-base", "--is-ancestor", id, "HEAD"]);
  const body = message.join("\0").trim();
  return { ok: files.ok, error: files.error, parent, contained: contained.ok,
    detail: { files: fileRows(files.text, repo.split("/").pop()), picked: null, subject: body.split("\n")[0], body,
      hash: id.slice(0, 8), author, at: Number(at) * 1000, branches: lines(branches.text).slice(0, 20) } };
}

export async function fileDiff(repo, id, parent, path, oldPath) {
  if (!validId(id) || (parent && !validId(parent))) return { ok: false, error: INVALID_COMMIT };
  const r = await git(repo, ["diff", ...DIFF_FLAGS, "-M", parent ?? EMPTY_TREE, id, "--", ...new Set([oldPath, path].filter(Boolean))]);
  return { ...r, ...parseDiff(r.text) };
}

export async function cherryPick(repo, id) {
  return validId(id) ? await git(repo, ["cherry-pick", id], 600000) : { ok: false, error: INVALID_COMMIT };
}

export async function readPaths(repo) {
  const r = await git(repo, ["ls-files", "-z"]);
  return { ...r, paths: [...new Set(r.text.split("\0").filter(Boolean))].sort() };
}

const porcelainChange = (code) => {
  if (code === "??" || code[0] === "A") return "A";
  if (code[0] === "D" || code[1] === "D") return "D";
  return "M";
};

function localStatus(text) {
  const fields = text.split("\0");
  const rows = [];
  const untracked = new Set();
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!field) continue;
    const code = field.slice(0, 2);
    const path = field.slice(3);
    if (code[0] === "R") {
      const oldPath = fields[++i];
      rows.push("R", oldPath, path);
    } else {
      rows.push(porcelainChange(code), path);
      if (code === "??") untracked.add(path);
    }
  }
  return { text: rows.join("\0"), untracked };
}

export async function localChanges(repo) {
  const r = await git(repo, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  if (!r.ok) return r;
  const { text, untracked } = localStatus(r.text);
  const files = fileRows(text, repo.split("/").pop());
  for (const f of files) if (untracked.has(f.path)) f.untracked = true;
  return { ok: true, files };
}

export async function localFileDiff(repo, path, untracked) {
  if (untracked) {
    const r = await git(repo, ["diff", "--no-index", "-U3", "--no-color", "--", "/dev/null", path]);
    if (r.code === 0 || r.code === 1) return { ok: true, ...parseDiff(r.text) };
    return { ok: false, error: r.error };
  }
  const head = await git(repo, ["rev-parse", "--verify", "HEAD"]);
  const base = head.ok ? "HEAD" : EMPTY_TREE;
  const r = await git(repo, ["diff", ...DIFF_FLAGS, base, "--", path]);
  if (!r.ok) return r;
  return { ...r, ...parseDiff(r.text) };
}
