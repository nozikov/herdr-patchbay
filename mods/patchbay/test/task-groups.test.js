import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, toggleView, OTHER } from "../lib/tree.js";
import { parseStore } from "../lib/store.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "sh", name: "Ashdown", projects: [
  { id: "patrons", name: "patrons", folder: "~/p" }, { id: "prints", name: "prints", folder: "~/q" }] }] }), "/Users/a");

const S = (id, projectId, task, state, lastAt = 1) => ({ id, agent: "claude", name: id, task, worldId: "sh", projectId,
  cwd: "/Users/a/p", branch: null, lastAt, state, archived: false, children: [], question: null });
const groupsOf = (worlds, projectId) => worlds.flatMap((w) => w.projects).find((p) => p.id === projectId).items.filter((i) => i.kind === "group");

test("a task group is open by default and counts its sessions by state", () => {
  const [g] = groupsOf(buildSidebar([S("a", "patrons", "T-1", "waiting"), S("b", "patrons", "T-1", "working"), S("c", "patrons", "T-1", "idle")], CFG, "patrons"), "patrons");
  assert.equal(g.open, true);
  assert.deepEqual(g.counts, { waiting: 1, working: 1, done: 0 });
});

test("a folded group is keyed by project and task, so the same task in another project stays open", () => {
  const all = [S("a", "patrons", "T-1", "idle"), S("b", "patrons", "T-1", "idle"), S("c", "prints", "T-1", "idle"), S("d", "prints", "T-1", "idle")];
  const w = buildSidebar(all, CFG, "patrons", [], { openedProjects: ["prints"], collapsedGroups: ["patrons:T-1"] });
  assert.equal(groupsOf(w, "patrons")[0].open, false);
  assert.equal(groupsOf(w, "prints")[0].open, true);
});

test("groups of the Other project fold under its own key", () => {
  const lost = (id) => ({ ...S(id, "nowhere", "T-9", "idle"), worldId: null });
  const w = buildSidebar([lost("a"), lost("b")], CFG, null, [], { collapsedGroups: [`${OTHER}:T-9`] });
  const other = w.find((x) => x.id === null).projects[0];
  assert.equal(other.items[0].open, false);
});

test("toggleView folds a group into collapsedGroups and opens it back", () => {
  const folded = toggleView({}, "group", "patrons:T-1", true);
  assert.deepEqual(folded.collapsedGroups, ["patrons:T-1"]);
  assert.deepEqual(toggleView(folded, "group", "patrons:T-1", false).collapsedGroups, []);
});

test("the store keeps folded groups and an old store without them folds nothing", () => {
  const text = (ui) => JSON.stringify({ version: 1, records: {}, ui });
  assert.deepEqual(parseStore(text({ collapsedGroups: ["patrons:T-1", 7] })).ui.collapsedGroups, ["patrons:T-1"]);
  assert.deepEqual(parseStore(text({})).ui.collapsedGroups ?? [], []);
});
