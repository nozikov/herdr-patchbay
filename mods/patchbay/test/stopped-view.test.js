import { S, CFG, model, draw, tr, c, has } from "./sidebar-kit.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { buildSidebar } from "../lib/tree.js";
import { boardCards, closedWord } from "../lib/parked.js";

const stopped = (id, cut, over = {}) => S(id, cut ? "waiting" : "idle", 5, { tab: null, outcome: "Тесты зелёные", asleep: { at: 4, stopped: true, cut }, ...over });
const slept = S("old", "idle", 5, { tab: null, outcome: "Тесты зелёные", asleep: { at: 4 } });

test("Status says in words that a session stopped, first of all when its work was cut", () => {
  draw(model("status", [stopped("a", true), stopped("b", false), slept]));
  assert.ok(state.texts.includes(tr("asleep.cut")));
  assert.ok(state.texts.includes(`${tr("asleep.stopped")} · Тесты зелёные`));
  assert.ok(state.texts.includes("Тесты зелёные"), "an ordinary sleeping one keeps its own words");
  assert.ok(has("tooltip", tr("asleep.tip.cut", { age: "" })) || state.calls.some(([k, text]) => k === "tooltip" && String(text).startsWith("Агент остановился посреди работы")));
});

test("Worlds shows the word instead of the age, in the colour of waiting only for cut work", () => {
  const drawn = (sessions) => { draw(model("worlds", sessions)); return state.texts.filter((x) => x === tr("sessions.stopped")).length; };
  assert.deepEqual([drawn([stopped("a", true), stopped("b", false)]), drawn([slept])], [2, 0]);
  draw(model("worlds", [stopped("a", true)]));
  assert.ok(has("text_color", c.wait));
});

test("a stopped coordinator keeps its light in the world's line, with the moon beside", () => {
  const lead = stopped("lead", false, { coordinates: "sh", projectId: null, program: { key: "claude", coordinator: true } });
  const [world] = buildSidebar([lead], CFG, null);
  assert.deepEqual(world.coordinators.map((s) => s.id), ["lead"]);
  draw(model("worlds", [lead]));
  assert.ok(state.ids.includes("pb-lead-lead") && state.ids.includes("pb-asleep-lead-lead"));
});

test("the board's card says stopped, and cut work stands with what waits for the owner", () => {
  const cards = boardCards({ version: 1, records: {} }, [], CFG, tr, [stopped("a", true), stopped("b", false), slept]);
  assert.deepEqual(cards.map((x) => [x.id, x.column, closedWord(x), x.resumable]), [["a", "mine", "sessions.stopped", true], ["b", "idle", "sessions.stopped", true], ["old", "idle", "sessions.slept", true]]);
});
