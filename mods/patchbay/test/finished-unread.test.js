import { test } from "node:test";
import assert from "node:assert/strict";
import { finishedUnread } from "../lib/unread.js";

test("one rule for the blue dot in Status, Worlds and the Sessions board: the session finished and the owner has not left it in Patchbay since, which the state calls done", () => {
  assert.equal(finishedUnread({ state: "done" }), true);
  for (const state of ["idle", "seen", "waiting", "working", "sleeping", "lost"]) assert.equal(finishedUnread({ state }), false, state);
  assert.equal(finishedUnread(null), false);
});
