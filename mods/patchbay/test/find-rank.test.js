import { test } from "node:test";
import assert from "node:assert/strict";
import { inOrder, humps, fileScore, filePool, rankedFiles } from "../lib/find-rank.js";
import { fileRows, MAX_FILE_ROWS } from "../lib/find-files.js";
import { itemsOf } from "../lib/find.js";

const FOLDER = { dir: "/r", label: "r" };
const rowsOf = (paths, outside = new Set()) => fileRows(FOLDER, paths, outside, null);
const names = (entries) => entries.map((x) => x.r.title);

test("inOrder takes letters in order and stops once the word is matched", () => {
  assert.equal(inOrder("loancontroller.java", "loacon"), true);
  assert.equal(inOrder("pom.xml", "mop"), false);
  assert.equal(inOrder("ab", ""), true);
});

test("humps: «sescon» is SessionController's word starts, a mid-word run is not", () => {
  assert.equal(humps("SessionController.java", "sessioncontroller.java", "sescon"), true);
  assert.equal(humps("pom.xml", "pom.xml", "pomxml"), true);
  assert.equal(humps("HTTPServer.java", "httpserver.java", "httpser"), true);
  assert.equal(humps("my_file_name.rs", "my_file_name.rs", "mfn"), true);
  assert.equal(humps("xxloaconyy.txt", "xxloaconyy.txt", "loacon"), false);
});

test("file scores: name prefix 0, word starts 1, contained mid-word 2, letters in order 3", () => {
  const [prefix, hump, inside, loose] = rowsOf(["Loacon.java", "LoanController.java", "xxloaconyy.txt", "lxoxaxcxoxn.txt"]);
  assert.deepEqual([prefix, hump, inside, loose].map((r) => fileScore(r, ["loacon"])), [0, 1, 2, 3]);
});

test("an exact or prefix name beats 300 earlier letters-in-order hits, with the camel hump and the mid-word hit between", () => {
  const paths = [...Array.from({ length: 300 }, (_, i) => `deep/lxoxaxcxoxn${i}.txt`), "x/xxloaconyy.txt", "y/LoanController.java", "Loacon.java"];
  const top = names(rankedFiles(rowsOf(paths), ["loacon"], false, {}));
  assert.equal(top.length, MAX_FILE_ROWS);
  assert.deepEqual(top.slice(0, 4), ["Loacon.java", "LoanController.java", "xxloaconyy.txt", "lxoxaxcxoxn0.txt"]);
});

test("ties go to the shorter name, then the shorter path", () => {
  const top = names(rankedFiles(rowsOf(["a/b/c/Foo.js", "Foobar.js", "Foo.js"]), ["foo"], false, {}));
  assert.deepEqual(top, ["Foo.js", "Foo.js", "Foobar.js"]);
  const paths = rankedFiles(rowsOf(["a/b/c/Foo.js", "Foobar.js", "Foo.js"]), ["foo"], false, {}).map((x) => x.r.path);
  assert.deepEqual(paths, ["/r/Foo.js", "/r/a/b/c/Foo.js", "/r/Foobar.js"]);
});

test("a multi-word query needs every word in the name and ranks by its worst word", () => {
  const rows = rowsOf(["SessionController.java", "SessionView.java", "controllers/SessionsAll.java", "xsessionxcontroller.md"]);
  const top = rankedFiles(rows, ["session", "con"], false, {});
  assert.deepEqual(names(top), ["SessionController.java", "xsessionxcontroller.md"]);
  assert.deepEqual(top.map((x) => x.s), [1, 2]);
});

test("files outside git show only when wide", () => {
  const rows = rowsOf(["a.js", "ab.js"], new Set(["ab.js"]));
  assert.deepEqual(names(rankedFiles(rows, ["a"], false, {})), ["a.js"]);
  assert.deepEqual(names(rankedFiles(rows, ["a"], true, {})), ["a.js", "ab.js"]);
});

test("a growing query narrows from the last pool: on 100 000 files each next letter scans only what the last one matched", () => {
  const paths = Array.from({ length: 100000 }, (_, i) => (i % 100 === 0 ? `src/Alpha${i}.java` : `src/Other${i}.txt`));
  const rows = rowsOf(paths);
  const cache = {};
  filePool(rows, ["al"], false, cache);
  assert.equal(cache.scanned, 100000);
  const al = cache.pool.length;
  assert.ok(al < 2000);
  filePool(rows, ["alp"], false, cache);
  assert.equal(cache.scanned, al);
  filePool(rows, ["alp", "j"], false, cache);
  assert.ok(cache.scanned <= al);
  filePool(rows, ["al"], false, cache);
  assert.equal(cache.scanned, 100000);
  filePool(rows, ["al"], true, cache);
  assert.equal(cache.scanned, 100000);
});

test("the ranked files of one query are reused while only other kinds change", () => {
  const files = rowsOf(["Alpha.java"]);
  const cache = {};
  const first = rankedFiles(files, ["al"], false, cache);
  assert.equal(rankedFiles(files, ["al"], false, cache), first);
  assert.notEqual(rankedFiles(rowsOf(["Alpha.java"]), ["al"], false, cache), first);
});

test("«Всё» puts files after every other kind, the best file first among them, before the files cap", () => {
  const files = rowsOf([...Array.from({ length: 300 }, (_, i) => `d/lxoxaxcxoxn${i}.txt`), "Loacon.java"]);
  const byKind = { sessions: [{ id: "s", kind: "sessions", title: "about loacon" }], files, settings: [], tasks: [], ideas: [], history: [] };
  const rows = itemsOf(byKind, "all", "loacon", false, {});
  assert.deepEqual(rows.slice(0, 2).map((r) => r.title), ["about loacon", "Loacon.java"]);
  assert.equal(rows.filter((r) => r.kind === "files").length, MAX_FILE_ROWS);
});
