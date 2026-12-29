import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const HOST_FS = new Set(["readFile", "writeFile", "readdir", "exists", "unlink", "rmdir", "mkdir"]);
const NODE_SIDE = [/\/test\//, /\/bin\//, /\/vendor\//];
const IMPORTS_HOST_FS = /from\s+["']fs\/promises["']/;
const CALL = /\bfs\.([A-Za-z]+)\s*\(/g;
const MKDIR_OPTIONS = /\bfs\.mkdir\s*\([^;]*,\s*\{([^}]*)\}\s*\)/g;
const HOST_MKDIR_OPTIONS = new Set(["recursive"]);
const optionNames = (text) => text.split(",").map((part) => part.split(":")[0].trim()).filter(Boolean);

const filesUnder = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (name === "node_modules") return [];
  if (statSync(path).isDirectory()) return filesUnder(path);
  return path.endsWith(".js") ? [path] : [];
});

export const hostFsMisuse = (path, text) => {
  if (NODE_SIDE.some((re) => re.test(path)) || !IMPORTS_HOST_FS.test(text)) return [];
  const calls = [...text.matchAll(CALL)].map((m) => m[1]).filter((name) => !HOST_FS.has(name));
  const options = [...text.matchAll(MKDIR_OPTIONS)].flatMap((m) => optionNames(m[1])).filter((name) => !HOST_MKDIR_OPTIONS.has(name));
  return [...calls, ...options.map((name) => `mkdir ${name}`)].map((what) => `${path}: fs.${what}`);
};

test("mod code running in the app uses only the app's fs/promises functions", () => {
  const found = filesUnder("mods").flatMap((path) => hostFsMisuse(path, readFileSync(path, "utf8")));
  assert.deepEqual(found, []);
});

test("an unsupported fs call in a mod's io is caught, node-side code is not", () => {
  const text = 'import * as fs from "fs/promises";\nawait fs.stat(p);';
  assert.deepEqual(hostFsMisuse("mods/patchbay-ports/io/ports.js", text), ["mods/patchbay-ports/io/ports.js: fs.stat"]);
  assert.deepEqual(hostFsMisuse("mods/patchbay-ports/bin/probe", text), []);
  assert.deepEqual(hostFsMisuse("mods/patchbay/io/data.js", 'import * as fs from "fs/promises";\nfs.exists(p);'), []);
});

test("Herdr refuses mkdir with an option it does not know, such as mode, so mod code gives only recursive", () => {
  const text = (options) => `import * as fs from "fs/promises";\nawait fs.mkdir(dir, ${options});`;
  assert.deepEqual(hostFsMisuse("mods/patchbay/io/x.js", text("{ recursive: true, mode: 0o700 }")), ["mods/patchbay/io/x.js: fs.mkdir mode"]);
  assert.deepEqual(hostFsMisuse("mods/patchbay/io/x.js", text("{ recursive: true }")), []);
  assert.deepEqual(hostFsMisuse("mods/patchbay/io/x.js", text("{ recursive: true }").replace("dir,", "`${appHome()}/x`,")), []);
});
