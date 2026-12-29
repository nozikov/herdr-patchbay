import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const { default: Patchbay, mixIn } = await import("../main.js");
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const jsIn = (dir) => readdirSync(new URL(`${dir}/`, root)).filter((f) => f.endsWith(".js")).map((f) => `${dir}/${f}`);

test("mixIn puts methods on the prototype like class methods: non-enumerable, writable, configurable; a name twice throws", () => {
  class A { own() {} }
  mixIn(A, { x() { return 1; } }, { y() { return 2; } });
  const d = Object.getOwnPropertyDescriptor(A.prototype, "x");
  assert.equal(d.enumerable, false);
  assert.equal(d.writable, true);
  assert.equal(d.configurable, true);
  assert.equal(new A().y(), 2);
  assert.deepEqual(Object.keys(A.prototype), []);
  assert.throws(() => mixIn(A, { x() {} }), /mixIn: x twice/);
  assert.throws(() => mixIn(A, { own() {} }), /mixIn: own twice/);
  assert.throws(() => mixIn(A, { z() {} }, { z() {} }), /mixIn: z twice/);
});

test("Patchbay.prototype has every method of the base", () => {
  const names = JSON.parse(read("test/fixtures/surface.json"));
  assert.ok(names.length >= 172);
  for (const name of names) assert.equal(typeof Patchbay.prototype[name], "function", name);
});

test("roles/ imports no main.js; lib/ and ui/ import no roles/", () => {
  const imports = (src) => [...src.matchAll(/(?:from|import)\s*\(?\s*(["'])([^"']+)\1/g)].map((m) => m[2]);
  for (const file of jsIn("roles")) {
    for (const spec of imports(read(file))) assert.doesNotMatch(spec, /(^|\/)main\.js$/, `${file} imports ${spec}`);
  }
  for (const file of [...jsIn("lib"), ...jsIn("ui")]) {
    for (const spec of imports(read(file))) assert.doesNotMatch(spec, /roles\//, `${file} imports ${spec}`);
  }
});

test("the ideas popup's key-binding guard, ideasBound, is declared once", () => {
  const files = ["main.js", ...jsIn("roles")];
  const declared = files.reduce((n, f) => n + (read(f).match(/^\s*let ideasBound\b/gm) ?? []).length, 0);
  assert.equal(declared, 1);
});
