import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStatus } from "../lib/tree.js";
import { railModel } from "../lib/rail.js";

const cfg = { sidebar: {}, worlds: [{ id: "sh", hue: 305, projects: [{ id: "p", name: "p" }] }, { id: "os", hue: 210, projects: [{ id: "q", name: "q" }] }] };
const session = (id, state, lastAt, over = {}) => ({ id, name: id, state, lastAt, worldId: "sh", projectId: "p", tab: `t${id}`, archived: false, ...over });
const ids = (rail) => rail.groups.map((g) => [g.id, g.sessions.map((s) => s.id)]);

test("rail: waiting first, then finished, then working; the free ones only as a number", () => {
  const status = buildStatus([session("w", "working", 3), session("d", "done", 2), session("a", "waiting", 1), session("i", "idle", 0),
    session("j", "idle", 0)], cfg);
  const rail = railModel(status);
  assert.deepEqual(ids(rail), [["waiting", ["a"]], ["done", ["d"]], ["working", ["w"]]]);
  assert.equal(rail.rest, 2);
});

test("rail: nobody waits, many work and finished (the screenshot case): still every busy session, no empty groups", () => {
  const rail = railModel(buildStatus([session("w1", "working", 3), session("w2", "working", 2), session("d", "done", 1)], cfg));
  assert.deepEqual(ids(rail), [["done", ["d"]], ["working", ["w1", "w2"]]]);
  assert.equal(rail.rest, 0);
});

test("rail: each tile knows its world colour, name and project for the tip, the shown one and whether it can open", () => {
  const status = buildStatus([session("a", "waiting", 1, { worldId: "os", projectId: "q", shown: true }), session("b", "waiting", 2, { tab: null })], cfg);
  const [a, b] = railModel(status).groups[0].sessions.sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual({ hue: a.hue, name: a.name, project: a.project, shown: a.shown, canOpen: a.canOpen }, { hue: 210, name: "a", project: "q", shown: true, canOpen: true });
  assert.equal(b.canOpen, false);
});

test("rail is drawn from the by-state Status: a by-project Status has no state groups and would leave the rail empty", () => {
  const sessions = [session("a", "waiting", 1)];
  assert.deepEqual(railModel(buildStatus(sessions, cfg, { by: "project" })).groups, []);
  assert.equal(railModel(buildStatus(sessions, cfg)).groups.length, 1);
});

test("rail: no status yet, nothing to draw", () => {
  assert.deepEqual(railModel(undefined), { groups: [], rest: 0, free: [] });
});

test("rail tile: hovering opens the same card as a Status row, with that row; leaving tells the sidebar the pointer left", async () => {
  await import("./stubs/hooks.mjs");
  const { state, reset } = await import("./stubs/ui.mjs");
  const { tokens } = await import("../lib/tokens.js");
  const { railView } = await import("../ui/rail.js");
  const status = buildStatus([session("a", "waiting", 1)], cfg);
  const calls = [];
  reset();
  railView(railModel(status), tokens(true), "en", { over: (key, on) => calls.push(["over", key, on]), peek: (row) => calls.push(["peek", row]), open() {} });
  state.on["pb-rail-s-a"].on_mouse_move({}, {});
  state.on["pb-rail-s-a"].on_hover(false, {});
  assert.deepEqual(calls, [["peek", status.groups[0].rows[0]], ["over", "s:a", false]]);
});

test("rail «+N»: folded it draws no free tiles; a click asks to unfold; unfolded the free ones follow as grey tiles, freshest first, with the same card", async () => {
  await import("./stubs/hooks.mjs");
  const { state, reset } = await import("./stubs/ui.mjs");
  const { tokens } = await import("../lib/tokens.js");
  const { railView } = await import("../ui/rail.js");
  const rail = railModel(buildStatus([session("old", "idle", 1), session("new", "idle", 5), session("w", "working", 3)], cfg));
  assert.deepEqual(rail.free.map((s) => s.id), ["new", "old"]);
  let asked = 0;
  const h = { over() {}, peek() {}, open() {}, railFree: () => asked++ };
  reset();
  railView(rail, tokens(true), "en", h);
  assert.ok(!state.ids.includes("pb-rail-s-old"));
  state.clicks["pb-rail-rest"]({}, {});
  assert.equal(asked, 1);
  reset();
  railView(rail, tokens(true), "en", h, true);
  assert.ok(state.ids.includes("pb-rail-s-new") && state.ids.includes("pb-rail-s-old"));
  assert.ok(state.calls.some((c) => c[0] === "tooltip" && c[1] === "Hide the free ones"));
});
