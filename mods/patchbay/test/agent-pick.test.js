import { test } from "node:test";
import assert from "node:assert/strict";
import { agentToRemember, anyAgentInstalled, coordinatorAgentFor, defaultAgentFor } from "../lib/agent-pick.js";
import { parseConfig } from "../lib/config.js";
import { newNowArgs } from "../lib/jump.js";
import { planSession } from "../lib/new-session.js";

const config = (raw = {}) => parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "w", name: "W", projects: [{ id: "p", name: "p", folder: "/w/p" }] }], ...raw }), "/h");
const programs = (...keys) => keys.map((key) => ({ key, run: [key], installed: true }));

test("an agent nobody chose gives way to an installed one; a chosen one stays, installed or not", () => {
  assert.equal(defaultAgentFor(config(), programs("opencode", "codex")), "codex");
  assert.equal(defaultAgentFor(config(), programs("opencode", "claude")), "claude", "the owner of an older install: nothing changes");
  assert.equal(defaultAgentFor(config({ lastAgent: "pi" }), programs("opencode", "pi")), "pi");
  assert.equal(defaultAgentFor(config({ defaultAgent: "codex" }), programs("opencode")), "codex");
  assert.equal(defaultAgentFor(config(), []), "claude");
  assert.equal(anyAgentInstalled(programs("hermes")), false);
});

test("the coordinator follows the same rule and keeps Claude where the default agent is another one", () => {
  assert.equal(coordinatorAgentFor(config(), programs("opencode")), "opencode");
  assert.equal(coordinatorAgentFor(config({ defaultAgent: "codex" }), programs("claude", "codex")), "claude");
  assert.equal(coordinatorAgentFor(config({ defaultAgent: "codex" }), programs("codex", "opencode")), "codex");
  assert.equal(coordinatorAgentFor(config({ coordinator: { agent: "pi" } }), programs("claude")), "pi");
  assert.equal(config({ coordinator: { typeInto: false } }).coordinator.agentChosen, false);
});

test("the choice is remembered only while nothing was chosen and Claude is missing", () => {
  assert.equal(agentToRemember(config(), programs("opencode"), "opencode"), "opencode");
  assert.equal(agentToRemember(config(), programs("claude", "opencode"), "opencode"), null);
  assert.equal(agentToRemember(config({ defaultAgent: "claude" }), programs("opencode"), "opencode"), null);
  assert.equal(agentToRemember(config({ lastAgent: "opencode" }), programs("opencode"), "opencode"), null);
});

test("a new session, patchbay-start and the one-press session all start the installed agent", () => {
  const found = programs("opencode");
  const plan = planSession({ projectId: "p", where: "project", name: "n" }, config(), { home: "/h", programs: found });
  assert.equal(plan.agent, "opencode");
  assert.equal(newNowArgs(config(), null, null, found).argv[0], "opencode");
});
