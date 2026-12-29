import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");

const CONFIG = { worlds: [{ id: "w", name: "Work", projects: [{ id: "p", name: "Shop", path: "/shop" }] }] };

function sidebar() {
  const v = Object.create(Patchbay.prototype);
  const later = [], spawned = [], saved = [];
  Object.assign(v, { config: CONFIG, store: { version: 1, records: {} }, dirty: false, editing: null });
  v.sessions = () => [{ id: "s1", name: "" }, { id: "s2", name: "Plan" }];
  v.publish = () => {};
  v.flush = async () => {};
  v.saveWorlds = (edit) => saved.push(edit);
  const cx = { notify() {}, spawn: (f) => spawned.push(f(cx)), timer: { after: (ms, f) => later.push([ms, f]) } };
  const runLater = (ms) => { for (const [, f] of later.filter(([at]) => at === ms)) f(cx); };
  return { v, cx, later, runLater, saved };
}

beforeEach(() => resetHost());

test("rename: the field holds the row's name (a session without one, its id), focused with all of it selected", () => {
  const { v, cx } = sidebar();
  v.startRename("session", "s1", cx);
  assert.equal(v.editing.state.value(), "s1");
  assert.deepEqual(v.editing.state.selected, { start: 0, end: 2 });
  v.startRename("world", "w", cx);
  assert.equal(v.editing.state.value(), "Work");
  v.startRename("world", "gone", cx);
  assert.equal(v.editing.kind, "world", "a row that is gone starts nothing");
});

test("rename: a blur before the field ever had the keyboard is the menu letting it go, not the owner leaving; a blur after it did ends the rename", () => {
  const { v, cx } = sidebar();
  v.startRename("session", "s2", cx);
  const ed = v.editing;
  ed.state.fire("blur", cx);
  assert.equal(v.editing, ed);
  ed.state.fire("focus", cx);
  ed.state.fire("blur", cx);
  assert.equal(v.editing, null);
});

test("rename: the keyboard is asked for again at 120 and 300 ms, once the popup has let it go; with none at 600 ms the field is not left open with nothing typing into it", () => {
  const { v, cx, later, runLater } = sidebar();
  v.startRename("session", "s2", cx);
  const ed = v.editing;
  assert.deepEqual(later.map(([ms]) => ms), [120, 300, 600]);
  runLater(120);
  runLater(300);
  assert.equal(ed.state.focusAsked, 3);
  runLater(600);
  assert.equal(v.editing, null);
  const kept = sidebar();
  kept.v.startRename("session", "s2", kept.cx);
  kept.v.editing.state.fire("focus", kept.cx);
  kept.runLater(300);
  kept.runLater(600);
  assert.equal(kept.v.editing.state.focusAsked, 1, "focused: not asked again");
  assert.notEqual(kept.v.editing, null, "focused: kept");
});

test("rename: one row at a time, so a second rename ends the first", () => {
  const { v, cx, runLater, saved } = sidebar();
  v.startRename("session", "s2", cx);
  const first = v.editing;
  v.startRename("project", "p", cx);
  assert.equal(v.editing.kind, "project");
  runLater(0);
  assert.equal(first.state.released, 1, "the first field is released");
  first.state.set_value("Late");
  first.state.fire("submit", cx);
  assert.equal(v.dirty, false, "its Enter saves nothing");
  assert.equal(saved.length, 0);
});

test("rename: Enter saves a session's name in the store; an unchanged or empty one saves nothing, so a shown log title is never pinned as a name", () => {
  const { v, cx } = sidebar();
  v.startRename("session", "s2", cx);
  v.editing.state.fire("submit", cx);
  assert.equal(v.dirty, false, "unchanged");
  v.startRename("session", "s2", cx);
  v.editing.state.set_value("   ");
  v.editing.state.fire("submit", cx);
  assert.equal(v.dirty, false, "empty");
  v.startRename("session", "s2", cx);
  v.editing.state.set_value("  Ship it ");
  v.editing.state.fire("submit", cx);
  assert.equal(v.editing, null);
  assert.equal(v.dirty, true);
  assert.equal(v.store.records.s2.name, "Ship it");
});

test("rename: a world's or a project's name goes to config.json through saveWorlds, the project found in its world; the store is left alone", () => {
  const { v, cx, saved } = sidebar();
  const raw = JSON.stringify(CONFIG, null, 2);
  v.startRename("project", "p", cx);
  v.editing.state.set_value("Store");
  v.editing.state.fire("submit", cx);
  v.startRename("world", "w", cx);
  v.editing.state.set_value("Home");
  v.editing.state.fire("submit", cx);
  assert.equal(saved.length, 2);
  assert.equal(JSON.parse(saved[0](raw)).worlds[0].projects[0].name, "Store");
  assert.equal(JSON.parse(saved[1](raw)).worlds[0].name, "Home");
  assert.equal(v.dirty, false);
});

test("endRename releases the field's state on the next turn (a timer of 0), never inside the field's own event", () => {
  const { v, cx, runLater } = sidebar();
  v.startRename("session", "s2", cx);
  const ed = v.editing;
  ed.state.fire("focus", cx);
  ed.state.fire("blur", cx);
  assert.equal(ed.state.released, 0);
  runLater(0);
  assert.equal(ed.state.released, 1);
});

test("saveWorlds: an edit the checks refuse leaves config.json as it is and throws nothing", async () => {
  const home = await mkdtemp(join(tmpdir(), "pb-rename-"));
  await mkdir(join(home, "data", "patchbay"), { recursive: true });
  const file = join(home, "data", "patchbay", "config.json");
  await writeFile(file, "{\n  \"worlds\": []\n}\n");
  resetHost({ home, appHome: home });
  const v = Object.create(Patchbay.prototype);
  const spawned = [];
  v.saveWorlds(() => { throw new Error("refused"); }, { spawn: (f) => spawned.push(f()) });
  await Promise.all(spawned);
  assert.equal(await readFile(file, "utf8"), "{\n  \"worlds\": []\n}\n");
  await rm(home, { recursive: true, force: true });
});

test("the click that ends a drag folds nothing: a header's toggle within DRAG_CLICK_MS of a drop is the drag's release", () => {
  const { v, cx } = sidebar();
  v.config = { worlds: [{ id: "a", name: "A", projects: [] }, { id: "b", name: "B", projects: [] }] };
  v.opened = { openedWorlds: [], openedProjects: [] };
  const at = (x, y) => ({ position: { x, y }, local_position: { x: 4, y: 4 }, bounds: { width: 200, height: 30 } });
  v.dragPress({ kind: "world", id: "a" }, at(10, 10));
  v.dragMove({ kind: "world", id: "b" }, at(10, 60), cx);
  v.dragEnd(cx);
  v.toggle("world", "a", false, cx);
  assert.equal(v.dirty, false);
  v.dragAt -= 250;
  v.toggle("world", "a", false, cx);
  assert.equal(v.dirty, true);
});

test("saveWorlds: a config folder that cannot be made (saveConfig's mkdir throws before any write) is absorbed, so the sidebar's spawned work never fails", async () => {
  const home = await mkdtemp(join(tmpdir(), "pb-rename-"));
  await writeFile(join(home, "data"), "a file where the data folder goes");
  resetHost({ home, appHome: home });
  const v = Object.create(Patchbay.prototype);
  const spawned = [];
  v.saveWorlds((raw) => raw, { spawn: (f) => spawned.push(f()) });
  await assert.doesNotReject(Promise.all(spawned));
  assert.equal(await readFile(join(home, "data"), "utf8"), "a file where the data folder goes");
  await rm(home, { recursive: true, force: true });
});
