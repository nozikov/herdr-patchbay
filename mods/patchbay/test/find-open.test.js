import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { tokens, lightOf } from "../lib/tokens.js";

const { default: Patchbay } = await import("../main.js");
const { FIND_WIDTH, FIND_CLOSED, FIND_FLIP, FIND_SHOW, FIND_SEEN, ROWS, LATE, findHeight } = await import("../roles/shared.js");

const NOW = Date.UTC(2026, 10, 29, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", density: "compact", worlds: [
  { id: "w", name: "W", hue: 210, projects: [{ id: "p", name: "P", folder: "/w/p" }] }] }), "/h");
const made = (fields = {}) => Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: CFG, store: null, pids: {},
  knownKeys: new Set(["claude"]), keysStart: NOW - 5000, published: {}, findId: null, ...fields });
const row = (id, tab, extra = {}) => ({ id, tab, address: "t1", state: "idle", projectId: "p", view: null, cwd: "/w/p", dir: "/w/p", agent: "claude", ...extra });

beforeEach(() => resetHost());

test("⌘⇧F opens Search everywhere as a non-modal dialog, 640 wide and as high as the density's fixed height, never content-sized", () => {
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1")] };
  H.focused = { tab: "tb1", terminal: "t1", cwd: "/w/p" };
  made().openFind(null);
  assert.equal(H.opened.length, 1);
  const spec = H.opened[0];
  const size = tokens(true, "compact", lightOf(H.settings)).size;
  assert.deepEqual([spec.mod, spec.kind, spec.modal, spec.width, spec.height], ["patchbay", "dialog", false, FIND_WIDTH, findHeight(size)]);
  assert.equal(spec.frame, "none", "the view draws its own border and corners, as Settings, Tasks and History do");
  assert.equal(spec.at, undefined);
});

test("the window's props: role find, the tab asked for, the rows with their folder, the focused session's file scope and id, boot = the keys copy's start, openedAt = now", () => {
  H.shared[ROWS] = { boot: NOW, rows: [row("s1", "tb1", { dir: "/w/p/.worktrees/x" })] };
  H.focused = { tab: "tb1", terminal: "t1", cwd: "/w/p" };
  const v = made();
  v.openFind("sessions");
  const p = H.opened[0].props;
  assert.deepEqual([p.role, p.tab, p.sessionId, p.boot, p.openedAt, p.lang, p.dark, p.density], ["find", "sessions", "s1", NOW - 5000, NOW, CFG.language, true, "compact"]);
  assert.deepEqual(p.rows, [{ id: "s1", tab: "tb1", state: "idle", agent: "claude", cwd: "/w/p", dir: "/w/p/.worktrees/x" }]);
  assert.equal(p.scope.projectId, "p");
  assert.equal(p.scope.folders[0].dir, "/w/p");
});

test("a focused shell outside every project: no scope and no session, the window still opens", () => {
  H.focused = { tab: "shell", cwd: "/elsewhere" };
  made().openFind(null);
  const p = H.opened[0].props;
  assert.deepEqual([p.role, p.tab, p.scope, p.sessionId], ["find", null, null, null]);
});

test("⌘⇧F again while the window is open publishes a flip of «Outside git» and opens nothing", () => {
  const v = made();
  v.openFind(null);
  v.openFind(null);
  assert.equal(H.opened.length, 1);
  assert.deepEqual(H.closed, []);
  assert.deepEqual(H.shared[FIND_FLIP], { at: NOW });
  assert.equal(H.shared[FIND_SHOW], undefined);
});

test("⌘K while the window is open asks it to show «Sessions» and opens nothing", () => {
  const v = made();
  v.openFind(null);
  v.openFind("sessions");
  assert.equal(H.opened.length, 1);
  assert.deepEqual(H.shared[FIND_SHOW], { tab: "sessions", at: NOW });
  assert.equal(H.shared[FIND_FLIP], undefined);
});

test("once the window has closed, the key opens a new one", () => {
  const v = made();
  v.openFind(null);
  H.shared[FIND_CLOSED] = { id: v.findId };
  v.openFind("sessions");
  assert.equal(H.opened.length, 2);
  assert.equal(H.opened[1].props.tab, "sessions");
  assert.equal(H.shared[FIND_SHOW], undefined);
});

test("a window that vanished without its close role running: an ask it never answers within LATE lets the next key open a new one", () => {
  const v = made();
  v.openFind(null);
  v.openFind("sessions");
  mock.timers.tick(LATE / 2);
  v.openFind(null);
  assert.equal(H.opened.length, 1, "a quick second press still asks");
  mock.timers.tick(LATE);
  v.openFind("sessions");
  assert.equal(H.opened.length, 2);
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(v.findId, "ov2");
  assert.equal(H.opened[1].props.tab, "sessions");
});

test("a live window answers each ask with FIND_SEEN, so later keys keep asking it and open nothing", () => {
  const v = made();
  v.openFind(null);
  v.openFind(null);
  H.shared[FIND_SEEN] = { id: v.findId, at: Date.now() };
  mock.timers.tick(2 * LATE);
  v.openFind("sessions");
  H.shared[FIND_SEEN] = { id: v.findId, at: Date.now() };
  mock.timers.tick(2 * LATE);
  v.openFind(null);
  assert.equal(H.opened.length, 1);
  assert.deepEqual(H.closed, []);
});

test("an answer from another window does not count for this one", () => {
  const v = made();
  v.openFind(null);
  v.openFind(null);
  H.shared[FIND_SEEN] = { id: "elsewhere", at: Date.now() };
  mock.timers.tick(2 * LATE);
  v.openFind(null);
  assert.equal(H.opened.length, 2);
});

test("nothing opens role jump any more: ⌘K and the brand button go to Search everywhere", () => {
  const v = made();
  v.openFind("sessions");
  assert.ok(H.opened.every((o) => o.props.role !== "jump"));
  assert.equal(typeof v.jump, "undefined");
});

test("sessionRow: a session's place is its folder, the worktree before the cwd", async () => {
  const { sessionRow } = await import("../roles/find.js");
  assert.equal(sessionRow({ id: "s", dir: "/w/p/.worktrees/x", cwd: "/w/p/.worktrees/x/src", project: "P" }).where, "/w/p/.worktrees/x");
  assert.equal(sessionRow({ id: "s", cwd: "/w/p", project: "P" }).where, "/w/p");
  assert.equal(sessionRow({ id: "s", project: "P" }).where, "P");
  assert.equal(sessionRow({ id: "s", dir: "/Users/me/w/p", project: "P" }, "/Users/me").where, "~/w/p", "the home folder shortens to ~, as on file rows");
  assert.equal(sessionRow({ id: "s", cwd: "/Users/me", project: "P" }, "/Users/me").where, "~");
  assert.equal(sessionRow({ id: "s", cwd: "/Users/meow/p" }, "/Users/me").where, "/Users/meow/p");
});
