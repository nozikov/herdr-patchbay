import { test } from "node:test";
import assert from "node:assert/strict";
import { bindingFor, processStartMs, restoreBinding, PROCESS_START_ARGS } from "../lib/binding.js";

const BOOT = Date.UTC(2026, 10, 16, 10, 0, 0);
const term = (pid) => ({ address: "t1", foreground: { pid } });
const bound = (o = {}) => ({ t1: { pid: 42, boot: BOOT, id: "s1", path: "/s1.jsonl", ...o } });

test("a binding holds for one terminal process in one Patchbay run: another pid or another boot expires it", () => {
  assert.deepEqual(bindingFor(bound(), term(42), BOOT), bound().t1);
  assert.equal(bindingFor(bound(), term(43), BOOT), null, "a new process in the terminal");
  assert.equal(bindingFor(bound(), term(42), BOOT + 1), null, "a binding persisted by an older run");
  assert.equal(bindingFor(bound(), term(42), null), null);
  assert.equal(bindingFor(bound({ path: "" }), term(42), BOOT), null);
  assert.equal(bindingFor(bound({ id: 7 }), term(42), BOOT), null);
});

test("a process's start is asked of ps in the C locale and UTC, so its lstart parses the same on every Mac", () => {
  assert.deepEqual(PROCESS_START_ARGS(42), ["LC_ALL=C", "TZ=UTC", "ps", "-o", "lstart=", "-p", "42"]);
  assert.equal(processStartMs("Mon Nov 16 09:05:07 2026\n"), Date.UTC(2026, 10, 16, 9, 5, 7));
  assert.equal(processStartMs("Mon Nov  6 09:05:07 2026"), Date.UTC(2026, 10, 6, 9, 5, 7));
  assert.ok(Number.isNaN(processStartMs("Пн ноя 16 09:05:07 2026")));
  assert.ok(Number.isNaN(processStartMs("Mon Foo 16 09:05:07 2026")));
  assert.ok(Number.isNaN(processStartMs(undefined)));
});

test("across a mod reload the foreground process decides, not the boot: a binding is restored only for the process it was made for", () => {
  const started = BOOT - 5000;
  assert.deepEqual(restoreBinding(bound({ startedAt: started }), term(42), started), bound({ startedAt: started }).t1);
  assert.equal(restoreBinding(bound({ startedAt: started }), term(42), started + 1000), null, "a replacement process with the same pid");
  assert.equal(restoreBinding(bound({ startedAt: started }), term(43), started), null);
  assert.deepEqual(restoreBinding(bound(), term(42), started), bound().t1, "an old binding without startedAt: a process started before it was recorded");
  assert.equal(restoreBinding(bound(), term(42), BOOT + 1), null, "a process started after an old binding was recorded cannot inherit its conversation");
  assert.equal(restoreBinding(bound(), term(42), NaN), null);
  assert.equal(restoreBinding(bound(), term(42), 0), null);
});
