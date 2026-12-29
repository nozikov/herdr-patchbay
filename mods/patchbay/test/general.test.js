import { test } from "node:test";
import assert from "node:assert/strict";
import { clampWidth, sidebarWidthPlan, appearanceOf, flippedAppearance, SIDEBAR_DEFAULT } from "../lib/settings.js";
import { startupTarget, parseEtime, herdrAge, launchDue, shownNow, LAUNCH } from "../lib/startup.js";

test("sidebar width: whole px within 44-480; not a number: null", () => {
  assert.equal(clampWidth(300), 300);
  assert.equal(clampWidth("312"), 312);
  assert.equal(clampWidth(" 250.6 "), 251);
  assert.equal(clampWidth(10), 44);
  assert.equal(clampWidth(9999), 480);
  assert.equal(clampWidth(-5), 44);
  for (const x of ["", "abc", null, undefined, NaN, Infinity, "12px"]) assert.equal(clampWidth(x), null, String(x));
  assert.equal(SIDEBAR_DEFAULT, 288);
});

test("sidebar width: resized now, or (the narrow rail on: patchbay.sidebar.wide set) remembered for later, as a resize the rail would undo", () => {
  assert.deepEqual(sidebarWidthPlan(320, null), { resize: 320 });
  assert.deepEqual(sidebarWidthPlan(320, undefined), { resize: 320 });
  assert.deepEqual(sidebarWidthPlan(320, 288), { wide: 320 });
  assert.equal(sidebarWidthPlan(null, null), null);
});

test("Herdr's appearance from settings.json: light, dark, else system", () => {
  assert.equal(appearanceOf('{"appearance":"dark","zoom":1}'), "dark");
  assert.equal(appearanceOf('{"appearance":"light"}'), "light");
  for (const raw of ['{"zoom":1}', '{"appearance":"blue"}', "not json", null, "[]"]) assert.equal(appearanceOf(raw), "system", String(raw));
});

const S = (id, tab, state, shownAt = 0) => ({ id, tab, state, shownAt, seenAt: 999 });
const sessions = [S("a", "t1", "idle", 50), S("b", "t2", "waiting", 10), S("c", null, "idle", 90), S("d", "t4", "waiting", 70)];
const statusModelOfBuildStatus = { count: 3, groups: [{ id: "waiting", rows: [
  { sessionId: "x", tab: null, state: "waiting" },
  { sessionId: "d", tab: "t4", state: "waiting" },
  { sessionId: "b", tab: "t2", state: "waiting" },
] }] };
const term = (tab, argv0, extra = {}) => ({ address: `a-${tab}`, labels: { "herdr.tab": tab }, foreground: { argv: [argv0] }, ...extra });

test("Open on launch: nothing; the first waiting card with a tab; the session shown last (shownAt, not seenAt)", () => {
  assert.equal(startupTarget("nothing", sessions, statusModelOfBuildStatus, null, []), null);
  assert.deepEqual(startupTarget("waiting", sessions, statusModelOfBuildStatus, null, []), { id: "d", tab: "t4", state: "waiting" });
  assert.deepEqual(startupTarget("last", sessions, statusModelOfBuildStatus, null, []), { id: "d", tab: "t4", state: "waiting" });
  assert.deepEqual(startupTarget("last", sessions.slice(0, 3), statusModelOfBuildStatus, null, []), { id: "a", tab: "t1", state: "idle" });
  assert.equal(startupTarget("waiting", sessions, { count: 0, groups: [] }, null, []), null);
  assert.equal(startupTarget("last", [S("a", "t1", "idle", 0)], statusModelOfBuildStatus, null, []), null, "never shown: nothing");
  assert.equal(startupTarget("bogus", sessions, statusModelOfBuildStatus, null, []), null);
});

test("Open on launch stays put on a tab with an agent: a session's, or any agent terminal (no session id known yet): it fails closed", () => {
  assert.equal(startupTarget("waiting", sessions, statusModelOfBuildStatus, "t1", []), null);
  assert.equal(startupTarget("waiting", [], statusModelOfBuildStatus, "t9", [term("t9", "/usr/local/bin/claude")]), null, "pid-only Claude");
  assert.equal(startupTarget("waiting", [], statusModelOfBuildStatus, "t9", [term("t9", "codex")]), null);
  assert.deepEqual(startupTarget("waiting", sessions, statusModelOfBuildStatus, "t-shell", [term("t-shell", "/bin/zsh"), term("t4", "claude")]),
    { id: "d", tab: "t4", state: "waiting" });
});

test("ps etime: [[dd-]hh:]mm:ss to seconds; junk: null", () => {
  assert.equal(parseEtime("00:07"), 7);
  assert.equal(parseEtime("  12:34 "), 754);
  assert.equal(parseEtime("01:00:05"), 3605);
  assert.equal(parseEtime("01-08:21:43"), 86400 + 8 * 3600 + 21 * 60 + 43);
  for (const x of ["", "x", "1:2:3:4", null, "-1:00"]) assert.equal(parseEtime(x), null, String(x));
});

test("Herdr's age from herdrPs (the parent's ps line, ---, every process's): the parent when it is Herdr, else the one Herdr app among all; unsure: null", () => {
  const all = "   01:00 /usr/sbin/cron\n 00:12 /Applications/Herdr.app/Contents/MacOS/Herdr\n 5-00:00:00 /Users/a/.local/bin/herdr-core\n";
  assert.equal(herdrAge(` 00:09 /Applications/Herdr.app/Contents/MacOS/Herdr\n---\n${all}`), 9);
  assert.equal(herdrAge(` 03:00 /Users/a/.local/bin/herdr-core\n---\n${all}`), 12);
  assert.equal(herdrAge(" 00:01 herdr-app\n---\n"), 1);
  const two = `${all} 00:30 /Applications/Herdr.app/Contents/MacOS/Herdr\n`;
  assert.equal(herdrAge(` 03:00 /bin/sh\n---\n${two}`), null, "two apps: unsure");
  assert.equal(herdrAge(""), null);
  assert.equal(herdrAge(null), null);
});

test("launch: waits for the pids and every live session's first read, at most LAUNCH.wait; only right after Herdr started (an older Herdr means a reinstall or a layout switch)", () => {
  const base = { now: 1000, boot: 0, appAgeAtBoot: 3, pidsOk: true, live: ["a", "b"], read: new Set(["a", "b"]) };
  assert.equal(launchDue(base), "go");
  assert.equal(launchDue({ ...base, pidsOk: false }), "wait");
  assert.equal(launchDue({ ...base, read: new Set(["a"]) }), "wait");
  assert.equal(launchDue({ ...base, read: new Set(["a"]), now: LAUNCH.wait + 1 }), "skip", "too late: skipped");
  assert.equal(launchDue({ ...base, appAgeAtBoot: LAUNCH.appAge + 1 }), "skip", "a reinstall or a layout switch");
  assert.equal(launchDue({ ...base, appAgeAtBoot: null }), "skip", "Herdr's age unknown: fail closed");
  assert.equal(launchDue({ ...base, appAgeAtBoot: undefined }), "wait", "still asking");
  assert.equal(launchDue({ ...base, appAgeAtBoot: undefined, now: LAUNCH.wait + 1 }), "skip");
});

test("shownNow: the shown session's id when it is another than before", () => {
  const live = [{ id: "a", shown: false }, { id: "b", shown: true }];
  assert.equal(shownNow(live, null), "b");
  assert.equal(shownNow(live, "b"), null);
  assert.equal(shownNow([{ id: "a", shown: false }], "b"), null, "nothing shown: no change");
});

test("Open on launch, last: the first of equal shownAt wins; a shownAt that is not above 0 is never shown", () => {
  const last = (list) => startupTarget("last", list, statusModelOfBuildStatus, null, [])?.id ?? null;
  assert.equal(last([S("a", "t1", "idle", 5), S("b", "t2", "idle", 5)]), "a", "a tie keeps the first");
  for (const at of [undefined, null, NaN, -1, 0, "0"]) assert.equal(last([S("a", "t1", "idle", at)]), null, String(at));
  assert.equal(last([S("a", "t1", "idle", "7"), S("b", "t2", "idle", 6)]), "a", "a numeric string compares as a number");
  assert.equal(last([S("a", "", "idle", 9), S("b", "t2", "idle", 1)]), "b", "no tab: never");
  assert.equal(startupTarget("last", [S("a", "t1", "idle", 9)], statusModelOfBuildStatus, "t1", []), null, "the focused tab has its session");
  assert.equal(startupTarget("last", [], statusModelOfBuildStatus, "t9", [{ labels: { "herdr.tab": "t9" } }, null]), null, "no agent there: nothing to open");
  const one = [S("a", "t1", "idle", 5)];
  assert.equal(startupTarget("last", one, statusModelOfBuildStatus, "t9", [{ labels: { "herdr.tab": "t9" } }, term("t9", "zsh")])?.id, "a",
    "a focused tab with no agent on it does not hold back the last session");
  assert.equal(startupTarget("last", one, statusModelOfBuildStatus, "t9", [term("t9", "claude")]), null, "an agent terminal on the focused tab does");
});

test("the theme key flips what is shown: dark shown gives light, light shown gives dark, unknown counts as Patchbay's dark", () => {
  assert.equal(flippedAppearance(true), "light");
  assert.equal(flippedAppearance(false), "dark");
  assert.equal(flippedAppearance(undefined), "light");
});
