import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot } from "./worlds-page-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/worlds-calls.json", import.meta.url), "utf8"));
const NOW = await snapshot();

test("every scene draws the same builder calls, ids, texts and icons as before the settings Worlds page was split into parts: no element lost", () => {
  assert.deepEqual(Object.keys(NOW), Object.keys(BASE));
  for (const name of Object.keys(BASE)) {
    const [a, b] = [NOW[name], BASE[name]];
    assert.deepEqual(a.ids, b.ids, `${name}: ids`);
    assert.deepEqual(a.texts, b.texts, `${name}: texts`);
    assert.deepEqual(a.svgs, b.svgs, `${name}: icons`);
    assert.equal(a.count, b.count, `${name}: number of builder calls`);
    assert.equal(a.calls, b.calls, `${name}: builder calls`);
  }
});

test("every click and input event does the same thing as before the settings Worlds page was split into parts: no handler or write lost", () => {
  for (const name of Object.keys(BASE)) {
    assert.equal(NOW[name].handlers.length, BASE[name].handlers.length, `${name}: handlers`);
    NOW[name].handlers.forEach((h, i) => assert.deepEqual(h, BASE[name].handlers[i], `${name}: ${BASE[name].handlers[i][0]}`));
  }
});

test("the scenes reach the page's ids and every write", () => {
  const ids = new Set(Object.values(BASE).flatMap((s) => s.ids));
  for (const id of ["pb-w-new", "pb-w-new-add", "pb-w-delete-yes", "pb-w-hue-250", "pb-p-patrons", "pb-p-choose", "pb-p-type", "pb-p-repos", "pb-p-worktreeRoots",
    "pb-p-worktrees", "pb-p-grouping", "pb-p-remove-yes", "pb-p-new-choose", "pb-p-new-type", "pb-p-new-add"]) assert.ok(ids.has(id), id);
  const writes = Object.values(BASE).flatMap((s) => s.handlers.map((h) => h[1])).join("\n");
  for (const w of ["pickFolder", "isFolder", "worktrees", "save"]) assert.ok(writes.includes(`["${w}"`), w);
});
