import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
const { repoRoot, readLog, readRefs, readAuthors, commitDetail, fileDiff, cherryPick, localChanges, localFileDiff } = await import("../io/git-log.js");

const ID = "a".repeat(40), PARENT = "b".repeat(40);
const record = (id = ID) => `${id}\x1f${PARENT}\x1fAda\x1fa@b\x1f100\x1fHEAD -> main\x1fSubject\x1e`;
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const fail = (stderr = "failed") => ({ code: 1, stdout: "", stderr });
beforeEach(() => resetHost());

test("repo root uses an argument array and reports missing repos and exceptions", async () => {
  H.exec = () => ok("/repo\n");
  assert.equal((await repoRoot("/space here")).repo, "/repo");
  assert.deepEqual(H.execs[0], ["git", ["-C", "/space here", "rev-parse", "--show-toplevel"]]);
  H.exec = () => fail("not a repo");
  assert.equal((await repoRoot("/repo")).ok, false);
  H.exec = () => { throw new Error("timeout"); };
  assert.equal((await repoRoot("/repo")).error, "timeout");
  assert.equal((await repoRoot(null)).ok, false);
});

test("hash search resolves a commit independently of grep and puts it first once", async () => {
  H.exec = (_cmd, args) => {
    if (args[2] === "remote") return ok("upstream\n");
    if (args[2] === "rev-parse") return ok(`${ID}\n`);
    return ok(record());
  };
  const r = await readLog("/repo", { text: "aaaa" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.commits.map((c) => c.id), [ID]);
  assert.ok(H.execs.some(([, a]) => a.includes("aaaa^{commit}")));
  assert.ok(H.execs.some(([, a]) => a.includes("--grep=aaaa")));
});

test("refs include HEAD and current branch; author names are ranked by frequency", async () => {
  H.exec = (_cmd, a) => {
    if (a[2] === "symbolic-ref") return ok("main\n");
    if (a[2] === "rev-parse") return ok(`${ID}\n`);
    if (a[2] === "for-each-ref") return ok("refs/heads/main\x1f[ahead 1]\nrefs/remotes/upstream/main\x1f\n");
    return ok("Zoe\nAda\nZoe\n");
  };
  const r = await readRefs("/repo");
  assert.equal(r.head, ID);
  assert.equal(r.refs.local[0].current, true);
  assert.deepEqual((await readAuthors("/repo")).authors, ["Zoe", "Ada"]);
});

test("root commit detail uses the empty tree, preserves unicode and marks HEAD containment", async () => {
  H.exec = (_cmd, a) => {
    if (a[2] === "show") return ok(["", "Ada", "100", "Subject\n\nBody"].join("\0"));
    if (a[2] === "diff") return ok("A\0café.txt\0");
    if (a[2] === "branch") return ok("main\n");
    return ok();
  };
  const r = await commitDetail("/repo", ID);
  assert.equal(r.ok, true);
  assert.equal(r.parent, null);
  assert.equal(r.contained, true);
  assert.equal(r.detail.files.at(-1).path, "café.txt");
  assert.ok(H.execs.find(([, a]) => a[2] === "diff")[1].includes("4b825dc642cb6eb9a060e54bf8d69288fbee4904"));
});

test("renamed file diff limits paths after -- and disables external diff execution", async () => {
  H.exec = () => ok("Binary files a and b differ\n");
  const r = await fileDiff("/repo", ID, PARENT, "--new", "old name");
  assert.equal(r.binary, true);
  const a = H.execs[0][1];
  assert.deepEqual(a.slice(a.indexOf("--") + 1), ["old name", "--new"]);
  assert.ok(a.includes("--no-ext-diff") && a.includes("--no-textconv"));
});

test("cherry-pick returns git's failure; invalid commit ids never reach git", async () => {
  H.exec = () => fail("conflict");
  assert.equal((await cherryPick("/repo", ID)).error, "conflict");
  assert.equal(H.execs.length, 1);
  assert.equal((await cherryPick("/repo", "--abort")).ok, false);
  assert.equal((await commitDetail("/repo", "--all")).ok, false);
  assert.equal((await fileDiff("/repo", ID, "--bad", "a")).ok, false);
  assert.equal(H.execs.length, 1);
});

test("local changes map porcelain codes to file rows, marking untracked and rename old paths", async () => {
  H.exec = () => ok(" M mods/a.js\0?? new.txt\0A  staged.txt\0 D gone.txt\0R  new-name.txt\0old-name.txt\0");
  const r = await localChanges("/repo");
  assert.equal(r.ok, true);
  const files = r.files.filter((f) => f.kind !== "folder");
  assert.deepEqual(files, [
    { path: "mods/a.js", name: "a.js", depth: 2, change: "mod" },
    { path: "gone.txt", name: "gone.txt", depth: 1, change: "del" },
    { path: "new-name.txt", name: "new-name.txt", depth: 1, change: "ren", oldPath: "old-name.txt" },
    { path: "new.txt", name: "new.txt", depth: 1, change: "add", untracked: true },
    { path: "staged.txt", name: "staged.txt", depth: 1, change: "add" },
  ]);
  const [, a] = H.execs[0];
  assert.ok(a.includes("--no-optional-locks") && a.includes("core.fsmonitor=false") && a.includes("--porcelain=v1"));
});

test("local changes return git's failure and empty output gives only the root row", async () => {
  H.exec = () => fail("cannot read index");
  assert.equal((await localChanges("/repo")).ok, false);
  H.exec = () => ok("");
  assert.deepEqual((await localChanges("/repo")).files, [{ path: "", name: "repo", kind: "folder", depth: 0, count: 0 }]);
});

test("local file diff tracks HEAD and treats no-index exit 1 as a diff; no HEAD uses the empty tree", async () => {
  H.exec = (_cmd, a) => {
    if (a.includes("--no-index")) return { code: 1, stdout: "@@ -0,0 +1 @@\n+hello\n", stderr: "" };
    if (a[2] === "rev-parse") return ok(`${ID}\n`);
    return ok("@@ -1,1 +1,1 @@\n-old\n+new\n");
  };
  const untracked = await localFileDiff("/repo", "new.txt", true);
  assert.equal(untracked.ok, true);
  assert.deepEqual(untracked.hunks[0].lines, ["+hello"]);
  const tracked = await localFileDiff("/repo", "a.txt", false);
  assert.equal(tracked.ok, true);
  assert.ok(H.execs.filter(([, a]) => a[2] === "diff" && !a.includes("--no-index")).at(-1)[1].includes("HEAD"));
  H.exec = (_cmd, a) => (a[2] === "rev-parse" ? fail("no HEAD") : ok("@@ -0,0 +1 @@\n+root\n"));
  const empty = await localFileDiff("/repo", "a.txt", false);
  assert.equal(empty.ok, true);
  assert.ok(H.execs.filter(([, a]) => a[2] === "diff" && !a.includes("--no-index")).at(-1)[1].includes("4b825dc642cb6eb9a060e54bf8d69288fbee4904"));
});
