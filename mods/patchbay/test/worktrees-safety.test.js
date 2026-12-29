import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePorcelain, removePlan, groupRows, nameOf, factsOf } from "../lib/worktrees.js";

const MAIN = { path: "/r", head: "a1", branch: "main", detached: false, bare: false, locked: false, prunable: false };
const WT = { path: "/wt/r/x", head: "b2", branch: "x", detached: false, bare: false, locked: false, prunable: false };
const ANSWER = (code, stdout = "") => ({ code, stdout });
const CLEAN = factsOf({ status: ANSWER(0), unpushed: ANSWER(0, "0"), merged: ANSWER(0) }, { name: "main", ref: "origin/main" });
const info = (facts, entry = WT) => ({ ok: true, path: WT.path, repo: MAIN.path, list: [MAIN, entry], entry, facts, only: 0,
  protect: new Set(["main"]), age: 1 });

test("every failed check counts as a loss: one check git could not answer refuses a plain removal, as changes would", () => {
  const failedStatus = factsOf({ status: ANSWER(128), unpushed: ANSWER(0, "0"), merged: ANSWER(0) }, { name: "main", ref: "origin/main" });
  assert.deepEqual(failedStatus.map((f) => f.kind), ["unknown", "pushed", "merged"]);
  assert.equal(removePlan(info(CLEAN)).ok, true);
  assert.equal(removePlan(info(failedStatus)).reason, "changed");
  assert.deepEqual(removePlan(info(failedStatus), { force: true }).steps, [["-C", "/r", "worktree", "remove", "--force", WT.path]]);
});

test("a worktree git keeps locked is risky in the list and refused by removePlan, even forced", () => {
  const locked = { ...WT, locked: true };
  assert.equal(removePlan(info(CLEAN, locked), { force: true }).reason, "lockedWt");
  assert.deepEqual(groupRows([{ id: "1", info: info(CLEAN, locked) }]).map((g) => g.rows.length), [0, 1, 0]);
});

test("parsePorcelain: each entry is { path, head, branch, detached, bare, locked, prunable }", () => {
  assert.deepEqual(parsePorcelain("worktree /r\nHEAD a1\nbranch refs/heads/main\n\nworktree /wt/r/x\nHEAD b2\nbranch refs/heads/x\n"), [MAIN, WT]);
  assert.deepEqual(parsePorcelain("worktree /b\nbare\n"), [{ path: "/b", head: null, branch: null, detached: false, bare: true, locked: false, prunable: false }]);
});

test("nameOf: a worktree is shown by its branch, a detached one by its folder's name", () => {
  assert.equal(nameOf(WT), "x");
  assert.equal(nameOf({ ...WT, path: "/wt/r/y", branch: null, detached: true }), "y");
  assert.equal(nameOf({ path: "/wt/r/old/", branch: null }), "old");
});
