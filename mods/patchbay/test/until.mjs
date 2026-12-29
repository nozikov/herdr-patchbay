import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

export const UNTIL_MS = 2000;

export async function until(holds, what, ms = UNTIL_MS) {
  const deadline = performance.now() + ms;
  while (!holds() && performance.now() < deadline) await new Promise((r) => setImmediate(r));
  assert.ok(holds(), `not within ${ms} ms: ${what}`);
}
