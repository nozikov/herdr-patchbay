import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot } from "./settings-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/settings-edits.json", import.meta.url), "utf8"));

test("every config edit and every reset gives the base's text byte for byte", () => {
  const now = snapshot();
  assert.equal(now.length, BASE.length);
  now.forEach((c, i) => assert.deepEqual(c, BASE[i], `${c.variant} ${c.op} ${JSON.stringify(c.path)}`));
});

test("the table covers what the plan names: each kind of edit (a leaf set, removed, kept; a key added; an element pushed; an index past the end, which throws; a section reset; Herdr's settings edits) over at least ten config shapes", () => {
  const ops = new Set(BASE.map((c) => c.op));
  for (const op of ["set", "remove", "same", "add-key", "push", "past-end", "reset", "herdr"]) assert.ok(ops.has(op), op);
  assert.ok(BASE.some((c) => c.throws?.startsWith("index ")), "an index past the end throws");
  assert.ok(new Set(BASE.map((c) => c.variant)).size >= 10);
});
