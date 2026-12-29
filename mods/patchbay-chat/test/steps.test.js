import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot, CASES, UNDEFINED_KEPT } from "./steps-snapshot.mjs";

const PINNED = JSON.parse(readFileSync(new URL("./fixtures/steps.json", import.meta.url), "utf8"));

test("claudeStep: every case gives the step pinned before it became a table, compared as JSON text so the keys keep their order", () => {
  const now = snapshot();
  assert.deepEqual(Object.keys(now), Object.keys(PINNED), "the same cases");
  for (const [label] of CASES) assert.equal(JSON.stringify(now[label]), JSON.stringify(PINNED[label]), label);
});

test("claudeStep: a prototype name or an unknown one is a plain tool row, AskUserQuestion none", () => {
  for (const name of ["constructor", "toString", "__proto__"]) assert.equal(PINNED[name].lines[0].key, "tool.used", name);
  assert.equal(PINNED.AskUserQuestion, null);
});

test("snapshot: a key holding undefined stays in the step, marked, as a subagent without a model has one", () => {
  assert.ok("model" in PINNED["Agent, no model"]);
  assert.equal(PINNED["Agent, no model"].model, UNDEFINED_KEPT);
  assert.equal(snapshot()["Agent, no model"].model, UNDEFINED_KEPT);
});
