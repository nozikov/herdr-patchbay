import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { setWorld } from "../lib/worlds.js";
import { isPictureName, newPictureName } from "../lib/world-mark.js";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { railModel } from "../lib/rail.js";
import { tabsShare, worldsShare } from "../lib/tabs.js";
import { sessionCards } from "../lib/parked.js";
import { boardWorlds } from "../lib/tasks.js";
import { projectChoices } from "../lib/new-session.js";
import { moveRows } from "../lib/menu.js";
import { ideaRows } from "../lib/ideas.js";
import { jumpRows } from "../lib/jump.js";

const { worldMark, worldCell } = await import("../ui/kit.js");
const { segmented } = await import("../ui/controls.js");
const { railView } = await import("../ui/rail.js");
const NAME = "w-1-a.png", PIC = `data/patchbay/world-pictures/${NAME}`;
const RAW = JSON.stringify({ worlds: [{ id: "sh", name: "Ashdown", hue: 305, picture: NAME, projects: [{ id: "p", name: "p", folder: "~/p" }] },
  { id: "os", name: "Open", hue: 210, projects: [{ id: "q", name: "q", folder: "~/q" }] }] });
const CFG = parseConfig(RAW, "/Users/me");
const session = (id, worldId, projectId) => ({ id, tab: `t-${id}`, worldId, projectId, name: id, state: "waiting", lastAt: 1, cwd: "/Users/me/p" });
const SESSIONS = [session("one", "sh", "p"), session("two", "os", "q")];
const tk = tokens(true);
const has = (name, ...args) => state.calls.some((c) => c[0] === name && JSON.stringify(c.slice(1)) === JSON.stringify(args));

test("a world with a picture is drawn by it at 16 px; without one the square stays, with no picture asked", () => {
  reset(); worldMark(305, tk, PIC);
  assert.deepEqual(state.images, [PIC]);
  assert.ok(has("size", 16) && !has("bg", tk.channel(305)));
  reset(); worldMark(305, tk);
  assert.deepEqual(state.images, []);
  assert.ok(has("size", 8) && has("bg", tk.channel(305)));
});

test("a list where some world has a picture gives every mark the same cell; without pictures it is as before", () => {
  reset(); worldCell({ hue: 210 }, true, tk);
  assert.ok(has("w", 16));
  reset(); worldCell({ hue: 210 }, false, tk);
  assert.ok(!has("w", 16));
});

test("the picture reaches every model that draws a world, and a world without one adds no field", () => {
  const pics = (rows) => rows.map((r) => r.pic);
  const rows = buildStatus(SESSIONS, CFG).groups.flatMap((g) => g.rows);
  const models = {
    worlds: buildSidebar(SESSIONS, CFG, null), status: rows, rail: railModel(buildStatus(SESSIONS, CFG)).groups[0].sessions,
    byProject: buildStatus(SESSIONS, CFG, { by: "project" }).groups, cards: sessionCards(SESSIONS, CFG), choices: projectChoices(CFG),
    move: moveRows(CFG, "p").filter((r) => r.kind === "world"), jump: jumpRows(SESSIONS, CFG), share: worldsShare(CFG), tabs: Object.values(tabsShare(SESSIONS, CFG, tk.channel)),
    ideas: ideaRows([{ id: "a", title: "a", projectId: "p", at: 2 }, { id: "b", title: "b", projectId: "q", at: 1 }], CFG),
    boards: boardWorlds({ columns: [{ cards: [{ worldId: "sh" }, { worldId: "os" }] }] }, CFG.worlds, "Other"),
  };
  for (const [name, list] of Object.entries(models)) {
    const mine = list.filter((x) => x.pic), others = list.filter((x) => !x.pic);
    assert.deepEqual(pics(mine), [PIC], name);
    assert.ok(others.length > 0 && others.every((x) => !Object.hasOwn(x, "pic")), name);
  }
});

test("the rail and the world buttons draw the picture", () => {
  reset(); railView(railModel(buildStatus(SESSIONS, CFG)), tk, "en", new Proxy({}, { get: () => () => {} }));
  assert.deepEqual(state.images, [PIC]);
  reset(); segmented("x", [["sh", "Ashdown", false, PIC], ["os", "Open", true]], "os", () => {}, tk);
  assert.deepEqual(state.images, [PIC]);
});

test("a world keeps only a name we made; null takes it away", () => {
  const other = newPictureName(1766400000000, 0.123456);
  assert.ok(isPictureName(other) && isPictureName(newPictureName(1, 0)));
  assert.equal(JSON.parse(setWorld(RAW, "os", "picture", other)).worlds[1].picture, other);
  assert.ok(!("picture" in JSON.parse(setWorld(RAW, "sh", "picture", null)).worlds[0]));
  for (const bad of ["../x.png", "https://example.com/a.png", "", 5]) assert.throws(() => setWorld(RAW, "sh", "picture", bad));
});
