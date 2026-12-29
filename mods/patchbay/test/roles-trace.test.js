import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trace, traceRole } from "./roles-trace.mjs";

const { default: Patchbay } = await import("../main.js");
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

test("every role starts with the same timers, spawns, fields and shared keys (fixture made at the base)", () => {
  assert.deepEqual(trace().roles, fixture("roles-trace.json").roles);
});

test("an unknown role is the sidebar (minus the sidebar-only timers)", () => {
  const every = trace().roles.zzz.trace.filter((e) => e[0] === "every");
  assert.ok(every.some((e) => e[1] === 1000 && e[3].includes("tick")), "STATUS_TICK");
  assert.ok(every.some((e) => e[1] === 30000), "SAFETY");
  assert.ok(!every.some((e) => e[1] === 900), "no MAIL_LOOK_MS");
  assert.ok(trace().roles.sidebar.trace.some((e) => e[0] === "every" && e[1] === 900));
});

test("the prototype keeps every method (fixture made at the base)", () => {
  const names = fixture("surface.json");
  assert.ok(names.length > 150);
  for (const n of names) assert.equal(typeof Patchbay.prototype[n], "function", n);
});

test("the trace starts every role once per process: the ideas window binds its keys on its first start only, so a second start would differ", () => {
  const first = trace();
  const bindsKeys = (role) => role.trace.some((e) => e[0] === "bind_keys");
  assert.equal(trace(), first);
  assert.ok(bindsKeys(first.roles.ideas));
  assert.ok(!bindsKeys(traceRole("ideas")));
});
