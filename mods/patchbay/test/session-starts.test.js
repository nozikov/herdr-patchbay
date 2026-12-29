import { test } from "node:test";
import assert from "node:assert/strict";
import { SESSION_STARTS_DEFAULTS, parseSessionStarts } from "../lib/session-starts.js";
import { DEFAULT_CONFIG, parseConfig } from "../lib/config.js";

const DEFAULTS = { on: true, limit: 4, agent: "default", perm: "ask" };

test("session starts: defaults are frozen and every config fallback supplies independent rules", () => {
  assert.deepEqual(SESSION_STARTS_DEFAULTS, DEFAULTS);
  assert.ok(Object.isFrozen(SESSION_STARTS_DEFAULTS));
  assert.deepEqual(parseSessionStarts(undefined, undefined), DEFAULTS);
  assert.deepEqual(DEFAULT_CONFIG.sessionStarts, DEFAULTS);
  for (const text of ["{}", "null", "{bad"]) assert.deepEqual(parseConfig(text, "/h").sessionStarts, DEFAULTS);
  const first = parseConfig("{}", "/h"), second = parseConfig("{bad", "/h");
  first.sessionStarts.limit = 8;
  assert.equal(second.sessionStarts.limit, 4);
});

test("session starts: the access of new agents is theirs until the section says otherwise", () => {
  assert.equal(parseConfig('{"access":"full"}', "/h").sessionStarts.perm, "full");
  assert.equal(parseConfig('{"access":"full","sessionStarts":{"perm":"ask"}}', "/h").sessionStarts.perm, "ask");
  assert.equal(parseConfig('{"access":"everything"}', "/h").sessionStarts.perm, "ask");
});

test("session starts: every missing key reads the saved coordinator value", () => {
  assert.equal(parseSessionStarts(undefined, { limit: 10 }).limit, 10);
  assert.equal(parseConfig('{"coordinator":{"limit":10}}', "/h").sessionStarts.limit, 10);
  const legacy = { start: false, limit: 10, sessionAgent: "codex", sessionPerm: "ask" };
  const expected = { on: false, limit: 10, agent: "codex", perm: "ask" };
  assert.deepEqual(parseSessionStarts(undefined, legacy), expected);
  assert.deepEqual(parseConfig(JSON.stringify({ coordinator: legacy }), "/h").sessionStarts, expected);
  assert.deepEqual(parseSessionStarts({ limit: 7 }, legacy), { ...expected, limit: 7 });
});

test("session starts: new keys win independently over the legacy settings", () => {
  const legacy = { start: false, limit: 10, sessionAgent: "codex", sessionPerm: "ask" };
  const raw = { on: true, limit: 7, agent: "default", perm: "full" };
  assert.deepEqual(parseSessionStarts(raw, legacy), raw);
  assert.deepEqual(parseConfig(JSON.stringify({ sessionStarts: raw, coordinator: legacy }), "/h").sessionStarts, raw);
  assert.deepEqual(parseSessionStarts({ on: "yes", limit: "9", agent: "Bad Key", perm: "--full" }, legacy), DEFAULTS);
});

test("session starts: limits clamp numeric values and reject invalid values", () => {
  for (const [value, expected] of [[0, 1], [4.8, 4], [20, 20], [99, 20]]) {
    assert.equal(parseSessionStarts({ limit: value }).limit, expected);
  }
  for (const limit of ["9", "", null, true, {}, NaN, Infinity, -Infinity]) {
    assert.equal(parseSessionStarts({ limit }).limit, 4);
  }
});

test("session starts: agents and access use the coordinator validators", () => {
  for (const agent of ["pi", "hermes", "omp", "custom_agent-2", "a".repeat(40)]) {
    assert.equal(parseSessionStarts({ agent }).agent, agent);
  }
  for (const agent of ["UPPER", "-flag", "a".repeat(41), 12, null]) {
    assert.equal(parseSessionStarts({ agent }).agent, "default");
  }
  assert.equal(parseSessionStarts({ perm: "review" }).perm, "review");
  for (const raw of [null, [], "x", 3]) {
    assert.deepEqual(parseSessionStarts(raw, raw), DEFAULTS);
  }
});
