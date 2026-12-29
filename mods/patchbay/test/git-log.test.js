import { test } from "node:test";
import assert from "node:assert/strict";
import { LOG_FORMAT, DATE_PRESETS, parseLog, logArgs, looksLikeHash, parseRefs, fileRows, parseDiff, diffBlocks } from "../lib/git-log.js";
import { splitRows } from "../lib/git-diff.js";

const H1 = "a1".repeat(20);
const H2 = "b2".repeat(20);
const H3 = "c3".repeat(20);
const rec = (id, parents, author, email, at, refs, subject) => [id, parents, author, email, at, refs, subject].join("\x1f");
const logText = (...records) => records.map((r) => `${r}\x1e`).join("\n");

test("LOG_FORMAT is the unit-separated record format and DATE_PRESETS the four date spans", () => {
  assert.equal(LOG_FORMAT, "%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e");
  assert.deepEqual([...DATE_PRESETS], ["day", "week", "month", "year"]);
});

test("parseLog: every field, ms time, short hash, merge flag and refs of every kind", () => {
  const text = logText(rec(H1, `${H2} ${H3}`, "Иван Иванов", "i@x.ru", "1700000000",
    "HEAD -> main, tag: v1, origin/main, origin/HEAD, feature", "Тема коммита"));
  assert.deepEqual(parseLog(text), [{ id: H1, hash: H1.slice(0, 8), parents: [H2, H3], author: "Иван Иванов",
    email: "i@x.ru", at: 1700000000000, subject: "Тема коммита", merge: true,
    refs: [{ kind: "head", name: "main" }, { kind: "tag", name: "v1" }, { kind: "remote", name: "origin/main" },
      { kind: "local", name: "feature" }] }]);
});

test("parseLog: a root commit has no parents, no refs and is not a merge", () => {
  const text = logText(rec(H2, "", "T", "t@t", "1600000000", "", "root"));
  assert.deepEqual(parseLog(text), [{ id: H2, hash: H2.slice(0, 8), parents: [], author: "T", email: "t@t",
    at: 1600000000000, subject: "root", merge: false, refs: [] }]);
});

test("parseLog: a single parent is not a merge; detached HEAD alone is a head ref named HEAD", () => {
  const text = logText(rec(H1, H2, "T", "t@t", "1600000000", "HEAD", "detached"));
  const [c] = parseLog(text);
  assert.equal(c.merge, false);
  assert.deepEqual(c.parents, [H2]);
  assert.deepEqual(c.refs, [{ kind: "head", name: "HEAD" }]);
});

test("parseLog: several records keep their order; empty output gives no commits", () => {
  const text = logText(rec(H1, H2, "A", "a@x", "2", "", "second"), rec(H2, "", "B", "b@x", "1", "", "first"));
  assert.deepEqual(parseLog(text).map((c) => c.subject), ["second", "first"]);
  assert.deepEqual(parseLog(""), []);
  assert.deepEqual(parseLog("\n"), []);
});

test("parseLog: the remotes list decides what is remote; its */HEAD is dropped, an unknown prefix is local", () => {
  const text = logText(rec(H1, "", "T", "t@t", "1", "upstream/main, origin/dev, upstream/HEAD", "s"));
  const [c] = parseLog(text, ["upstream"]);
  assert.deepEqual(c.refs, [{ kind: "remote", name: "upstream/main" }, { kind: "local", name: "origin/dev" }]);
});

test("parseLog: a malformed record without all fields is skipped", () => {
  const text = `${H1}\x1f\x1e\n${logText(rec(H2, "", "T", "t@t", "1", "", "ok"))}`;
  assert.deepEqual(parseLog(text).map((c) => c.id), [H2]);
});

test("logArgs: defaults are all refs, date order and 1000 commits", () => {
  assert.deepEqual(logArgs(), ["log", `--format=${LOG_FORMAT}`, "--max-count=1000", "--date-order",
    "--branches", "--remotes", "--tags", "HEAD"]);
  assert.deepEqual(logArgs({}), logArgs());
});

test("logArgs: a ref replaces the ref set; topo order and a limit are passed through", () => {
  assert.deepEqual(logArgs({ ref: "main", order: "topo", limit: 50 }),
    ["log", `--format=${LOG_FORMAT}`, "--max-count=50", "--topo-order", "main"]);
});

test("logArgs: an author is a literal — regex metacharacters are escaped", () => {
  const args = logArgs({ author: "a.b*c[d](e)f^g$h{i}j|k\\l?m+n" });
  assert.ok(args.includes("--author=a\\.b\\*c\\[d\\]\\(e\\)f\\^g\\$h\\{i\\}j\\|k\\\\l\\?m\\+n"));
});

test("logArgs: each date preset becomes its --since span", () => {
  const since = { day: "--since=1.days.ago", week: "--since=7.days.ago", month: "--since=30.days.ago", year: "--since=365.days.ago" };
  for (const preset of DATE_PRESETS) assert.ok(logArgs({ date: preset }).includes(since[preset]));
  assert.ok(!logArgs({ date: "hour" }).some((a) => a.startsWith("--since=")));
});

test("logArgs: text is a case-insensitive fixed-string grep unless regex or matchCase say otherwise", () => {
  const plain = logArgs({ text: "fix (bug)" });
  assert.deepEqual(plain.slice(plain.indexOf("--grep=fix (bug)")), ["--grep=fix (bug)", "--fixed-strings", "-i"]);
  const regex = logArgs({ text: "fix.*", regex: true });
  assert.deepEqual(regex.slice(regex.indexOf("--grep=fix.*")), ["--grep=fix.*", "-E", "-i"]);
  const exact = logArgs({ text: "Fix", matchCase: true });
  assert.deepEqual(exact.slice(exact.indexOf("--grep=Fix")), ["--grep=Fix", "--fixed-strings"]);
  assert.ok(!logArgs({ text: "" }).some((a) => a.startsWith("--grep=")));
});

test("logArgs: paths come last after --, and every filter combines", () => {
  assert.deepEqual(logArgs({ ref: "dev", author: "Тест", date: "week", text: "wip", regex: true, matchCase: true,
    order: "topo", limit: 10, paths: ["mods/patchbay", "a.txt"] }),
  ["log", `--format=${LOG_FORMAT}`, "--max-count=10", "--topo-order", "dev", "--author=Тест",
    "--since=7.days.ago", "--grep=wip", "-E", "--", "mods/patchbay", "a.txt"]);
});

test("looksLikeHash: 4 to 40 hex characters in either case, nothing else", () => {
  assert.equal(looksLikeHash("abcd"), true);
  assert.equal(looksLikeHash("ABCD1234"), true);
  assert.equal(looksLikeHash(H1), true);
  assert.equal(looksLikeHash("abc"), false);
  assert.equal(looksLikeHash(`${H1}a`), false);
  assert.equal(looksLikeHash("xyz1"), false);
  assert.equal(looksLikeHash(""), false);
  assert.equal(looksLikeHash(null), false);
  assert.equal(looksLikeHash(1234), false);
});

const refsText = [
  "refs/heads/feature\x1fahead 1",
  "refs/heads/main\x1fbehind 2",
  "refs/heads/zeta\x1fahead 1, behind 2",
  "refs/heads/alpha\x1fgone",
  "refs/remotes/origin/HEAD\x1f",
  "refs/remotes/origin/main\x1f",
  "refs/remotes/origin/dev\x1f",
  "refs/tags/v2\x1f",
  "refs/tags/v1\x1f",
].join("\n");

test("parseRefs: the current branch first, the rest by name, with ahead/behind marks", () => {
  assert.deepEqual(parseRefs(refsText, "main"), {
    local: [{ name: "main", current: true, ahead: "↓2" }, { name: "alpha", current: false, ahead: null },
      { name: "feature", current: false, ahead: "↑1" }, { name: "zeta", current: false, ahead: "↑1↓2" }],
    remote: ["origin/dev", "origin/main"],
    tags: ["v1", "v2"],
  });
});

test("parseRefs: no current branch (detached) leaves every local sorted by name", () => {
  const { local } = parseRefs(refsText, null);
  assert.deepEqual(local.map((b) => b.name), ["alpha", "feature", "main", "zeta"]);
  assert.ok(local.every((b) => !b.current));
});

test("parseRefs: empty output gives empty lists; a branch without a track line has no mark", () => {
  assert.deepEqual(parseRefs("", "main"), { local: [], remote: [], tags: [] });
  assert.deepEqual(parseRefs("refs/heads/solo\x1f", "solo").local, [{ name: "solo", current: true, ahead: null }]);
});

test("fileRows: root first, folders before files by name, a single-child folder chain merged", () => {
  const text = "M\0mods/patchbay/lib/git-log.js\0A\0mods/patchbay/test/git-log.test.js\0D\0old.txt\0R100\0src/a.js\0src/b.js\0";
  assert.deepEqual(fileRows(text, "repo"), [
    { path: "", name: "repo", kind: "folder", depth: 0, count: 4 },
    { path: "mods/patchbay", name: "mods/patchbay", kind: "folder", depth: 1, count: 2 },
    { path: "mods/patchbay/lib", name: "lib", kind: "folder", depth: 2, count: 1 },
    { path: "mods/patchbay/lib/git-log.js", name: "git-log.js", depth: 3, change: "mod" },
    { path: "mods/patchbay/test", name: "test", kind: "folder", depth: 2, count: 1 },
    { path: "mods/patchbay/test/git-log.test.js", name: "git-log.test.js", depth: 3, change: "add" },
    { path: "src", name: "src", kind: "folder", depth: 1, count: 1 },
    { path: "src/b.js", name: "b.js", depth: 2, change: "ren", oldPath: "src/a.js" },
    { path: "old.txt", name: "old.txt", depth: 1, change: "del" },
  ]);
});

test("fileRows: a folder with its own files is not merged with its single child folder", () => {
  const rows = fileRows("M\0a/x.txt\0M\0a/b/y.txt\0", "repo");
  assert.deepEqual(rows.map((r) => [r.name, r.depth]), [["repo", 0], ["a", 1], ["b", 2], ["y.txt", 3], ["x.txt", 2]]);
  assert.equal(rows[1].count, 2);
  assert.equal(rows[2].count, 1);
});

test("fileRows: a deep single-child chain collapses into one folder row", () => {
  const rows = fileRows("A\0a/b/c/file.txt\0", "repo");
  assert.deepEqual(rows, [
    { path: "", name: "repo", kind: "folder", depth: 0, count: 1 },
    { path: "a/b/c", name: "a/b/c", kind: "folder", depth: 1, count: 1 },
    { path: "a/b/c/file.txt", name: "file.txt", depth: 2, change: "add" },
  ]);
});

test("fileRows: unicode names, a copy as add, and empty output with just the root", () => {
  const rows = fileRows("M\0доки/файл.txt\0C75\0src/a.js\0src/c.js\0", "репо");
  assert.deepEqual(rows.map((r) => r.name), ["репо", "src", "c.js", "доки", "файл.txt"]);
  assert.deepEqual(rows[2], { path: "src/c.js", name: "c.js", depth: 2, change: "add", oldPath: "src/a.js" });
  assert.deepEqual(fileRows("", "repo"), [{ path: "", name: "repo", kind: "folder", depth: 0, count: 0 }]);
});

const diffText = [
  "diff --git a/f.txt b/f.txt",
  "index 1234567..89abcde 100644",
  "--- a/f.txt",
  "+++ b/f.txt",
  "@@ -1,3 +1,4 @@",
  " line1",
  "-old",
  "+new",
  "+extra",
  " line3",
  "@@ -10,2 +11,2 @@",
  " line10",
  "-x",
  "+y",
].join("\n");

test("parseDiff: hunks with starts, signed lines and the unchanged gap between them", () => {
  assert.deepEqual(parseDiff(diffText), { binary: false, hunks: [
    { oldStart: 1, newStart: 1, lines: [" line1", "-old", "+new", "+extra", " line3"], gapBefore: 0 },
    { oldStart: 10, newStart: 11, lines: [" line10", "-x", "+y"], gapBefore: 6 },
  ] });
});

test("parseDiff: a binary file has no hunks; empty output has none either", () => {
  assert.deepEqual(parseDiff("diff --git a/x b/x\nBinary files a/x and b/x differ"), { binary: true, hunks: [] });
  assert.deepEqual(parseDiff(""), { binary: false, hunks: [] });
});

test("parseDiff: no-newline markers are dropped and a hunk without counts starts at its line", () => {
  const text = "@@ -5 +5 @@\n-one\n\\ No newline at end of file\n+two\n\\ No newline at end of file";
  assert.deepEqual(parseDiff(text), { binary: false, hunks: [
    { oldStart: 5, newStart: 5, lines: ["-one", "+two"], gapBefore: 0 },
  ] });
});

test("parseDiff: header lines before the first hunk are not lines of a hunk", () => {
  const { hunks } = parseDiff("--- a/f\n+++ b/f\n@@ -1,1 +1,1 @@\n a");
  assert.deepEqual(hunks[0].lines, [" a"]);
});

test("diffBlocks: a gap block between hunks, rows exactly as splitRows draws them", () => {
  const { hunks } = parseDiff(diffText);
  assert.deepEqual(diffBlocks(hunks), [
    { rows: splitRows(hunks[0]) },
    { gap: 6 },
    { rows: splitRows(hunks[1]) },
  ]);
});

test("diffBlocks: no gap before the first hunk or when nothing is unchanged between them", () => {
  const joined = [{ oldStart: 1, newStart: 1, lines: [" a"], gapBefore: 9 },
    { oldStart: 4, newStart: 4, lines: [" b"], gapBefore: 0 }];
  assert.deepEqual(diffBlocks(joined), [{ rows: splitRows(joined[0]) }, { rows: splitRows(joined[1]) }]);
  assert.deepEqual(diffBlocks([]), []);
});