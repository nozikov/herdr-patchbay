import { test } from "node:test";
import assert from "node:assert/strict";
import { namedPaths, namedFiles } from "../pictures.js";
import { withFiles, shortNames } from "../file-words.js";

const paths = (text) => namedPaths(text).map((p) => (p.line ? `${p.src}:${p.line}` : p.src));
const all = (text) => Object.fromEntries(namedPaths(text).map((p) => [p.src, { dir: p.src.endsWith("/") }]));
const pieces = (text, found = all(text), taken = []) => withFiles(text, namedPaths(text), found, new Set(taken)).map((s) => [s.text, s.files.map((f) => f.src)]);

test("a full path is found bare, in code, in a link and as a file address, with the line it points at", () => {
  assert.deepEqual(paths("See /w/a.xlsx, `/w/my table.csv` and [the plan](/w/plan%201.md). Also file:///w/b.pdf"), ["/w/a.xlsx", "/w/my table.csv", "/w/plan 1.md", "/w/b.pdf"]);
  assert.deepEqual(paths("`~/notes/a.txt` (/w/src/a.js:12) `/w/b.js:3:7` /w/c.js#L9"), ["~/notes/a.txt", "/w/src/a.js:12", "/w/b.js:3", "/w/c.js:9"]);
  assert.deepEqual(paths("[x](file:///w/a.pdf)"), ["/w/a.pdf"]);
});

test("short names, addresses, commands, options, globs and a bare top folder are no paths", () => {
  for (const text of ["src/a.js", "https://x.io/w/a.js", "`cat /w/a.js`", "/help", "/tmp", "and/or", "`/w/*.js`", "`/w/{a,b}`", "ssh://h/w/a", "1/2/3"]) assert.deepEqual(paths(text), [], text);
});

test("what stands in a code block is left alone: fenced, inside a list, unfinished or indented", () => {
  for (const text of ["```\n/w/a.js\n```", "- run\n  ```sh\n  /w/a.js\n  ```", "Now:\n```\n/w/a.js", "Now:\n\n    /w/a.js"]) assert.deepEqual(paths(text), [], text);
  assert.deepEqual(paths("```\n/w/a.js\n```\n/w/b.js"), ["/w/b.js"]);
});

test("a path alone on its line gives its place to the file, a path in a sentence leaves its short name", () => {
  assert.deepEqual(pieces("The table:\n`/w/a.xlsx`"), [["The table:", ["/w/a.xlsx"]]]);
  assert.deepEqual(pieces("All is in `/w/a.xlsx` and [the script](/w/b.py)."), [["All is in `a.xlsx` and the script.", ["/w/a.xlsx", "/w/b.py"]]]);
  assert.deepEqual(pieces("Fixed /w/src/a.js:12."), [["Fixed `a.js:12`.", ["/w/src/a.js"]]]);
});

test("the files stand under their own paragraph, and one named again is not shown again", () => {
  assert.deepEqual(pieces("One /w/a.js\n\nTwo\n\nThree /w/b.js and /w/a.js"), [["One `a.js`", ["/w/a.js"]], ["Two\n\nThree `b.js` and `a.js`", ["/w/b.js"]]]);
});

test("a list is never cut, so its numbers and nesting stay; its files follow it", () => {
  const text = "1. one /w/a.js\n\n2. two /w/b.js\n\n   more\n\nAfter";
  assert.deepEqual(pieces(text), [["1. one `a.js`\n\n2. two `b.js`\n\n   more", ["/w/a.js", "/w/b.js"]], ["After", []]]);
});

test("a list of nothing but files becomes the files", () => {
  assert.deepEqual(pieces("Changed:\n\n- `/w/a.js`\n- /w/b.js\n\nDone"), [["Changed:", []], ["", ["/w/a.js", "/w/b.js"]], ["Done", []]]);
});

test("a table keeps its rows whole", () => {
  assert.deepEqual(pieces("| file | what |\n|---|---|\n| /w/a.js | new |"), [["| file | what |\n|---|---|\n| `a.js` | new |", ["/w/a.js"]]]);
});

test("a path that is not there stays word for word, and so does an answer with none", () => {
  const text = "Call `/api/users` or /w/gone.js";
  assert.deepEqual(pieces(text, { "/api/users": null }), [[text, []]]);
});

test("a file already shown as a picture or a page gets its short name and no plate", () => {
  assert.deepEqual(pieces("See `/w/out/a.png`", { "/w/out/a.png": {} }, ["/w/out/a.png"]), [["See `a.png`", []]]);
  assert.deepEqual(pieces("See:\n`/w/out/a.png`", { "/w/out/a.png": {} }, ["/w/out/a.png"]), [["See:\n`a.png`", []]]);
});

test("two files of one name are told apart by their folders", () => {
  assert.deepEqual([...shortNames(["/w/a/index.js", "/w/b/index.js", "/w/c.js", "/w/docs/"]).values()], ["a/index.js", "b/index.js", "c.js", "docs"]);
});

test("an answer full of paths is read up to a limit, and a hostile one in no time", () => {
  assert.equal(namedPaths(Array.from({ length: 200 }, (_, i) => `/w/${i}.js`).join("\n")).filter((p) => p.src).length <= 60, true);
  const at = performance.now();
  for (const text of ["/a".repeat(30000), "`/a/".repeat(20000), "](/a/b".repeat(20000), "[".repeat(50000), "```\n".repeat(20000), "- /a/b\n".repeat(10000), " /".repeat(50000)]) { const p = namedPaths(text); withFiles(text, p, all(text), new Set()); namedFiles(text); }
  assert.ok(performance.now() - at < 3000, `${Math.round(performance.now() - at)} ms`);
});

test("a link whose words are the path itself is one name, not a link left half", () => {
  assert.deepEqual(pieces("See [`/w/a.js`](/w/a.js) and [/w/b.js](/w/b.js)"), [["See `a.js` and `b.js`", ["/w/a.js", "/w/b.js"]]]);
});

test("a file repeated alone on its line later keeps its name there, as its plate stands above", () => {
  assert.deepEqual(pieces("One /w/a.js\n\nAgain:\n/w/a.js"), [["One `a.js`", ["/w/a.js"]], ["Again:\n`a.js`", []]]);
});

test("the words before a list of nothing but files stay, with no empty line between; a list with other words is kept whole", () => {
  assert.deepEqual(pieces("Changed:\n- `/w/a.js`\n- /w/b.js"), [["Changed:", ["/w/a.js", "/w/b.js"]]]);
  assert.deepEqual(pieces("Changed:\n- /w/a.js\n- /w/b.js: new"), [["Changed:\n- `a.js`\n- `b.js`: new", ["/w/a.js", "/w/b.js"]]]);
});
