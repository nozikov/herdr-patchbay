import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus, pinnedSessions } from "../lib/tree.js";
import { glyphOf } from "../lib/glyph.js";
import { peekModel, peekRow, PEEK_STARTED } from "../lib/peek.js";
import { placeItems, moveRows } from "../lib/menu.js";
import { coordinatorsOf } from "../lib/coordinator.js";
import { jumpRows } from "../lib/jump.js";
import { tabsShare, tabPlaces } from "../lib/tabs.js";

const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: false }, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", folder: "/b" }, { id: "front", name: "front", folder: "/f" }] },
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", folder: "/p" }] }] }), "/Users/a");
const S = (id, state, place, lastAt = 1) => ({ id, agent: "claude", name: `n-${id}`, task: null, cwd: "/x", branch: null, lastAt, state,
  blocking: false, archived: false, question: null, shown: false, tab: `t${id}`, ...place });
const inProject = (worldId, projectId) => ({ worldId, projectId });
const coordinating = (worldId) => ({ worldId, projectId: null, coordinates: worldId });

test("a coordinator belongs to its world, not to a project: it stands in the world's own list, never under a project or in «Другое»", () => {
  const worlds = buildSidebar([S("c", "working", coordinating("fw")), S("a", "idle", inProject("fw", "backend"))], CFG, null);
  const fw = worlds.find((w) => w.id === "fw");
  assert.deepEqual(fw.coordinators.map((s) => s.id), ["c"]);
  assert.deepEqual(fw.projects.flatMap((p) => p.items.map((i) => i.session.id)), ["a"]);
  assert.equal(worlds.some((w) => w.id === null), false);
});

test("a world whose only live session is its coordinator is still listed, or the coordinator could not be reached", () => {
  const worlds = buildSidebar([S("c", "idle", coordinating("sh"))], CFG, null);
  assert.deepEqual(worlds.map((w) => w.id), ["sh"]);
  assert.deepEqual(worlds[0].projects, []);
});

test("a folded world counts its coordinator like any session, so its counter and dot do not hide a waiting coordinator", () => {
  const worlds = buildSidebar([S("c", "waiting", coordinating("fw")), S("a", "working", inProject("fw", "front"))], CFG, null, [], { collapsedWorlds: ["fw"] });
  assert.deepEqual(worlds[0].counts, { waiting: 1, working: 1, done: 0 });
});

test("a world without a coordinator keeps its old shape, so the existing pictures do not change", () => {
  const [w] = buildSidebar([S("a", "idle", inProject("sh", "patrons"))], CFG, null);
  assert.equal(Object.hasOwn(w, "coordinators"), false);
});

test("a coordinator of a world that is no longer in the config goes to «Другое» like any session without a place", () => {
  const worlds = buildSidebar([S("c", "idle", coordinating("gone"))], CFG, null);
  assert.deepEqual(worlds.map((w) => w.id), [null]);
});

test("in «Статус» a coordinator's plate carries its world's name and channel where a project's name normally stands", () => {
  const status = buildStatus([S("c", "working", coordinating("fw")), S("a", "working", inProject("sh", "patrons"))], CFG);
  const rows = status.groups.find((g) => g.id === "working").rows;
  assert.deepEqual(rows.map((r) => [r.sessionId, r.project, r.hue]), [["c", "Eastley", 250], ["a", "patrons", 305]]);
});

test("in «Статус» by project a coordinator gets its world's own group, named and coloured by the world, never «Другое»", () => {
  const { groups } = buildStatus([S("c", "working", coordinating("fw")), S("a", "working", inProject("fw", "backend"))], CFG, { by: "project" });
  const world = groups.find((g) => g.key === "w:fw");
  assert.deepEqual([world.project, world.hue, world.rows.map((r) => r.sessionId)], ["Eastley", 250, ["c"]]);
  assert.equal(world.rows[0].coordinates, "fw");
  assert.equal(groups.some((g) => g.project === "sidebar.other"), false);
});

test("search and the tab list name a coordinator's world where a session names its project", () => {
  const c = { ...S("c", "idle", coordinating("fw")), tab: "tc" };
  assert.equal(jumpRows([c], CFG)[0].project, "Eastley");
  assert.equal(tabsShare([c], CFG, () => null).tc.project, "Eastley");
});

test("the tab strip names a coordinator's tab by its world, not its folder, so the chip reads the world's name", () => {
  const c = { ...S("c", "idle", coordinating("fw")), tab: "tc", cwd: "/Users/a/.herdr/coordinators/fw" };
  assert.deepEqual(tabPlaces([c], [], CFG).tc, { key: "c:fw", label: "Eastley", wt: false });
});

test("a coordinator's menu offers neither a move nor a clean slate until its agent can start a fresh conversation", () => {
  const rows = moveRows(CFG, null);
  assert.deepEqual(placeItems({ coordinates: "fw" }, rows), []);
  assert.deepEqual(placeItems({ coordinates: "fw" }, rows, true), ["cleanSlate"]);
  assert.deepEqual(placeItems({ projectId: "backend" }, rows), ["move"]);
  assert.deepEqual(placeItems({ projectId: "backend" }, []), []);
  assert.deepEqual(placeItems(undefined, rows), ["move"]);
});

test("a pinned coordinator is labelled with its world, as a pinned session is with its project: it has no project, and «Другое» would hide whose it is", () => {
  const pinned = pinnedSessions([S("c", "idle", { ...coordinating("fw"), pinnedAt: 1 }), S("a", "idle", { ...inProject("sh", "patrons"), pinnedAt: 2 })], CFG);
  assert.deepEqual(pinned.map((s) => [s.id, s.project]), [["c", "Eastley"], ["a", "patrons"]]);
});

test("a coordinator's light is its own glyph whatever agent runs it, so it is never taken for one more chat of that agent", () => {
  const OWN = "mods/patchbay/icons/coordinator.svg";
  assert.equal(glyphOf({ key: "claude", icon: "icons/claude.svg", coordinator: true }), OWN);
  assert.equal(glyphOf({ key: "codex", icon: "icons/codex.svg", coordinator: true }), OWN);
  assert.equal(glyphOf({ key: "claude", icon: "icons/claude.svg" }), "icons/claude.svg");
});

const word = (key) => key;
const started = (name, state) => ({ name, state, program: { key: "claude", icon: "icons/claude.svg" } });

test("a coordinator's hover card lists the sessions it started, those that wait for the owner first: one look tells where the work stands across the projects", () => {
  const c = { ...S("c", "done", coordinating("fw")), said: "Migration is ready.", started: [started("api", "working"), started("migration", "done"), started("screen", "waiting"), started("docs", "idle")] };
  const card = peekModel(c, peekRow(c, CFG, word), word, "/Users/a");
  assert.equal(card.project, "Eastley");
  assert.deepEqual(card.items.map((x) => [x.kind, x.name, x.state]), [["self", "n-c", "done"], ["child", "screen", "waiting"], ["child", "api", "working"], ["child", "migration", "done"], ["child", "docs", "idle"]]);
  assert.equal(card.items[0].text, "Migration is ready.");
  assert.equal(card.more, null);
});

test("a coordinator's hover card does not print its folder: every coordinator lives in Patchbay's own folder, which says nothing about the work", () => {
  const c = { ...S("c", "idle", coordinating("fw")), cwd: "/Users/a/.herdr/coordinators/fw", started: [] };
  assert.equal(peekModel(c, peekRow(c, CFG, word), word, "/Users/a").items[0].cwd, null);
  const plain = { ...S("a", "idle", inProject("fw", "backend")), cwd: "/Users/a/b" };
  assert.equal(peekModel(plain, peekRow(plain, CFG, word), word, "/Users/a").items[0].cwd, "~/b");
});

test("a coordinator with more sessions than the card holds shows one fewer and the count of the rest, so the card keeps its height", () => {
  const many = Array.from({ length: PEEK_STARTED + 2 }, (_x, i) => started(`s${i}`, "working"));
  const c = { ...S("c", "working", coordinating("fw")), started: many };
  const card = peekModel(c, peekRow(c, CFG, word), word, "/Users/a");
  assert.equal(card.items.length, 1 + PEEK_STARTED - 1);
  assert.equal(card.more, "peek.more");
});

test("a pinned coordinator keeps its light on its world's head, uncounted like any pinned session: without the light the head would offer to start a second one", () => {
  const pinned = { ...S("c", "waiting", coordinating("fw")), pinnedAt: 1 };
  const [w] = buildSidebar([pinned, S("a", "working", inProject("fw", "backend"))], CFG, null);
  assert.deepEqual(w.coordinators.map((s) => s.id), ["c"]);
  assert.deepEqual(w.counts, { waiting: 0, working: 1, done: 0 });
});

test("coordinatorsOf gives only live coordinators of that world, the most recently active first", () => {
  const coord = (id, lastAt, tab) => ({ id, lastAt, tab, coordinates: "fw" });
  const list = [coord("a", 5, "t1"), coord("b", 9, "t2"), { ...coord("z", 20, null) }, { ...coord("o", 30, "t3"), coordinates: "sh" }];
  assert.deepEqual(coordinatorsOf(list, "fw").map((s) => s.id), ["b", "a"]);
});
