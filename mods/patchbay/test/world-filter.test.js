import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, resetHost } from "./stubs/ui.mjs";
import { parseStore, serializeStore } from "../lib/store.js";
import { worldFilter, ALL_WORLDS, NO_WORLD } from "../lib/world-filter.js";
import { tk, tr, cx, has, CFG, S, handlers, model, draw } from "./sidebar-kit.mjs";

const { railWorld } = await import("../ui/world-pick.js");
const { default: Patchbay } = await import("../main.js");
const EQUINOX = { worldId: "fw", projectId: "be" };
const LIST = [S("a", "waiting", 1), S("b", "waiting", 2, EQUINOX), S("c", "idle", 3, { worldId: null, projectId: null }),
  S("k", "idle", 4, { worldId: null, projectId: null, coordinates: "fw" }), S("x", "waiting", 5, { ...EQUINOX, archived: true })];
const ids = (picked, list = LIST) => worldFilter(list, CFG, picked).sessions.map((s) => s.id);
const waitsOf = (world) => Object.fromEntries(world.worlds.map((w) => [w.id, w.waits]));

test("a chosen world shows its sessions and its coordinator; without a choice all are shown", () => {
  assert.deepEqual(ids("fw"), ["b", "k"]);
  assert.deepEqual(ids("sh"), ["a"]);
  assert.deepEqual(ids(NO_WORLD), ["c"]);
  assert.deepEqual(ids(undefined), ["a", "b", "c", "k"]);
});

test("a world that is gone from the settings gives all worlds back", () => {
  const { world, sessions } = worldFilter(LIST, CFG, "removed");
  assert.equal(world.picked, ALL_WORLDS);
  assert.equal(sessions.length, 4);
  assert.deepEqual(ids(NO_WORLD, [S("g", "idle", 1, { worldId: "removed", projectId: "removed" })]), ["g"]);
});

test("whoever waits in a hidden world is counted, and so is a coordinator with questions at rest", () => {
  const asking = S("q", "idle", 6, { worldId: null, projectId: null, coordinates: "fw", asks: { n: 2, text: "?", at: 1 } });
  const { world } = worldFilter([...LIST, asking], CFG, "sh");
  assert.deepEqual(waitsOf(world), { sh: 1, fw: 2, [NO_WORLD]: 0 });
  assert.equal(world.waiting, 3);
  assert.equal(world.elsewhere, 2);
  assert.equal(worldFilter([...LIST, asking], CFG, null).world.elsewhere, 0, "nothing is hidden, nothing to warn about");
});

test("«Other» is offered only when a session has no world, or while it is the choice", () => {
  const settled = LIST.filter((s) => s.id !== "c");
  assert.ok(!(NO_WORLD in waitsOf(worldFilter(settled, CFG, null).world)));
  assert.ok(NO_WORLD in waitsOf(worldFilter(settled, CFG, NO_WORLD).world));
});

test("the choice survives a restart; rubbish in its place is dropped", () => {
  const kept = (statusWorld) => parseStore(serializeStore(parseStore(JSON.stringify({ version: 1, records: {}, ui: { statusWorld } }), null)), null).ui.statusWorld;
  assert.equal(kept("fw"), "fw");
  assert.equal(kept(NO_WORLD), NO_WORLD);
  for (const bad of ["", 7, null, {}]) assert.equal(kept(bad), undefined);
});

const statusModel = (picked, by = "state") => ({ ...model("status", LIST), by, world: worldFilter(LIST, CFG, picked).world });

test("the head of «Status» has one button with the world's mark; «Worlds» has none", () => {
  draw(model("worlds"));
  assert.ok(!state.ids.includes("pb-world-pick"));
  draw(statusModel("sh"));
  assert.ok(state.ids.includes("pb-world-pick") && !state.ids.includes("pb-worlds"));
  assert.ok(has("tooltip", `Ashdown${tr("sep")}${tr("status.world.elsewhere", { n: 1 })}`));
  assert.ok(!state.ids.includes("pb-view-state"), "no view switch in the head");
});

test("the dot never covers the small square of a world without a picture; on a picture it sits at the corner", () => {
  const { world } = worldFilter(LIST, CFG, "sh");
  const edges = () => state.calls.filter((x) => x[0] === "top").map((x) => x[1]);
  reset();
  railWorld(world, tk, tr, handlers());
  assert.deepEqual(edges(), [-6]);
  reset();
  railWorld({ ...world, worlds: world.worlds.map((w) => ({ ...w, pic: "p.png" })) }, tk, tr, handlers());
  assert.deepEqual(edges(), [-3]);
});

test("the open list has every world and «By project»; a press picks the world or turns the view", () => {
  const log = [];
  draw(statusModel("sh"), { worldsOpen: true }, handlers(log));
  for (const id of [ALL_WORLDS, "sh", "fw", NO_WORLD]) assert.ok(state.ids.includes(`pb-world-${id}`), id);
  state.clicks["pb-world-fw"]({}, cx);
  state.clicks["pb-view-project"]({}, cx);
  draw(statusModel("sh", "project"), { worldsOpen: true }, handlers(log));
  state.clicks["pb-view-project"]({}, cx);
  assert.deepEqual(log, [["pickWorld", "fw"], ["statusView", "project"], ["statusView", "state"]]);
});

test("the narrow panel shows the chosen world, and a press gives all worlds back; with all worlds there is no mark", () => {
  const log = [];
  reset();
  assert.deepEqual(railWorld(worldFilter(LIST, CFG, null).world, tk, tr, handlers(log)), []);
  railWorld(worldFilter(LIST, CFG, "fw").world, tk, tr, handlers(log));
  state.clicks["pb-rail-world"]({}, cx);
  assert.deepEqual(log, [["pickWorld", ALL_WORLDS]]);
});

test("the sidebar: a choice filters both views and the narrow panel, not the count on the tab nor what others ask for", (ctx) => {
  const home = mkdtempSync(join(tmpdir(), "pb-world-filter-"));
  ctx.after(() => rmSync(home, { recursive: true }));
  resetHost({ appHome: home, spaces: [], terminals: [] });
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CFG, tab: "status", opened: {}, pids: {}, live: [],
    last: new Map(), logs: new Map(), store: { version: 1, records: {}, ui: {} }, worldsOpen: true, listed: () => LIST, flush: async () => {} });
  const quiet = { notify() {}, spawn: (f) => f() };
  const shownIds = () => v.model().sidebar.status.groups.flatMap((g) => [...g.rows, ...(g.folded ?? [])].map((r) => r.sessionId)).sort();
  v.setStatusWorld("fw", quiet);
  assert.equal(v.worldsOpen, false);
  assert.equal(v.store.ui.statusWorld, "fw");
  assert.deepEqual(shownIds(), ["b"]);
  assert.equal(v.model().sidebar.lead.row.sessionId, "k", "the coordinator of the chosen world stands above the list");
  assert.equal(v.model().sidebar.waiting, 2);
  assert.deepEqual(v.model().railStatus().groups[0].rows.map((r) => r.sessionId), ["b"]);
  assert.equal(v.status(LIST).count, 2, "the next waiting one is looked for in all worlds");
  v.setStatusView("project", quiet);
  assert.deepEqual(shownIds(), ["b"]);
});
