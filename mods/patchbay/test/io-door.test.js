import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IO = join(ROOT, "io");

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "test" || e.name === "node_modules" ? [] : sources(path);
    return e.name.endsWith(".js") ? [path] : [];
  });
}
const FILES = sources(ROOT);
const rel = (path) => relative(ROOT, path).split(sep).join("/");
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const importSpecifiers = (text) => [...text.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1] ?? m[2]);
const inIo = (file, spec) => spec.startsWith(".") && resolve(dirname(file), spec).startsWith(`${IO}${sep}`);

test("only io.js and io/ import a file under io/, which the ESLint ban on the exact ../io.js would let through", () => {
  assert.ok(FILES.some((f) => f.startsWith(`${IO}${sep}`)), "io/ has modules");
  const allowed = (f) => f === join(ROOT, "io.js") || f.startsWith(`${IO}${sep}`);
  const reaching = FILES.filter((f) => !allowed(f))
    .flatMap((f) => importSpecifiers(readFileSync(f, "utf8")).filter((s) => inIo(f, s)).map((s) => `${rel(f)}: ${s}`));
  assert.deepEqual(reaching, []);
});

test("config.json's once-per-run .bak flag (backedUp) is declared in one io module only", () => {
  const io = [join(ROOT, "io.js"), ...FILES.filter((f) => f.startsWith(`${IO}${sep}`))];
  const hits = io.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\blet\s+backedUp\b/g)].map(() => rel(f)));
  assert.deepEqual(hits, ["io/config.js"]);
});

test("io.js only re-exports", () => {
  const body = stripComments(readFileSync(join(ROOT, "io.js"), "utf8"));
  const rest = body.replace(/export\s*\{[^}]*\}\s*from\s*"\.\/io\/[a-z-]+\.js";/g, "").trim();
  assert.equal(rest, "");
  assert.ok(/export\s*\{/.test(body), "io.js re-exports something");
});
