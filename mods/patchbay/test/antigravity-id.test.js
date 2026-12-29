import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { liveAgents, logAgentOf, idResolvesItself, isLogOf } from "../lib/live.js";

const { pidSessions, findLog, sessionIdLookup, sessionIdSure } = await import("../io.js");
const { find, forgetAntigravityIds } = await import("../io/antigravity-id.js");

const [ID, NEXT] = ["aa4f79bd-41e4-4f64-bfc6-e4e186aa5a69", "e33381bd-2e4f-4731-9f0b-edb64271987b"];
const home = mkdtempSync(join(tmpdir(), "pb-agy-id-"));
after(() => rmSync(home, { recursive: true, force: true }));
const logOf = (id) => `${home}/.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript_full.jsonl`;
const term = (over = {}) => ({ address: "t1", state: "live", status: "idle", turn: 1, status_ms: null, program: { key: "antigravity", agent: true },
  labels: {}, foreground: { pid: 42, argv: ["agy"], cwd: "/p" }, ...over });
let held;
const asked = () => H.execs.filter(([cmd]) => cmd === "sh").length;
const ids = (t = term()) => pidSessions({ terms: [t], bindings: {} });

beforeEach(() => {
  held = "";
  resetHost({ home });
  forgetAntigravityIds();
  H.exec = (cmd) => ({ code: 0, stdout: cmd === "sh" ? `${held}\n` : "", stderr: "" });
});

test("the program agy is Antigravity, whose id is found by itself", () => {
  assert.equal(logAgentOf(term()), "antigravity");
  assert.equal(idResolvesItself("antigravity"), true);
  assert.equal(liveAgents([term()], { pids: { 42: ID } })[0].id, ID);
});

test("the conversation is the one the process holds; none or one without a log leaves the session without an id", async () => {
  for (const [found, want] of [[logOf(ID), { 42: ID }], ["", {}], ["pending", {}], ["/tmp/other.jsonl", {}]]) {
    forgetAntigravityIds();
    held = found;
    assert.deepEqual(await ids(), want, found);
  }
});

test("a quiet session is asked about once; a change of its status asks again", async () => {
  held = logOf(ID);
  await ids();
  await ids();
  assert.equal(asked(), 1);
  held = logOf(NEXT);
  assert.deepEqual(await ids(term({ turn: 2 })), { 42: NEXT });
  assert.equal(asked(), 2);
});

test("Herdr's status_ms stands still for a mod, so a first turn over is seen by the turn and the status", async () => {
  assert.deepEqual(await ids(term({ turn: 0 })), {});
  held = logOf(ID);
  assert.deepEqual(await ids(term({ status: "done" })), { 42: ID });
});

test("while it works without an id yet, the answer is not kept: the log appears a moment later", async () => {
  held = "pending";
  assert.deepEqual(await ids(term({ status: "working" })), {});
  held = logOf(ID);
  assert.deepEqual(await ids(term({ status: "working" })), { 42: ID });
});

test("a lookup that failed is not an answer: it is not kept, and a known id stays", async () => {
  const answer = H.exec;
  held = logOf(ID);
  H.exec = () => ({ code: 1, stdout: "", stderr: "" });
  assert.deepEqual(await ids(), {});
  H.exec = answer;
  assert.deepEqual(await ids(), { 42: ID });
  H.exec = () => { throw new Error("timeout"); };
  assert.deepEqual(await ids(term({ turn: 2 })), { 42: ID });
});

test("after /clear the new conversation has no log yet: the session keeps its row under the old id till then", async () => {
  held = logOf(ID);
  await ids();
  held = "pending";
  assert.deepEqual(await ids(term({ turn: 2 })), { 42: ID });
});

test("a woken session is known by its command line before the process holds the conversation", async () => {
  const woken = term({ foreground: { pid: 42, argv: ["agy", "--sandbox", "--conversation", ID], cwd: "/p" } });
  assert.deepEqual(await ids(woken), { 42: ID });
});

test("asked for certain, only the lock counts: not the command line, not the last answer; another machine is not asked", async () => {
  const a = { pid: 42, address: "t1", agent: "antigravity" };
  H.terminals = [term({ foreground: { pid: 42, argv: ["agy", "--conversation", ID], cwd: "/p" } })];
  assert.deepEqual([await sessionIdSure(a), await sessionIdLookup(a)], [null, null]);
  held = logOf(ID);
  assert.deepEqual([await sessionIdSure(a), await sessionIdLookup(a)], [ID, ID]);
  assert.equal(await sessionIdSure({ ...a, address: "vps/t1" }), null);
});

test("the log is found by the id alone, without a process; every log has the same name, so the folder tells them apart", async () => {
  assert.equal(await findLog("antigravity", ID), null);
  mkdirSync(dirname(logOf(ID)), { recursive: true });
  writeFileSync(logOf(ID), "");
  assert.equal(await findLog("antigravity", ID), logOf(ID));
  assert.equal(H.execs.length, 0);
  assert.deepEqual([isLogOf("antigravity", ID, logOf(ID)), isLogOf("antigravity", NEXT, logOf(ID))], [true, false]);
});

test("the lookup never waits for the network: lsof is told not to ask for the names of the hosts a session is connected to", () => {
  const bin = join(home, "bin"), root = join(home, ".gemini/antigravity-cli");
  mkdirSync(bin, { recursive: true });
  mkdirSync(dirname(logOf(NEXT)), { recursive: true });
  writeFileSync(logOf(NEXT), "");
  writeFileSync(join(bin, "lsof"), `#!/bin/sh\ncase "$1" in -n*) echo "n${root}/presence/${NEXT}.lock";; esac\n`, { mode: 0o755 });
  const r = spawnSync("sh", ["-c", find, "patchbay", "99999999"], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(r.stdout.trim(), logOf(NEXT));
});
