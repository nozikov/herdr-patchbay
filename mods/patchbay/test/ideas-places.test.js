import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";



const { among, inPlace, placesOf, projectOfPlace } = await import("../lib/ideas-places.js");
const { sizesOf, findWidth } = await import("../ui/ideas.js");
const NOW = 1_700_000_000_000;
const CONFIG = { worlds: [{ id: "same", name: "World", hue: 1, projects: [{ id: "same", name: "Project" }, { id: "b", name: "" }] }, { id: "idle", name: "Idle", hue: 2, projects: [{ id: "c", name: "C" }] }] };
const row = (id, projectId, over = {}) => ({ id, title: id, body: "", project: projectId, projectId, at: NOW, byCoordinator: false, work: null, ...over });
const ROWS = [row("a", "same"), row("b", "b", { byCoordinator: true }), row("c", null), row("d", "b", { work: { state: "working" } })];
const ids = (rows) => rows.map((r) => r.id);

test("a world and a project of the same id are two places", () => {
  assert.deepEqual(ids(inPlace(ROWS, "w:same", CONFIG, NOW)), ["a", "b", "d"]);
  assert.deepEqual(ids(inPlace(ROWS, "p:same", CONFIG, NOW)), ["a"]);
  assert.equal(projectOfPlace(CONFIG, "w:same"), null, "a world takes no idea: an idea belongs to a project");
  assert.equal(projectOfPlace(CONFIG, "p:b").id, "b");
});

test("the places with ideas and how many of the found ones each has; a place without ideas is not there unless it is the chosen one", () => {
  const places = (picked) => placesOf(ROWS, ROWS.slice(0, 1), { config: CONFIG, now: NOW, picked }).map((p) => [p.id, p.count]);
  assert.deepEqual(places("all"), [["all", 1], ["work", 0], ["w:same", 1], ["p:same", 1], ["p:b", 0], ["none", 0]]);
  assert.ok(places("p:c").some(([id]) => id === "p:c"));
});

test("the search wants every word, in the title, the text or the project, whatever the case, with е for ё", () => {
  const rows = [row("x", "b", { title: "\u0401\u043b\u043a\u0430 shop", body: "Two\nlines", project: "patrons" })];
  for (const query of ["\u0435\u043b\u043a\u0430", "SHOP two", "patr lines", ""]) assert.equal(among(rows, { query }).length, 1, query);
  assert.equal(among(rows, { query: "shop three" }).length, 0);
});

test("one's own ideas and the coordinator's", () => {
  assert.deepEqual(ids(among(ROWS, { by: "co" })), ["b"]);
  assert.deepEqual(ids(among(ROWS, { by: "me" })), ["a", "c", "d"]);
});

test("the columns give way step by step as the window narrows", () => {
  assert.deepEqual([1132, 960, 900, 720, 700].map((w) => sizesOf(w)).map((s) => [s.places, s.list]), [[212, 440], [212, 440], [168, null], [168, null], [null, null]]);
  assert.deepEqual([1132, 640, 400].map(findWidth), [320, 230, 140]);
});
