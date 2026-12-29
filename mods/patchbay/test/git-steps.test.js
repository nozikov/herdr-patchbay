import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, reset } from "./stubs/ui.mjs";

const { runGitSteps } = await import("../roles/finish.js");

beforeEach(() => {
  reset();
  resetHost();
});

test("all steps pass: null, and every step ran in order", async () => {
  H.exec = async () => ({ code: 0, stdout: "", stderr: "" });
  assert.equal(await runGitSteps([["a"], ["b"]]), null);
  assert.deepEqual(H.execs.map(([, args]) => args), [["a"], ["b"]]);
});

test("a step failing with empty stderr and stdout still stops the chain (the text is empty, not null)", async () => {
  H.exec = async (_c, args) => ({ code: args[0] === "b" ? 1 : 0, stdout: "", stderr: "" });
  assert.equal(await runGitSteps([["a"], ["b"], ["c"]]), "");
  assert.deepEqual(H.execs.map(([, args]) => args), [["a"], ["b"]]);
});

test("git's stderr is the text; stdout only when stderr is empty; both are trimmed", async () => {
  H.exec = async () => ({ code: 1, stdout: "out\n", stderr: " err \n" });
  assert.equal(await runGitSteps([["x"]]), "err");
  H.exec = async () => ({ code: 1, stdout: "  out only\n", stderr: "" });
  assert.equal(await runGitSteps([["x"]]), "out only");
});

test("an exec that throws is a failure with its message, and the rest does not run", async () => {
  H.exec = async (_c, args) => { if (args[0] === "b") throw new Error("spawn failed"); return { code: 0, stdout: "", stderr: "" }; };
  assert.equal(await runGitSteps([["a"], ["b"], ["c"]]), "spawn failed");
  assert.deepEqual(H.execs.map(([, args]) => args), [["a"], ["b"]]);
});

test("a remove step gets the longer timeout, the others the query one", async () => {
  const timeouts = [];
  H.exec = async (_c, args, o) => { timeouts.push([args[0], o.timeout]); return { code: 0, stdout: "", stderr: "" }; };
  await runGitSteps([["status"], ["worktree", "remove", "/w"]]);
  assert.equal(timeouts.length, 2);
  assert.ok(timeouts[1][1] > timeouts[0][1]);
});
