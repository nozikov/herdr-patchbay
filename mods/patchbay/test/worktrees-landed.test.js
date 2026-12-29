import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect, removePlan, branchState, lossesOf, metaOf, groupRows, factsOf } from "../lib/worktrees.js";
import { landedIn, landedArgs } from "../lib/worktree-landed.js";
import { fakeGit, R, WT, REPO as R_REPO } from "./worktree-fake-git.mjs";

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Sample", GIT_AUTHOR_EMAIL: "sample@example.invalid", GIT_COMMITTER_NAME: "Sample", GIT_COMMITTER_EMAIL: "sample@example.invalid" };
const ROOTS = [];
after(() => { for (const root of ROOTS) rmSync(root, { recursive: true, force: true }); });

const sh = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const realGit = (args) => new Promise((resolve) => {
  execFile("git", args, { env: ENV, encoding: "utf8" }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, stdout, stderr }));
});
const LINES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const text = (changes = {}) => `${LINES.map((line, i) => changes[i] ?? line).join("\n")}\n`;

function commit(dir, file, content, message) {
  writeFileSync(join(dir, file), content);
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", message);
}

function sandbox({ remote = true } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pb-landed-")));
  ROOTS.push(root);
  const repo = join(root, "repo"), wt = join(root, "wt");
  sh(root, "init", "-q", "-b", "main", repo);
  commit(repo, "f.txt", text(), "base");
  if (remote) {
    sh(root, "init", "-q", "--bare", "-b", "main", join(root, "origin.git"));
    sh(repo, "remote", "add", "origin", join(root, "origin.git"));
    sh(repo, "push", "-q", "-u", "origin", "main");
    sh(repo, "remote", "set-head", "origin", "main");
  }
  sh(repo, "worktree", "add", "-q", "-b", "feat", wt);
  return { root, repo, wt, remote };
}

function twoCommits(box) {
  commit(box.wt, "f.txt", text({ 1: "TWO" }), "first");
  commit(box.wt, "g.txt", "new file\n", "second");
  if (box.remote) sh(box.wt, "push", "-q", "origin", "feat");
}

function publish(box) {
  if (!box.remote) return;
  sh(box.repo, "push", "-q", "origin", "main");
  sh(box.repo, "push", "-q", "origin", "--delete", "feat");
}

function squashMerge(box) {
  sh(box.repo, "merge", "-q", "--squash", "feat");
  sh(box.repo, "commit", "-q", "-m", "feat (squash)");
  publish(box);
}

function mainMovesOn(box, changes, message = "later") {
  commit(box.repo, "f.txt", text(changes), message);
  if (box.remote) sh(box.repo, "push", "-q", "origin", "main");
}

function squashOnServer(box) {
  const hub = join(box.root, "hub");
  sh(box.root, "clone", "-q", join(box.root, "origin.git"), hub);
  sh(hub, "merge", "-q", "--squash", "origin/feat");
  sh(hub, "commit", "-q", "-m", "feat (#1)");
  commit(hub, "later.txt", "later work\n", "later");
  sh(hub, "push", "-q", "origin", "main");
  sh(hub, "push", "-q", "origin", "--delete", "feat");
}

const FRESH = { fresh: true };
const fetches = (calls) => calls.filter((a) => a.includes("fetch"));
const kinds = (info) => info.facts.map((f) => f.kind);
const stepsOf = (info) => removePlan(info, { branch: branchState(info) }).steps?.map((s) => s.slice(2, 4).join(" "));

test("a branch merged by squash, its remote branch deleted: no commit of it is in the base or on a remote, yet nothing is lost, so it goes with its branch", async () => {
  const box = sandbox();
  twoCommits(box);
  const before = await inspect(box.wt, realGit);
  assert.deepEqual(kinds(before), ["clean", "pushed", "unmerged"], "pushed, not merged yet");
  squashMerge(box);
  assert.equal(sh(box.wt, "rev-list", "--count", "HEAD", "--not", "--remotes").trim(), "2", "the old checks see two commits that are nowhere");
  const info = await inspect(box.wt, realGit);
  assert.deepEqual(info.facts, [{ kind: "clean" }, { kind: "landed", into: "main" }]);
  assert.deepEqual([lossesOf(info.facts).length, info.only], [0, 0]);
  assert.deepEqual(stepsOf(info), ["worktree remove", "branch -D"]);
  assert.deepEqual(metaOf(info.facts), [{ key: "wt.meta.merged", params: { into: "main" } }]);
  assert.deepEqual(groupRows([{ id: "w0", info }]).map((g) => g.rows.length), [1, 0, 0], "the Worktrees list shows it among the clean ones");
});

test("a pull request squashed on the server, with later commits in the base: the local copy of the base is stale, so closing fetches the base before it calls the branch not merged", async () => {
  const box = sandbox();
  twoCommits(box);
  squashOnServer(box);
  assert.deepEqual(kinds(await inspect(box.wt, realGit)), ["clean", "pushed", "unmerged"], "the list asks no server and sees the stale base");
  const info = await inspect(box.wt, realGit, undefined, FRESH);
  assert.deepEqual(info.facts, [{ kind: "clean" }, { kind: "landed", into: "main" }]);
  assert.deepEqual(stepsOf(info), ["worktree remove", "branch -D"]);
});

test("a pull request merged on the server with a merge commit is found after the same fetch", async () => {
  const box = sandbox();
  twoCommits(box);
  const hub = join(box.root, "hub");
  sh(box.root, "clone", "-q", join(box.root, "origin.git"), hub);
  sh(hub, "merge", "-q", "--no-ff", "-m", "merge feat", "origin/feat");
  sh(hub, "push", "-q", "origin", "main");
  assert.deepEqual(kinds(await inspect(box.wt, realGit, undefined, FRESH)), ["clean", "pushed", "merged"]);
});

test("the fetch proves nothing by itself: a branch the server never merged, work committed after the squash and a server that does not answer still have something to lose", async () => {
  const open = sandbox();
  twoCommits(open);
  assert.deepEqual(kinds(await inspect(open.wt, realGit, undefined, FRESH)), ["clean", "pushed", "unmerged"]);
  const more = sandbox();
  twoCommits(more);
  squashOnServer(more);
  commit(more.wt, "h.txt", "after the merge\n", "third");
  assert.deepEqual(kinds(await inspect(more.wt, realGit, undefined, FRESH)), ["clean", "unpushed", "unmerged"]);
  const offline = sandbox();
  twoCommits(offline);
  squashOnServer(offline);
  rmSync(join(offline.root, "origin.git"), { recursive: true, force: true });
  assert.deepEqual(kinds(await inspect(offline.wt, realGit, undefined, FRESH)), ["clean", "pushed", "unmerged"]);
});

test("the base is fetched only at a close, only for a branch nothing local proves merged, once, and only when the base is a remote ref", async () => {
  const unmerged = { "merge-base --is-ancestor": () => R(1) };
  const listed = fakeGit(unmerged);
  await inspect(WT, listed.git);
  assert.equal(fetches(listed.calls).length, 0, "the Worktrees list never asks the server");
  const merged = fakeGit();
  await inspect(WT, merged.git, undefined, FRESH);
  assert.equal(fetches(merged.calls).length, 0, "merged by ancestry: no fetch");
  const closing = fakeGit(unmerged);
  await inspect(WT, closing.git, undefined, FRESH);
  assert.deepEqual(fetches(closing.calls), [["-C", R_REPO, "fetch", "--quiet", "--no-tags", "origin", "develop"]]);
  const local = fakeGit({ ...unmerged, "symbolic-ref refs/remotes/origin/HEAD": () => R(1) });
  await inspect(WT, local.git, undefined, FRESH);
  assert.equal(fetches(local.calls).length, 0, "a local base is not something a fetch moves");
});

test("a squash-merged branch stays saved when the base later rewrites the same lines (merging it would conflict; the squash commit itself is found in the base)", async () => {
  const box = sandbox();
  twoCommits(box);
  squashMerge(box);
  mainMovesOn(box, { 1: "two again" });
  const call = (args) => realGit(args);
  assert.equal((await call(landedArgs.mergedTree(box.wt, "origin/main"))).code, 1, "the merge conflicts");
  const info = await inspect(box.wt, realGit);
  assert.deepEqual(kinds(info), ["clean", "landed"]);
});

test("a branch merged by rebase (other hashes), its remote branch deleted, is saved; also after the base rewrote the same lines", async () => {
  const box = sandbox();
  twoCommits(box);
  mainMovesOn(box, { 8: "NINE" }, "main went ahead");
  sh(box.repo, "cherry-pick", "feat~1", "feat");
  publish(box);
  assert.equal((await realGit(["-C", box.wt, "merge-base", "--is-ancestor", "HEAD", "origin/main"])).code, 1, "the branch's own commits are not in the base");
  assert.deepEqual(kinds(await inspect(box.wt, realGit)), ["clean", "landed"]);
  mainMovesOn(box, { 1: "two again", 8: "NINE" });
  assert.equal((await realGit(landedArgs.mergedTree(box.wt, "origin/main"))).code, 1, "the merge conflicts");
  assert.deepEqual(kinds(await inspect(box.wt, realGit)), ["clean", "landed"], "every commit has its twin in the base");
});

test("a branch merged in part (one commit of two is in the base) still has something to lose", async () => {
  const box = sandbox();
  twoCommits(box);
  mainMovesOn(box, { 8: "NINE" }, "main went ahead");
  sh(box.repo, "cherry-pick", "feat~1");
  publish(box);
  const info = await inspect(box.wt, realGit);
  assert.deepEqual(info.facts, [{ kind: "clean" }, { kind: "unpushed", n: 2 }, { kind: "unmerged", into: "main" }]);
  assert.equal(removePlan(info).reason, "changed");
  assert.equal(branchState(info).locked, true, "the branch stays");
});

test("work committed after the squash merge is not in the base: something to lose", async () => {
  const box = sandbox();
  twoCommits(box);
  squashMerge(box);
  commit(box.wt, "h.txt", "after the merge\n", "third");
  const info = await inspect(box.wt, realGit);
  assert.deepEqual(kinds(info), ["clean", "unpushed", "unmerged"]);
  assert.equal(removePlan(info).reason, "changed");
});

test("uncommitted files in a squash-merged worktree are still a loss", async () => {
  const box = sandbox();
  twoCommits(box);
  squashMerge(box);
  writeFileSync(join(box.wt, "draft.txt"), "not committed\n");
  const info = await inspect(box.wt, realGit);
  assert.deepEqual(info.facts, [{ kind: "dirty", n: 1 }, { kind: "landed", into: "main" }]);
  assert.equal(removePlan(info).reason, "changed");
});

test("a merge commit that carries work of its own is not covered by its picked neighbours: something to lose", async () => {
  const box = sandbox();
  commit(box.wt, "g.txt", "new file\n", "first");
  mainMovesOn(box, { 8: "NINE" }, "main went ahead");
  sh(box.wt, "merge", "-q", "--no-commit", "--no-ff", "main");
  writeFileSync(join(box.wt, "only-in-merge.txt"), "made while merging\n");
  sh(box.wt, "add", "-A");
  sh(box.wt, "commit", "-q", "-m", "merge main");
  sh(box.repo, "cherry-pick", "feat^1");
  sh(box.repo, "push", "-q", "origin", "main");
  assert.equal(sh(box.wt, "cherry", "origin/main", "HEAD").trim().startsWith("- "), true, "git cherry alone would call it picked");
  assert.equal(await landedIn(box.wt, "origin/main", realGit), false);
  assert.deepEqual(kinds(await inspect(box.wt, realGit)), ["clean", "unpushed", "unmerged"]);
});

test("a repo with no remote: squashed into the local base is saved, and there is no push fact", async () => {
  const box = sandbox({ remote: false });
  twoCommits(box);
  squashMerge(box);
  const info = await inspect(box.wt, realGit);
  assert.deepEqual(info.facts, [{ kind: "clean" }, { kind: "landed", into: "main" }]);
  assert.deepEqual(stepsOf(info), ["worktree remove", "branch -D"]);
});

test("a local base (origin has no HEAD): squashed into a base that is itself not pushed is on no server, so the commits still count as not sent; once the base is pushed nothing is lost", async () => {
  const box = sandbox();
  sh(box.repo, "remote", "set-head", "origin", "--delete");
  commit(box.wt, "f.txt", text({ 1: "TWO" }), "first");
  sh(box.repo, "merge", "-q", "--squash", "feat");
  sh(box.repo, "commit", "-q", "-m", "feat (squash)");
  const local = await inspect(box.wt, realGit);
  assert.deepEqual(local.base, { name: "main", ref: "main" });
  assert.deepEqual(local.facts, [{ kind: "clean" }, { kind: "unpushed", n: 1 }, { kind: "landed", into: "main" }]);
  assert.equal(removePlan(local).reason, "changed");
  sh(box.repo, "push", "-q", "origin", "main");
  assert.deepEqual(kinds(await inspect(box.wt, realGit)), ["clean", "landed"]);
});

test("the content checks run only for a branch that is not merged, and after the plain ones", async () => {
  const merged = fakeGit();
  await inspect(WT, merged.git);
  const extra = (calls) => calls.filter((a) => ["merge-tree", "commit-tree", "--cherry-pick"].some((w) => a.includes(w)));
  assert.equal(extra(merged.calls).length, 0, "merged by ancestry: nothing more is asked");
  const unmerged = fakeGit({ "merge-base --is-ancestor": () => R(1) });
  await inspect(WT, unmerged.git);
  assert.ok(extra(unmerged.calls).length > 0);
});

test("a content check git could not answer proves nothing: an error, a throw, a timeout or junk leaves the branch not merged", async () => {
  const tree = "a".repeat(40);
  const unmerged = { "merge-base --is-ancestor": () => R(1), "rev-list HEAD": () => R(0, "2\n") };
  const answers = [
    {},
    { "merge-tree HEAD": () => { throw new Error("timeout"); } },
    { "merge-tree origin/develop": () => R(0, "not a hash\n"), "rev-parse origin/develop^{tree}": () => R(0, "not a hash\n") },
    { "merge-tree origin/develop": () => R(0, ""), "rev-parse origin/develop^{tree}": () => R(0, "") },
    { "merge-tree origin/develop": () => R(1, `${tree}\n`), "rev-parse origin/develop^{tree}": () => R(0, `${tree}\n`) },
    { "rev-list origin/develop...HEAD": () => R(0, "") },
    { "rev-list origin/develop...HEAD": () => R(128, "0\n") },
  ];
  for (const over of answers) {
    const info = await inspect(WT, fakeGit({ ...unmerged, ...over }).git);
    assert.deepEqual(kinds(info), ["clean", "unpushed", "unmerged"], JSON.stringify(Object.keys(over)));
    assert.equal(removePlan(info).reason, "changed");
  }
  const same = await inspect(WT, fakeGit({ ...unmerged, "merge-tree origin/develop": () => R(0, `${tree}\n`), "rev-parse origin/develop^{tree}": () => R(0, `${tree}\n`) }).git);
  assert.deepEqual(kinds(same), ["clean", "landed"], "the fake answers are read: equal trees prove it");
});

test("factsOf: a landed mark counts only beside a plain not-merged answer and a known base", () => {
  const base = { name: "main", ref: "origin/main" };
  const raw = (merged) => ({ status: R(0), unpushed: R(0, "2\n"), merged, landed: { saved: true } });
  assert.deepEqual(factsOf(raw(R(1)), base).map((f) => f.kind), ["clean", "landed"]);
  assert.deepEqual(factsOf(raw(R(128)), base).map((f) => f.kind), ["clean", "unpushed", "unknown"]);
  assert.deepEqual(factsOf(raw(R(1)), null).map((f) => f.kind), ["clean", "unpushed", "unknown"]);
  assert.deepEqual(factsOf({ ...raw(R(1)), landed: { saved: false } }, base).map((f) => f.kind), ["clean", "unpushed", "landed"]);
});
