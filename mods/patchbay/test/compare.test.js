import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPositive, isAfter, atLeast } from "../lib/compare.js";
import { parseConfig } from "../lib/config.js";
import { buildSidebar } from "../lib/tree.js";
import { formatAge } from "../lib/i18n.js";
import { freshRequest } from "../lib/new-session.js";
import { refreshDue, remotesDue } from "../lib/tasks-store.js";
import { takeAct } from "../lib/view.js";
import { createdToOpen } from "../lib/created.js";

const VALUES = [1, 0, -1, undefined, Number.NaN, null];

test("isPositive is exactly n > 0, so !isPositive(n) is never n <= 0: a missing n (undefined, NaN) is not positive yet not <= 0", () => {
  for (const n of VALUES) assert.equal(isPositive(n), n > 0, String(n));
  for (const n of [undefined, Number.NaN]) {
    assert.equal(!isPositive(n), true, String(n));
    assert.equal(n <= 0, false, String(n));
  }
});

test("isAfter is exactly a > b and atLeast exactly a >= b for every pair: false against NaN or undefined, as the bare operator", () => {
  for (const a of VALUES) {
    for (const b of VALUES) {
      assert.equal(isAfter(a, b), a > b, `${a} > ${b}`);
      assert.equal(atLeast(a, b), a >= b, `${a} >= ${b}`);
    }
  }
});

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "w", name: "W", hue: 250, projects: [{ id: "p", name: "p", type: "code-product", folder: "/x/p" }] }] }), "/Users/a");

test("buildSidebar lists an unpinned session that has no pinnedAt", () => {
  const s = { id: "a", agent: "claude", name: "n", task: null, worldId: "w", projectId: "p", cwd: "/x/p", cwdExists: true, branch: null,
    lastAt: 1, state: "idle", blocking: false, position: "tab", archived: false, children: [], question: null };
  const items = buildSidebar([s], CFG, "p")[0].projects[0].items;
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "session");
  assert.equal(items[0].session.id, "a");
});

test("an age of NaN is now", () => {
  assert.equal(formatAge("en", Number.NaN), "now");
});

test("freshRequest: a NaN or missing at is no request", () => {
  assert.equal(freshRequest({ at: Number.NaN }, 0), null);
  assert.equal(freshRequest({ at: 5 }, Number.NaN), null);
  assert.deepEqual(freshRequest({ at: 5 }, 4), { at: 5 });
});

test("refreshDue: an unset or zero timer never refreshes; remotesDue: a missing at is due", () => {
  const snap = { at: 0 };
  assert.equal(refreshDue(snap, { trackers: { refresh: undefined } }, 1e12, null), true, "the default every is 15");
  assert.equal(refreshDue(snap, { trackers: { refresh: 0 } }, 1e12, null), false);
  assert.equal(refreshDue(snap, { trackers: { refresh: Number.NaN } }, 1e12, null), false);
  assert.equal(remotesDue({ key: "a", at: undefined }, ["a"], 10), true);
  assert.equal(remotesDue({ key: "a", at: 0 }, ["a"], 10), true);
  assert.equal(remotesDue({ key: "a", at: 5 }, ["a"], 10), false);
});

test("refreshDue: a window the owner cannot see does not poll the trackers, but a pressed «Обновить» still goes", () => {
  const snap = { at: 0 };
  assert.equal(refreshDue(snap, {}, 1e12, null, false), false);
  assert.equal(refreshDue(snap, {}, 1e12, { at: 5 }, false), true);
  assert.equal(refreshDue(snap, {}, 1e12, null, true), true);
});

test("takeAct: a NaN at is not taken", () => {
  assert.deepEqual(takeAct({ at: Number.NaN, view: "chat" }, 3, { now: 9, ready: true, late: 5 }), { take: null, at: 3 });
});

test("createdToOpen: a fresh read skips a file with no at", () => {
  const out = createdToOpen(null, [{ path: "/a.md" }], { fresh: true, shown: true, boot: 10 });
  assert.equal(out.open, null);
});
