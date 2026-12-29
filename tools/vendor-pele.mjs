import { readFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DIAGRAMS = ["flowchart", "sequence", "state", "class", "er", "gantt", "pie", "mindmap", "timeline", "gitGraph"];

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules", "pele");
const esm = join(pkg, "dist", "esm");
const out = join(root, "mods", "patchbay-chat", "vendor", "pele");
const IMPORT = /from\s*["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)|import\s*["'](\.[^"']+)["']/g;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function addWithItsImports(file, files) {
  if (files.has(file)) return;
  files.add(file);
  const source = readFileSync(join(esm, file), "utf8");
  for (const m of source.matchAll(IMPORT)) {
    addWithItsImports(relative(esm, resolve(dirname(join(esm, file)), m[1] ?? m[2] ?? m[3])).split("\\").join("/"), files);
  }
}

if (!existsSync(pkg)) fail("node_modules/pele is missing: run npm ci first");
const pinned = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies.pele;
const version = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
if (version !== pinned) fail(`node_modules has Pele ${version}, package.json pins ${pinned}: run npm ci`);

const files = new Set();
for (const entry of ["core.js", ...DIAGRAMS.map((d) => `diagrams/${d}.js`)]) addWithItsImports(entry, files);
const wanted = new Map([...files].sort().map((f) => [f, readFileSync(join(esm, f))]));
wanted.set("LICENSE", readFileSync(join(pkg, "LICENSE")));
wanted.set("VERSION", Buffer.from(`Pele ${version} (https://github.com/obsidianmd/pele), MIT: see LICENSE.\n`
  + `From npm pele@${version}, dist/esm: core.js and diagrams ${DIAGRAMS.join(", ")} with the chunks they import.\n`
  + "Copied by tools/vendor-pele.mjs; do not edit: change the pin in package.json and run npm run vendor:pele.\n"));

rmSync(out, { recursive: true, force: true });
for (const [f, bytes] of wanted) {
  mkdirSync(dirname(join(out, f)), { recursive: true });
  writeFileSync(join(out, f), bytes);
}
const kb = [...wanted.values()].reduce((n, b) => n + b.length, 0) >> 10;
console.log(`copied Pele ${version}: ${wanted.size} files, ${kb} KB, into ${relative(root, out)}`);
