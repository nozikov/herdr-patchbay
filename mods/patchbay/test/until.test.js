import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { until } from "./until.mjs";

test("until waits on the clock, not on a count of turns: a condition that holds only after slow I/O is still seen", async () => {
  let done = false;
  setTimeout(() => { done = true; }, 50);
  await until(() => done, "the slow work is done");
  assert.ok(done);
});

test("until fails, naming what it waited for, once the deadline passes, instead of hanging or letting a later line fail", async () => {
  const from = performance.now();
  await assert.rejects(until(() => false, "the request is out", 30), /not within 30 ms: the request is out/);
  assert.ok(performance.now() - from >= 30);
});
