import { test } from "node:test";
import assert from "node:assert/strict";
import { taskFromBranch } from "../lib/task.js";
import { taskKeyOf } from "../lib/board-base.js";

for (const [branch, cwd, want] of [
  ["feature/AB-2040-dalford-philippines", "/p", "AB-2040"],
  ["ab-2047-ticket-30412-77012", "/p", "AB-2047"],
  ["452-bugfix", "/p", "#452"], ["issue-545", "/p", "#545"], ["bugfix-153", "/p", "#153"],
  ["nozikov/dagon", "/p", null], ["main", "/p", null], [null, "/w/patrons-OPC/AB-2017", "AB-2017"], [null, "/p", null],
]) test(`${branch} @ ${cwd}`, () => assert.equal(taskFromBranch(branch, cwd), want));

test("a branch and an MR read the same Jira key, whose prefix starts at a non-letter: bugfix-153 is never UGFIX-153", () => {
  for (const [text, key] of [["feature/AB-2040-x", "AB-2040"], ["[SHP-12] fix", "SHP-12"], ["bugfix-153", null], ["hotfix-77-x", null], ["fix-12", null]]) {
    assert.equal(taskKeyOf({ title: text }), key, text);
    if (key) assert.equal(taskFromBranch(text, "/p"), key, text);
  }
  assert.equal(taskFromBranch("bugfix-153", "/p"), "#153");
});
