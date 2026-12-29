import { test } from "node:test";
import assert from "node:assert/strict";
import { parseChanges, wholeFileAdded, rollbackText, changeAfter, targetRow } from "../lib/changes.js";

const DIFF = [
  "diff --git a/A.java b/A.java", "--- a/A.java", "+++ b/A.java",
  "@@ -22 +22 @@ class A {", "-    // Returns the user", "+    // Returns the user or fails with 404",
  "@@ -30,0 +31,2 @@", "+        user.setNote(reason);", "+        log(user);",
  "@@ -35,2 +36,0 @@", "-    // TODO: cache", "-    @Cacheable(\"latest\")",
].join("\n");

test("git diff -U0 hunks become changes as IDEA marks them: modified, added, deleted below the line before", () => {
  assert.deepEqual(parseChanges(DIFF), [
    { kind: "modified", line: 22, count: 1, old: ["    // Returns the user"] },
    { kind: "added", line: 31, count: 2, old: [] },
    { kind: "deleted", line: 37, count: 0, old: ["    // TODO: cache", "    @Cacheable(\"latest\")"] },
  ]);
  assert.deepEqual(parseChanges(""), []);
  assert.deepEqual(parseChanges(null), []);
});

test("a file git does not track yet is one added change over all its lines", () => {
  assert.deepEqual(wholeFileAdded("a\nb\nc"), [{ kind: "added", line: 1, count: 3, old: [], whole: true }]);
});

test("rolling back puts the last commit's lines back: a changed line, added lines dropped, deleted lines restored", () => {
  const text = ["l1", "new2", "l3", "add4", "add5", "l6"].join("\n");
  assert.equal(rollbackText(text, { kind: "modified", line: 2, count: 1, old: ["old2"] }), "l1\nold2\nl3\nadd4\nadd5\nl6");
  assert.equal(rollbackText(text, { kind: "added", line: 4, count: 2, old: [] }), "l1\nnew2\nl3\nl6");
  assert.equal(rollbackText(text, { kind: "deleted", line: 3, count: 0, old: ["gone"] }), "l1\nnew2\ngone\nl3\nadd4\nadd5\nl6");
});

test("next and previous change from a line, with no wrap past the ends", () => {
  const ch = [{ line: 10 }, { line: 20 }, { line: 30 }];
  assert.equal(changeAfter(ch, 15, 1), 1);
  assert.equal(changeAfter(ch, 15, -1), 0);
  assert.equal(changeAfter(ch, 30, 1), null);
  assert.equal(changeAfter(ch, 10, -1), null);
});

test("after centring, the asked line stands mid-screen, at its own row near the top, and lower near the end", () => {
  assert.equal(targetRow(200, 1000, 40), 19);
  assert.equal(targetRow(5, 1000, 40), 4);
  assert.equal(targetRow(998, 1000, 40), 37);
});

test("a removed line that starts with two dashes, as an SQL comment, is kept among the old lines", () => {
  const diff = ["diff --git a/m.sql b/m.sql", "--- a/m.sql", "+++ b/m.sql", "@@ -2 +2 @@", "--- keep me", "+select 2;"].join("\n");
  assert.deepEqual(parseChanges(diff), [{ kind: "modified", line: 2, count: 1, old: ["-- keep me"] }]);
});

test("a file the last commit has not, or the index has no more, is whole: there is nothing to roll one change back to", () => {
  const added = ["diff --git a/a b/a", "new file mode 100644", "--- /dev/null", "+++ b/a", "@@ -0,0 +1 @@", "+q"].join("\n");
  const removed = ["diff --git a/a b/a", "deleted file mode 100644", "--- a/a", "+++ /dev/null", "@@ -1 +0,0 @@", "-q"].join("\n");
  assert.deepEqual(parseChanges(added).map((c) => c.whole), [true]);
  assert.deepEqual(parseChanges(removed).map((c) => c.whole), [true]);
  assert.equal(parseChanges("@@ -0,0 +1 @@\n+first")[0].whole, undefined);
});

test("a link that points elsewhere has no roll back: its old line is a path, not the text of the file it leads to", () => {
  const link = ["diff --git a/l b/l", "index 1de5659..2f94675 120000", "--- a/l", "+++ b/l", "@@ -1 +1 @@", "-old.txt", "+new.txt"].join("\n");
  assert.deepEqual(parseChanges(link).map((c) => c.whole), [true]);
});
