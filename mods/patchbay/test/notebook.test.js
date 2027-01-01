import { test } from "node:test";
import assert from "node:assert/strict";
import { INDEX_MAX, WORLD_MAX, isTooBig, notebookFaults, unnamedStarts } from "../lib/notebook.js";
import { memoryOffFlags } from "../lib/agent-memory.js";
import { isMoved, parseMoved, serializeMoved, withMoved } from "../lib/notebooks-moved.js";
import { coordinatorLaunch } from "../lib/coordinator-launch.js";
import { coordinatorRole } from "../lib/coordinator-role.js";
import { resumePlan } from "../lib/history.js";
import { launchFlagsOf } from "../lib/launch-flags.js";
import { parseConfig } from "../lib/config.js";
import { bigNumber } from "../lib/big-number.js";

const ID = "0a1b2c3d-5555-4222-8333-444455556666";
const MEMORY_OFF = ["--settings", '{"autoMemoryEnabled": false}'];
const WORLD = { id: "fw", name: "Eastley", projects: [] };
const CONFIG = parseConfig(JSON.stringify({ worlds: [WORLD], access: "full" }), "/h");
const CLAUDE = { key: "claude", run: ["claude"], installed: true };

test("the limits are 10 000 and 8 000 characters, counted as letters and not as bytes or halves of an emoji", () => {
  assert.deepEqual([INDEX_MAX, WORLD_MAX], [10000, 8000]);
  assert.deepEqual(notebookFaults({ index: `${"я".repeat(9999)}🙂`, world: "ж".repeat(8000) }), []);
  assert.deepEqual(notebookFaults({ index: "я".repeat(10001), world: "ж".repeat(8001) }).map((f) => f.chars), [10001, 8001]);
});

test("a missing file of lasting notes is no fault, a missing index is, and only sizes count as too big", () => {
  assert.deepEqual(notebookFaults({ index: "# Notebook\n", world: null }), []);
  const empty = notebookFaults({ index: null, world: null });
  assert.deepEqual(empty, [{ file: "notes/index.md", chars: 0, max: 10000 }]);
  assert.deepEqual([isTooBig(empty), isTooBig([]), isTooBig(notebookFaults({ index: "a", world: "b".repeat(8001) }))], [false, false, true]);
});

test("a session is named in the notebook in any case and spacing; at most ten others are listed", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: `Work ${i}x`, startedBy: "fw" }));
  const notes = { index: "the  REPORT\npage", world: null };
  assert.deepEqual(unnamedStarts([{ id: "a", name: "Report page", startedBy: "fw" }, { id: "b", name: "", startedBy: "fw" }], "fw", notes), []);
  assert.equal(unnamedStarts(many, "fw", notes).length, 10);
});

test("the moves are remembered once each, and a broken file means nobody has moved", () => {
  const doc = withMoved(parseMoved(null), "fw", 5);
  assert.deepEqual(parseMoved(serializeMoved(doc)), doc);
  assert.equal(withMoved(doc, "fw", 9), doc);
  assert.deepEqual([isMoved(doc, "fw"), isMoved(doc, "sh"), isMoved(parseMoved("{ broken"), "fw")], [true, false, false]);
});

test("Claude's own memory is switched off for one launch, other agents get nothing, the person's own settings flag stays alone", () => {
  assert.deepEqual(memoryOffFlags("claude", ["claude"]), MEMORY_OFF);
  for (const agent of ["codex", "pi", "opencode", "antigravity"]) assert.deepEqual(memoryOffFlags(agent, []), []);
  assert.deepEqual([memoryOffFlags("claude", ["claude", "--settings", "a.json"]), memoryOffFlags("claude", ["claude", "--settings=a.json"])], [[], []]);
});

test("a coordinator starts without its own memory only once its notebook is split", () => {
  const launch = (memoryOff) => coordinatorLaunch({ config: CONFIG, world: WORLD, program: CLAUDE, spaceList: [], name: "C", label: "L", folder: "/f", memoryOff }).args.argv;
  assert.deepEqual(launch(true), ["claude", "--dangerously-skip-permissions", ...MEMORY_OFF, "--name", "C"]);
  assert.equal(launch(false).includes("--settings"), false);
});

test("a resumed coordinator gets the switch, once, and keeps it through the next wake", () => {
  const plan = (flags) => resumePlan({ agent: "claude", id: ID, cwd: "/f", flags, memoryOff: true }, CONFIG, [CLAUDE]).agentArgv;
  const first = plan(["--model", "opus"]);
  assert.deepEqual(first, ["claude", "--model", "opus", ...MEMORY_OFF, "--resume", ID]);
  const kept = launchFlagsOf("claude", first);
  assert.equal(plan(kept).filter((word) => word === "--settings").length, 1);
  assert.equal(resumePlan({ agent: "claude", id: ID, cwd: "/f", flags: [] }, CONFIG, [CLAUDE]).agentArgv.includes("--settings"), false);
});

test("the role says what goes where, with the limits the check uses", () => {
  const role = coordinatorRole("Eastley");
  for (const words of ["notes/world.md, at most 8000 characters", "notes/index.md, at most 10000 characters", "mv -n notes/<topic>.md notes/archive/",
    "patchbay-idea --project <id>", "Keep nothing in an agent's own memory folder"]) assert.ok(role.includes(words), words);
  assert.doesNotMatch(role, /\{\w+\}|under 100 lines/);
});

test("big numbers are read in threes", () => {
  assert.deepEqual([bigNumber("ru", 14200), bigNumber("en", 1234567), bigNumber("en", 999)], ["14\u00a0200", "1,234,567", "999"]);
});
