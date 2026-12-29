import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const { addWorktree, gitInfo, isFolder, makeFolder } = await import("../io.js");

const ok = { code: 0, stdout: "", stderr: "" };
const fail = { code: 1, stdout: "", stderr: "" };
const out = (stdout) => ({ code: 0, stdout, stderr: "" });
const P = "/wt/r/feature/x";
const FF = ["git", ["-C", P, "merge", "--ff-only", "origin/feature/x"]];
const review = async (answers) => {
  resetHost({ exec: (cmd, args) => answers(cmd, args) ?? ok });
  const r = await addWorktree({ repo: "/r", path: P, branch: "feature/x", existing: true });
  return { r, execs: H.execs };
};
const behind = (cmd, args) => (args?.includes("merge") ? { code: 128, stdout: "", stderr: "fatal: Not possible to fast-forward, aborting." } : null);
const noWorktreeYet = (cmd) => (cmd === "test" ? fail : null);
const noReset = (execs) => !execs.some(([, a]) => a?.includes("reset"));
const there = (head, common, repoCommon = "/private/r/.git") => (cmd, args) => {
  if (cmd === "test") return ok;
  if (args?.includes("symbolic-ref")) return head == null ? { code: 128, stdout: "", stderr: "fatal: ref HEAD is not a symbolic ref" } : out(`${head}\n`);
  if (args?.includes("--git-common-dir")) {
    const answer = args[1] === "/r" ? repoCommon : common;
    return answer == null ? { code: 128, stdout: "", stderr: "fatal" } : out(`${answer}\n`);
  }
  return null;
};

test("a review of a local branch: fetched with an explicit refspec, so origin/<branch> exists whatever the clone's fetch refspec; then a plain worktree add and the fetched code", async () => {
  const { r, execs } = await review(noWorktreeYet);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(execs, [
    ["git", ["-C", "/r", "fetch", "origin", "+refs/heads/feature/x:refs/remotes/origin/feature/x"]],
    ["test", ["-e", `${P}/.git`]],
    ["git", ["-C", "/r", "rev-parse", "--verify", "--quiet", "refs/heads/feature/x"]],
    ["git", ["-C", "/r", "merge-base", "--is-ancestor", "feature/x", "origin/feature/x"]],
    ["git", ["-C", "/r", "worktree", "add", P, "feature/x"]],
    FF,
  ]);
});

test("a review with no local branch: a tracking one made from origin, with nothing to bring up", async () => {
  const { execs } = await review((cmd, args) => (cmd === "test" || args?.includes("--verify") ? fail : null));
  assert.deepEqual(execs.at(-1), ["git", ["-C", "/r", "worktree", "add", "--track", "-b", "feature/x", P, "origin/feature/x"]], "made from origin: nothing to bring up");
});

test("a review whose local branch diverged from (or is ahead of) the author's is refused before anything is made: the owner sorts it out", async () => {
  const { r, execs } = await review((cmd, args) => (cmd === "test" || args?.includes("merge-base") ? fail : null));
  assert.deepEqual(r, { ok: false, reason: "branch-diverged", branch: "feature/x", error: "", code: null });
  assert.ok(!execs.some(([, a]) => a?.includes("worktree") || a?.includes("merge") || a?.includes("reset")), "no worktree add, no merge, no reset");
});

test("a review whose fast-forward fails (a race, a force-push): the worktree is said to be behind and nothing is ever reset", async () => {
  const { r, execs } = await review((cmd, args) => (cmd === "test" ? fail : behind(cmd, args)));
  assert.deepEqual(r, { ok: false, reason: "wt-behind", path: P, error: "", code: null });
  assert.ok(noReset(execs));
});

test("a worktree already at the path is found by `test -e .git`, because a linked worktree's .git is a file", async () => {
  const { execs } = await review(there("feature/x", "/private/r/.git"));
  assert.deepEqual(execs[1], ["test", ["-e", `${P}/.git`]]);
});

test("a worktree already there is reused when git says it is on the branch and shares the repo's common git folder, compared absolute so /tmp and /private/tmp agree and a repo that is itself a linked worktree matches", async () => {
  const { r, execs } = await review(there("feature/x", "/private/r/.git/"));
  assert.deepEqual(r, { ok: true });
  assert.ok(!execs.some(([, a]) => a?.includes("worktree")), "no worktree add");
  assert.deepEqual(execs.find(([, a]) => a?.includes("symbolic-ref")), ["git", ["-C", P, "symbolic-ref", "--short", "HEAD"]]);
  assert.deepEqual(execs.filter(([, a]) => a?.includes("--git-common-dir")).map(([, a]) => a), [
    ["-C", P, "rev-parse", "--path-format=absolute", "--git-common-dir"],
    ["-C", "/r", "rev-parse", "--path-format=absolute", "--git-common-dir"],
  ]);
  assert.deepEqual(execs.at(-1), FF);
});

test("a reused worktree behind the author's branch (a force-push, a stale local branch) is said to be behind; nothing is reset", async () => {
  const { r, execs } = await review((cmd, args) => behind(cmd, args) ?? there("feature/x", "/private/r/.git")(cmd, args));
  assert.deepEqual(r, { ok: false, reason: "wt-behind", path: P, error: "", code: null });
  assert.ok(noReset(execs));
});

test("a worktree on another branch, detached or on a same-named tag (symbolic-ref says neither is the branch), of another repo, of a repo nested in the repo's folder, or one git cannot say about is not reused", async () => {
  const onMain = await review(there("main", "/private/r/.git"));
  assert.deepEqual(onMain.r, { ok: false, reason: "wt-other-branch", error: "", code: null });
  assert.ok(!onMain.execs.some(([, a]) => a?.includes("merge")));
  let r;
  ({ r } = await review(there(null, "/private/r/.git")));
  assert.equal(r.reason, "wt-other-branch", "a detached HEAD is not the branch");
  ({ r } = await review(there("feature/x", "/elsewhere/.git")));
  assert.deepEqual(r, { ok: false, reason: "wt-other-repo", error: "", code: null });
  ({ r } = await review(there("feature/x", "/private/r/sub/other/.git")));
  assert.equal(r.reason, "wt-other-repo", "a repo nested inside the repo's folder is another repo");
  ({ r } = await review(there("feature/x", null)));
  assert.equal(r.reason, "wt-other-repo", "git could not say: not reused");
  ({ r } = await review(there("feature/x", "/private/r/.git", null)));
  assert.equal(r.reason, "wt-other-repo", "nor when the repo's own answer fails");
});

test("git's own error comes back for the window's git line", async () => {
  let { r } = await review((cmd, args) => (args?.includes("fetch") ? { code: 128, stdout: "", stderr: "fatal: couldn't find remote ref feature/x\n" } : null));
  assert.deepEqual(r, { ok: false, error: "fatal: couldn't find remote ref feature/x", code: 128 });
  ({ r } = await review((cmd, args) => {
    if (cmd === "test") return fail;
    return args?.includes("worktree") ? { code: 128, stdout: "", stderr: "fatal: 'feature/x' is already checked out at '/r'" } : null;
  }));
  assert.equal(r.ok, false);
  assert.match(r.error, /already checked out/);
});

test("a new branch from a local one is one worktree add that tracks nothing", async () => {
  resetHost({ exec: () => ok });
  await addWorktree({ repo: "/r", path: "/wt/r/y", branch: "y", from: "main" });
  assert.deepEqual(H.execs, [["git", ["-C", "/r", "worktree", "add", "--no-track", "-b", "y", "/wt/r/y", "main"]]]);
});

test("a new branch from origin's is fetched first and tracks nothing: tracking origin/develop would push to develop's name and pull develop in", async () => {
  resetHost({ exec: () => ok });
  await addWorktree({ repo: "/r", path: "/wt/r/z", branch: "z", from: "origin/develop" });
  assert.deepEqual(H.execs, [
    ["git", ["-C", "/r", "fetch", "origin", "+refs/heads/develop:refs/remotes/origin/develop"]],
    ["git", ["-C", "/r", "worktree", "add", "--no-track", "-b", "z", "/wt/r/z", "origin/develop"]]]);
});

test("offline, a failed fetch of origin's branch is not a failure: the worktree is made from what is there", async () => {
  resetHost({ exec: (cmd, args) => (args?.includes("fetch") ? { code: 128, stdout: "", stderr: "offline" } : ok) });
  assert.deepEqual(await addWorktree({ repo: "/r", path: "/wt/r/z", branch: "z", from: "origin/develop" }), { ok: true });
});

test("every worktree git command gets ten minutes: a big repo takes a while to check out", async () => {
  const timeouts = [];
  resetHost({ exec: (cmd, args, options) => { timeouts.push(options?.timeout); return cmd === "test" ? fail : ok; } });
  await addWorktree({ repo: "/r", path: "/wt/r/z", branch: "z", from: "origin/develop" });
  await addWorktree({ repo: "/r", path: P, branch: "feature/x", existing: true });
  const slow = H.execs.map(([, a], i) => [a, timeouts[i]]).filter(([a]) => ["fetch", "worktree", "merge", "merge-base"].includes(a[2]));
  assert.ok(slow.length >= 5);
  assert.deepEqual(slow.map(([, t]) => t), slow.map(() => 600000));
});

test("isFolder asks `test -d`, because Herdr's fs/promises has no stat; a throw is no folder", async () => {
  resetHost({ exec: (cmd, args) => (cmd === "test" && args[1] === "/yes" ? ok : fail) });
  assert.equal(await isFolder("/yes"), true);
  assert.equal(await isFolder("/no"), false);
  assert.deepEqual(H.execs[0], ["test", ["-d", "/yes"]]);
  resetHost({ exec: () => { throw new Error("no exec"); } });
  assert.equal(await isFolder("/yes"), false);
});

test("makeFolder makes the folder with its parents and, asked to, runs git init in it; git's text is the error", async () => {
  const root = mkdtempSync(join(tmpdir(), "pb-io-git-"));
  try {
    const mkdir = (path) => ["mkdir", ["-p", "--", path]];
    resetHost({ exec: () => ok });
    assert.deepEqual(await makeFolder(join(root, "a", "b")), { ok: true });
    assert.deepEqual(H.execs, [mkdir(join(root, "a", "b"))]);
    resetHost({ exec: () => ok });
    assert.deepEqual(await makeFolder(join(root, "c"), { init: true }), { ok: true });
    assert.deepEqual(H.execs, [mkdir(join(root, "c")), ["git", ["-C", join(root, "c"), "init"]]]);
    resetHost({ exec: (cmd) => (cmd === "git" ? { code: 128, stdout: "", stderr: "fatal: no\n" } : ok) });
    assert.deepEqual(await makeFolder(join(root, "d"), { init: true }), { ok: false, error: "fatal: no" });
    resetHost({ exec: () => ({ code: 1, stdout: "", stderr: "mkdir: Not a directory\n" }) });
    assert.deepEqual(await makeFolder(join(root, "file", "x")), { ok: false, error: "mkdir: Not a directory" });
  } finally { rmSync(root, { recursive: true }); }
});

test("gitInfo: local branches, origin's without origin/ and without its HEAD entry, the branch origin/HEAD names, the current one; detached or no origin/HEAD is null; not a repo is null", async () => {
  const answers = (head, originHead) => (cmd, args) => {
    if (args.includes("branch")) return out("main\n feature/a \n\n");
    if (args.includes("for-each-ref")) return out("main\nHEAD\nrelease\n");
    if (args.includes("refs/remotes/origin/HEAD")) return originHead ? out(`${originHead}\n`) : fail;
    if (args.includes("symbolic-ref")) return head ? out(`${head}\n`) : fail;
    return fail;
  };
  resetHost({ exec: answers("feature/a", "origin/main") });
  assert.deepEqual(await gitInfo("/r"), { branches: ["main", "feature/a"], remotes: ["main", "release"], originHead: "main", current: "feature/a" });
  resetHost({ exec: answers(null, null) });
  assert.deepEqual(await gitInfo("/r"), { branches: ["main", "feature/a"], remotes: ["main", "release"], originHead: null, current: null });
  resetHost({ exec: () => fail });
  assert.equal(await gitInfo("/r"), null);
});
