import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot } from "./sidebar-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/sidebar-calls.json", import.meta.url), "utf8"));
const NOW = snapshot();

test("every scene draws the same builder calls, ids, texts and icons as before the sidebar's closures were moved into functions: no row lost", () => {
  assert.deepEqual(Object.keys(NOW), Object.keys(BASE));
  for (const name of Object.keys(BASE)) {
    const [a, b] = [NOW[name], BASE[name]];
    assert.equal(a.rows, b.rows, `${name}: rows`);
    assert.deepEqual(a.ids, b.ids, `${name}: ids`);
    assert.deepEqual(a.texts, b.texts, `${name}: texts`);
    assert.deepEqual(a.svgs, b.svgs, `${name}: icons`);
    assert.equal(a.calls, b.calls, `${name}: builder calls`);
  }
});

test("every captured handler does the same thing as before the sidebar's closures were moved into functions: no handler lost", () => {
  for (const name of Object.keys(BASE)) {
    assert.equal(NOW[name].handlers.length, BASE[name].handlers.length, `${name}: handlers`);
    NOW[name].handlers.forEach((h, i) => assert.deepEqual(h, BASE[name].handlers[i], `${name}: ${BASE[name].handlers[i][0]} ${BASE[name].handlers[i][1]}`));
  }
});

test("the scenes reach what the sidebar draws", () => {
  const ids = Object.values(BASE).flatMap((s) => s.ids);
  for (const prefix of ["pb-pinned", "pb-w-", "pb-p-", "pb-s-", "pb-g-", "pb-sh-", "pb-z-", "pb-c-", "pb-kids-", "pb-more-w-", "pb-more-p-", "pb-more-s-", "pb-more-c-",
    "pb-more-sh-", "pb-more-st-", "pb-sth-", "pb-st-", "pb-st2-", "pb-x-", "pb-none"]) assert.ok(ids.some((id) => id.startsWith(prefix)), prefix);
  const handled = Object.values(BASE).flatMap((s) => s.handlers.filter((h) => h[2] !== "[]").map((h) => h[1]));
  for (const kind of ["click", "mouse-left", "mouse-right", "hover-on", "hover-off", "move", "up", "key-escape"]) assert.ok(handled.includes(kind), kind);
  assert.ok(Object.values(BASE).some((s) => s.handlers.some((h) => h[3] > 0)), "some handler stops propagation");
});
