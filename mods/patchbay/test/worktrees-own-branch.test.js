import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect, removePlan, branchState, groupRows } from "../lib/worktrees.js";

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Sample", GIT_AUTHOR_EMAIL: "sample@example.invalid", GIT_COMMITTER_NAME: "Sample", GIT_COMMITTER_EMAIL: "sample@example.invalid" };
const ROOTS = [];
after(() => { for (const root of ROOTS) rmSync(root, { recursive: true, force: true }); });

const sh = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const realGit = (args) => new Promise((resolve) => {
  execFile("git", args, { env: ENV, encoding: "utf8" }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, stdout, stderr }));
});

function commit(dir, content, message, file = "f.txt") {
  writeFileSync(join(dir, file), content);
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", message);
}

function sentBranch() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pb-own-branch-")));
  ROOTS.push(root);
  const repo = join(root, "repo"), wt = join(root, "wt"), origin = join(root, "origin.git"), hub = join(root, "hub");
  sh(root, "init", "-q", "-b", "main", repo);
  commit(repo, "one\n", "base");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  sh(repo, "remote", "add", "origin", origin);
  sh(repo, "push", "-q", "-u", "origin", "main");
  sh(repo, "remote", "set-head", "origin", "main");
  sh(repo, "worktree", "add", "-q", "-b", "feat", wt);
  commit(wt, "two\n", "first");
  sh(wt, "push", "-q", "origin", "feat");
  sh(root, "clone", "-q", origin, hub);
  sh(hub, "checkout", "-q", "feat");
  return { repo, wt, hub };
}

function addedOnServer(box, content = "three\n") {
  commit(box.hub, content, "added in the pull request");
  sh(box.hub, "push", "-q", "origin", "feat");
}

function squashedOnServer(box, { from = "feat", deleted = false } = {}) {
  sh(box.hub, "checkout", "-q", "main");
  sh(box.hub, "merge", "-q", "--squash", from);
  sh(box.hub, "commit", "-q", "-m", "feat (#1)");
  sh(box.hub, "push", "-q", "origin", "main");
  if (deleted) sh(box.hub, "push", "-q", "origin", "--delete", "feat");
}

const closing = (box) => inspect(box.wt, realGit, undefined, { fresh: true });
const kinds = (info) => info.facts.map((f) => f.kind);
const refused = (info) => {
  assert.equal(removePlan(info).reason, "changed");
  assert.ok(kinds(info).includes("unmerged"), kinds(info).join());
};

test("a pull request that got another commit on the server and was squashed holds the session's work: closing fetches its branch and finds that whole branch in the base", async () => {
  const box = sentBranch();
  addedOnServer(box);
  squashedOnServer(box);
  const info = await closing(box);
  assert.deepEqual(info.facts, [{ kind: "clean" }, { kind: "landed", into: "main" }]);
  assert.deepEqual(removePlan(info, { branch: branchState(info) }).steps.map((s) => s.slice(2, 4).join(" ")), ["worktree remove", "branch -D"]);
  const listed = await inspect(box.wt, realGit);
  assert.deepEqual(groupRows([{ id: "w0", info: listed }]).map((g) => g.rows.length), [1, 0, 0], "the Worktrees list says the same");
});

test("the same after the base was merged into the pull request on the server, and after its branch was deleted there while this computer still has its last state", async () => {
  const box = sentBranch();
  sh(box.hub, "checkout", "-q", "main");
  commit(box.hub, "other\n", "other work", "other.txt");
  sh(box.hub, "push", "-q", "origin", "main");
  sh(box.hub, "checkout", "-q", "feat");
  sh(box.hub, "merge", "-q", "--no-edit", "main");
  addedOnServer(box);
  sh(box.repo, "fetch", "-q", "origin");
  squashedOnServer(box, { deleted: true });
  assert.deepEqual(kinds(await closing(box)), ["clean", "landed"]);
});

test("a server branch that is not in the base proves nothing, nor does one whose last commit came after the squash", async () => {
  const open = sentBranch();
  addedOnServer(open);
  refused(await closing(open));
  const late = sentBranch();
  addedOnServer(late);
  addedOnServer(late, "four\n");
  squashedOnServer(late, { from: "feat~1" });
  refused(await closing(late));
});

test("a server branch that took the work back and changes nothing is not proof that the work is in the base", async () => {
  const box = sentBranch();
  addedOnServer(box, "one\n");
  refused(await closing(box));
});

test("work the server does not have, committed after the push or left uncommitted, still refuses", async () => {
  const ahead = sentBranch();
  addedOnServer(ahead);
  squashedOnServer(ahead);
  commit(ahead.wt, "only here\n", "local", "local.txt");
  const info = await closing(ahead);
  refused(info);
  assert.equal(branchState(info).locked, true);
  const dirty = sentBranch();
  addedOnServer(dirty);
  squashedOnServer(dirty);
  writeFileSync(join(dirty.wt, "draft.txt"), "draft\n");
  const left = await closing(dirty);
  assert.deepEqual(kinds(left), ["dirty", "landed"]);
  assert.equal(removePlan(left).reason, "changed");
});

test("another branch in the upstream proves nothing, be it the base or a merged branch that holds the work", async () => {
  const box = sentBranch();
  sh(box.wt, "branch", "-q", "--set-upstream-to=origin/main");
  refused(await closing(box));
  addedOnServer(box);
  sh(box.hub, "push", "-q", "origin", "feat:other");
  squashedOnServer(box, { deleted: true });
  sh(box.repo, "fetch", "-q", "--prune", "origin");
  sh(box.wt, "branch", "-q", "--set-upstream-to=origin/other");
  refused(await closing(box));
});

test("a branch deleted on the server and forgotten here leaves nothing to prove it by: refused", async () => {
  const box = sentBranch();
  addedOnServer(box);
  squashedOnServer(box, { deleted: true });
  sh(box.repo, "fetch", "-q", "--prune", "origin");
  refused(await closing(box));
});

test("a detached worktree has no branch of its own on the server: refused", async () => {
  const box = sentBranch();
  addedOnServer(box);
  squashedOnServer(box);
  sh(box.wt, "checkout", "-q", "--detach");
  refused(await closing(box));
});
