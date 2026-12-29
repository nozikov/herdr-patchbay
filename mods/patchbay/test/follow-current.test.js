import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, followCurrent, toggleFollow, toggleFollowWorld, followedView } from "../lib/tree.js";

const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: true }, worlds: [
  { id: "w", name: "W", projects: [
    { id: "pb", name: "pb", folder: "~/p/pb" },
    { id: "fw", name: "fw", folder: "~/p/fw" } ] },
  { id: "own", name: "Own", projects: [{ id: "vpn", name: "vpn", folder: "~/p/vpn" }] } ] }), "/Users/a");

const S = (id, projectId) => ({
  id, agent: "claude", name: id, task: null, worldId: "w", projectId, cwd: `/Users/a/p/${projectId}`, cwdExists: true,
  branch: null, lastAt: 1, state: "idle", blocking: false, position: "tab", archived: false, children: [], question: null,
});

const opened = (follow, stored = {}) => {
  const w = buildSidebar([S("a", "pb"), S("b", "fw")], CFG, follow.project, [], followedView(stored, follow));
  return Object.fromEntries(w[0].projects.map((p) => [p.key, p.open]));
};

test("switching to another project opens it and folds the one left, even if it was opened by hand", () => {
  let f = followCurrent(null, "pb");
  f = toggleFollow(f, "fw", false);
  assert.deepEqual(opened(f), { pb: true, fw: true });
  f = followCurrent(f, "fw");
  assert.deepEqual(opened(f), { pb: false, fw: true });
});

test("clicks between switches hold until the next switch", () => {
  let f = followCurrent(null, "pb");
  f = toggleFollow(f, "pb", true);
  assert.deepEqual(opened(followCurrent(f, "pb")), { pb: false, fw: false });
  assert.deepEqual(opened(followCurrent(f, "fw")), { pb: false, fw: true });
});

test("focus outside any project keeps the last current project", () => {
  const f = followCurrent(null, "pb");
  assert.equal(followCurrent(f, null), f);
  assert.deepEqual(opened(followCurrent(f, null)), { pb: true, fw: false });
});

test("projects folded by hand in the stored view do not stop the followed one from opening", () => {
  assert.deepEqual(opened(followCurrent(null, "fw"), { collapsedProjects: ["fw"] }), { pb: false, fw: true });
});

const S2 = (id, projectId, worldId) => ({ ...S(id, projectId), worldId });
const worlds = (follow, stored = {}) => {
  const w = buildSidebar([S2("a", "pb", "w"), S2("c", "vpn", "own")], CFG, follow.project, [], followedView(stored, follow));
  return Object.fromEntries(w.map((x) => [x.key, x.collapsed]));
};

test("switching into a project in a world folded by hand opens that world, and leaving it folds it back", () => {
  const stored = { collapsedWorlds: ["own"] };
  let f = followCurrent(null, "pb");
  assert.deepEqual(worlds(f, stored), { w: false, own: true });
  f = followCurrent(f, "vpn");
  assert.deepEqual(worlds(f, stored), { w: false, own: false });
  f = followCurrent(f, "pb");
  assert.deepEqual(worlds(f, stored), { w: false, own: true });
});

test("the current world folded by a click stays folded until the next switch", () => {
  let f = toggleFollowWorld(followCurrent(null, "vpn"), true);
  assert.deepEqual(worlds(f), { w: false, own: true });
  f = followCurrent(followCurrent(f, "pb"), "vpn");
  assert.deepEqual(worlds(f), { w: false, own: false });
});
