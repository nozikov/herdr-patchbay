import { test } from "node:test";
import assert from "node:assert/strict";
import { pathTree, togglePath, checkOf, pathsFromText, pathsLabel } from "../lib/git-paths.js";

const PATHS = ["docs/a.md", "docs/b.md", "mods/x/ui/v.js", "mods/x/lib/l.js", "mods/y/m.js", "README.md"];

test("the tree shows folders first, then files, by name; a folder's contents only when it is open", () => {
  assert.deepEqual(pathTree(PATHS).map((r) => r.path), ["docs", "mods", "README.md"]);
  const open = pathTree(PATHS, { open: { mods: true, "mods/x": true } });
  assert.deepEqual(open.map((r) => [r.path, r.depth]), [["docs", 0], ["mods", 0], ["mods/x", 1], ["mods/x/lib", 2], ["mods/x/ui", 2], ["mods/y", 1], ["README.md", 0]]);
});

test("a checked folder checks everything under it; a folder with only some checked inside is half checked", () => {
  assert.equal(checkOf("mods/x/ui/v.js", ["mods/x"]), true);
  assert.equal(checkOf("mods", ["mods/x"]), "some");
  assert.equal(checkOf("docs", ["mods/x"]), false);
});

test("checking a folder replaces what was checked under it; unchecking a file inside a checked folder keeps its siblings checked", () => {
  assert.deepEqual(togglePath(["mods/x/ui"], "mods", true, PATHS), ["mods"]);
  assert.deepEqual(togglePath(["mods"], "mods/x/ui", false, PATHS).sort(), ["mods/x/lib", "mods/y"]);
  assert.deepEqual(togglePath(["docs/a.md"], "docs/a.md", false, PATHS), []);
});

test("typed paths: one per line, trimmed, without ./ and a trailing slash, each once", () => {
  assert.deepEqual(pathsFromText(" ./docs/ \n\nmods/x\ndocs"), ["docs", "mods/x"]);
});

test("the filter button shows the first path and how many more", () => {
  assert.equal(pathsLabel([]), null);
  assert.equal(pathsLabel(["docs"]), "docs");
  assert.equal(pathsLabel(["docs", "mods", "README.md"]), "docs +2");
});
