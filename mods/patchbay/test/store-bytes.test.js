import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot } from "./store-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/sessions-merged.json", import.meta.url), "utf8"));

test("merged sessions are byte-equal to the base, key order included (a session is published and compared as JSON)", () => {
  const now = snapshot().merged;
  assert.deepEqual(now.map((c) => c.name), BASE.merged.map((c) => c.name));
  now.forEach((c, i) => assert.equal(c.sessions, BASE.merged[i].sessions, c.name));
});

test("the store's text after a parse and serialize is byte-equal to the base", () => {
  assert.deepEqual(snapshot().stores, BASE.stores);
});

test("the table reaches the states the plan names", () => {
  const all = BASE.merged.flatMap((c) => JSON.parse(c.sessions));
  for (const why of ["ask", "permission", "subagent"]) assert.ok(all.some((s) => s.waitingFor === why), why);
  for (const state of ["seen", "lost", "sleeping", "working", "done", "idle"]) assert.ok(all.some((s) => s.state === state), state);
  assert.ok(all.some((s) => s.id === "constructor"));
});
