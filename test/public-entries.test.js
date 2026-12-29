import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ENTRY_FOLDERS } from "../tools/quality/lib/files.mjs";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const LISTS = ["public/tree/entries.json", "entries.json"].map((path) => join(REPO, path));
const ENTRIES = JSON.parse(readFileSync(LISTS.find((path) => existsSync(path)), "utf8"));

const filesOf = (dir) => readdirSync(dir, { recursive: true })
  .filter((path) => !/^test(\/|$)|\.d\.ts$|jsconfig\.json$|\.DS_Store$/.test(path) && statSync(join(dir, path)).isFile()).sort();

test("every folder the gate passes over as a gallery entry is one the build makes", () => {
  assert.deepEqual(Object.keys(ENTRIES).sort(), [...ENTRY_FOLDERS].sort());
});

test("a gallery entry holds its mods word for word, so the gate that skips it loses nothing", () => {
  for (const entry of ENTRY_FOLDERS.filter((folder) => existsSync(join(REPO, folder, "mods")))) {
    for (const mod of readdirSync(join(REPO, entry, "mods"))) {
      const source = join(REPO, "mods", mod), copy = join(REPO, entry, "mods", mod);
      assert.deepEqual(filesOf(copy), filesOf(source), `${entry}/mods/${mod}: run node tools/public/entries.mjs`);
      for (const path of filesOf(source)) {
        assert.ok(readFileSync(join(copy, path)).equals(readFileSync(join(source, path))), `${entry}/mods/${mod}/${path} differs`);
      }
    }
  }
});
