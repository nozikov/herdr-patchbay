import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, renameSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { H, resetHost } from "./stubs/ui.mjs";
const { repoRoot, readLog, readRefs, readAuthors, readPaths, commitDetail, fileDiff, cherryPick } = await import("../io/git-log.js");

const gitAt = (repo, args) => {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test("a temporary real repository supplies root detail, renames, diffs, hash search and cherry-pick", async () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "patchbay-git-log-")));
  try {
    gitAt(repo, ["init", "-b", "main"]);
    gitAt(repo, ["config", "user.name", "Ada"]);
    gitAt(repo, ["config", "user.email", "ada@example.test"]);
    writeFileSync(join(repo, "one.txt"), "hello\n");
    gitAt(repo, ["add", "one.txt"]); gitAt(repo, ["commit", "-m", "First"]);
    const first = gitAt(repo, ["rev-parse", "HEAD"]);
    renameSync(join(repo, "one.txt"), join(repo, "two.txt"));
    gitAt(repo, ["add", "-A"]); gitAt(repo, ["commit", "-m", "Rename"]);
    const second = gitAt(repo, ["rev-parse", "HEAD"]);
    resetHost();
    H.exec = (cmd, args) => {
      assert.equal(cmd, "git"); assert.equal(args[1], repo);
      const r = spawnSync(cmd, args, { encoding: "utf8" });
      return { code: r.status, stdout: r.stdout, stderr: r.stderr };
    };
    assert.equal((await repoRoot(repo)).repo, repo);
    assert.deepEqual((await readLog(repo)).commits.map((c) => c.id), [second, first]);
    assert.equal((await readLog(repo, { text: first.slice(0, 8) })).commits[0].id, first);
    assert.equal((await readRefs(repo)).refs.local[0].name, "main");
    assert.deepEqual((await readAuthors(repo)).authors, ["Ada"]);
    assert.deepEqual((await readPaths(repo)).paths, ["two.txt"]);
    const root = await commitDetail(repo, first);
    assert.equal(root.parent, null); assert.equal(root.detail.files.at(-1).change, "add");
    const rename = await commitDetail(repo, second);
    const file = rename.detail.files.at(-1);
    assert.equal(file.change, "ren"); assert.equal(file.oldPath, "one.txt");
    const diff = await fileDiff(repo, first, null, "one.txt");
    assert.equal(diff.hunks[0].lines.at(-1), "+hello");
    gitAt(repo, ["checkout", "-b", "topic", first]);
    assert.equal((await commitDetail(repo, second)).contained, false);
    assert.equal((await cherryPick(repo, second)).ok, true);
    assert.equal(gitAt(repo, ["show", "HEAD:two.txt"]), "hello");
  } finally { rmSync(repo, { recursive: true, force: true }); resetHost(); }
});
