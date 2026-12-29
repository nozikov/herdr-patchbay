import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { claudeParser } from "../lib/claude-log.js";
import { toolAct } from "../lib/activity.js";
import { snapshot, logFiles } from "./claude-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/claude-facts.json", import.meta.url), "utf8"));
const NOW = snapshot();
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("Claude facts after every line of every fixture log, whole and as a tail, are byte-equal to the base", () => {
  assert.deepEqual(Object.keys(NOW), Object.keys(BASE));
  assert.ok(logFiles().includes("claude-tasks.jsonl"));
  for (const name of Object.keys(BASE)) {
    for (const mode of ["partial=false", "partial=true"]) {
      assert.equal(NOW[name][mode].length, BASE[name][mode].length, `${name} ${mode}: lines`);
      NOW[name][mode].forEach((facts, i) => assert.equal(facts, BASE[name][mode][i], `${name} ${mode} line ${i + 1}`));
    }
  }
});

test("subagentSteps over every fixture is equal to the base", () => {
  for (const name of Object.keys(BASE)) {
    assert.equal(NOW[name].steps, BASE[name].steps, name);
    assert.equal(NOW[name].steps3, BASE[name].steps3, `${name} (3)`);
  }
});

test("pushing a blank or unknown line keeps activity, tasks and createdFiles the same objects", () => {
  const p = claudeParser("s1");
  for (const line of fixture("claude-tasks.jsonl").split("\n")) p.push(line);
  const before = p.facts();
  assert.ok(before.tasks.length > 0 && before.createdFiles.length > 0 && before.activity !== null, "the fixture leaves all three set");
  for (const line of ["", "   ", "{not json", "[]", "null", '{"type":"queue-operation","operation":"dequeue"}', '{"type":"progress","timestamp":"2026-11-11T00:00:00Z"}',
    '{"type":"system"}', '{"type":"attachment","attachment":{"type":"other"}}']) {
    p.push(line);
    const after = p.facts();
    assert.equal(after.activity, before.activity, `activity after ${JSON.stringify(line)}`);
    assert.equal(after.tasks, before.tasks, `tasks after ${JSON.stringify(line)}`);
    assert.equal(after.createdFiles, before.createdFiles, `createdFiles after ${JSON.stringify(line)}`);
  }
});

test("toolActivity names: \"constructor\" is a plain tool, not a crash", () => {
  const p = claudeParser("s1");
  p.push(JSON.stringify({ type: "user", timestamp: "2026-11-10T10:00:00Z", cwd: "/w", message: { role: "user", content: "go" } }));
  p.push(JSON.stringify({ type: "assistant", timestamp: "2026-11-10T10:00:01Z", cwd: "/w",
    message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "c1", name: "constructor", input: {} }], stop_reason: "tool_use" } }));
  const facts = p.facts();
  assert.deepEqual(facts.activity, toolAct("constructor"));
  assert.equal(facts.pendingTool, "constructor");
});
