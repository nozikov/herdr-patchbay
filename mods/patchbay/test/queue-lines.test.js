import { test } from "node:test";
import assert from "node:assert/strict";
import { queueLines } from "../lib/queue-lines.js";

test("patchbay-state shows the line: place, importance, the raise, the owner's answer first, the failed one with its reason", () => {
  const now = 10 * 3600000, row = (over) => ({ kind: "start", projectId: "api", priority: "medium", at: now - 600000, task: null, from: "Coordinator", ...over });
  const queue = { rows: [row({ kind: "answer", name: "Talk", from: undefined }), row({ name: "Screen", priority: "high", task: "AB-7" }), row({ name: "Old", projectId: "site", priority: "low", raised: "medium", at: now - 3 * 3600000 }),
    row({ name: "Nap", kind: "wake" }), row({ name: "Broken", failed: { text: "The branch is taken." } })] };
  const lines = queueLines(queue, { now });
  assert.match(lines[0], /^In the queue for a free place 4 .*never start them again/);
  assert.deepEqual(lines.slice(1), ["  1. the owner's answer for \"Talk\", waiting 10 min: it is woken before anything else",
    '  2. "Screen", project api, task AB-7, importance high, waiting 10 min, asked for by "Coordinator"',
    '  3. "Old", project site, importance low (raised to medium by waiting), waiting 3 h, asked for by "Coordinator"',
    '  4. "Nap", to be woken, project api, importance medium, waiting 10 min, asked for by "Coordinator"',
    '  "Broken" could not be started: The branch is taken. It does not start by itself.']);
  assert.deepEqual(queueLines(queue, { projectId: "site", now }).slice(1).length, 1, "the place stays that of the whole line");
  assert.equal(queueLines(null, { now }), null);
  assert.match(queueLines(undefined, { now })[0], /not read yet/);
});
