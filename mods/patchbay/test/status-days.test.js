import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, clickCx } from "./stubs/ui.mjs";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { dayOf, freeDays, isDayKey } from "../lib/status-days.js";
import { parseStore } from "../lib/store.js";
import { c, tr, CFG, S, handlers, draw } from "./sidebar-kit.mjs";

const NOW = new Date(2026, 10, 11, 15, 0).getTime();
const HOUR = 3600000;
const at = (hoursBack) => NOW - hoursBack * HOUR;

test("a free session's day is counted by the calendar, not by 24-hour spans", () => {
  assert.equal(dayOf(at(14), NOW), "today");
  assert.equal(dayOf(at(16), NOW), "yesterday");
  assert.equal(dayOf(at(2 * 24), NOW), "d2");
  assert.equal(dayOf(at(6 * 24), NOW), "d6");
  assert.equal(dayOf(at(7 * 24), NOW), "older");
  assert.equal(dayOf(NOW + HOUR, NOW), "today", "a clock running ahead is still today");
});

const free = (id, hoursBack, over = {}) => S(id, "idle", at(hoursBack), over);
const WEEK = [free("a", 1), free("b", 3), free("c", 20), free("e", 50), free("f", 30 * 24), S("w", "working", at(0))];

test("only today is open at first; a toggled day flips; empty days are left out", () => {
  const days = freeDays(WEEK.filter((s) => s.state === "idle").map((s) => ({ since: s.lastAt })), NOW, new Set(["day:yesterday", "day:today"]));
  assert.deepEqual(days.map((d) => [d.day, d.rows.length, d.open]), [["today", 2, false], ["yesterday", 1, true], ["d2", 1, false], ["older", 1, false]]);
  assert.ok(days.every((d) => isDayKey(d.key)));
});

test("all free sessions on one day: no day heads at all", () => {
  assert.equal(freeDays([{ since: at(1) }, { since: at(2) }], NOW, new Set()), null);
});

const dayModel = (unfolded = []) => {
  const status = buildStatus(WEEK, CFG, { t: tr, unfolded, now: NOW });
  return { tab: "status", waiting: status.count, worlds: buildSidebar(WEEK, CFG, null), status };
};

test("«Свободны» shows a quiet head per day with a chevron after it, and a block of rows under an open day only", () => {
  const log = [];
  draw(dayModel(), {}, handlers(log));
  assert.ok(["today", "yesterday", "d2", "older"].every((d) => state.ids.includes(`pb-day-day:${d}`)));
  assert.ok(state.texts.includes(tr("status.day.today")) && state.texts.includes(tr("status.day.older")));
  assert.ok(state.texts.includes(`9 ${tr("chat.months").split(",")[10]}`), "after yesterday a day is its date");
  assert.ok(state.ids.includes("pb-st-a") && state.ids.includes("pb-st-b"));
  assert.ok(!state.ids.includes("pb-st-c") && !state.ids.includes("pb-st-f"));
  const head = state.calls.slice(state.calls.findIndex((x) => x[0] === "id" && x[1] === "pb-day-day:yesterday"));
  assert.ok(head.some((x) => x[0] === "text_color" && x[1] === c.fg3));
  const stop = clickCx();
  state.clicks["pb-day-day:yesterday"]({}, stop);
  assert.equal(stop.stopped, 1);
  assert.deepEqual(log, [["toggleFold", "day:yesterday", stop]]);
  draw(dayModel(["day:yesterday"]));
  assert.ok(state.ids.indexOf("pb-day-day:yesterday") < state.ids.indexOf("pb-st-c"));
});

test("the session open now stays in sight under a folded day", () => {
  const status = buildStatus(WEEK.map((s) => (s.id === "e" ? { ...s, shown: true } : s)), CFG, { t: tr, now: NOW });
  draw({ tab: "status", waiting: 0, worlds: buildSidebar(WEEK, CFG, null), status });
  assert.ok(state.ids.includes("pb-st-e") && !state.ids.includes("pb-st-c"));
});

test("the toggled days are stored; anything else in that list is dropped on load", () => {
  const text = JSON.stringify({ version: 1, records: {}, ui: { toggledDays: ["day:yesterday", "shop", 3] } });
  assert.deepEqual(parseStore(text).ui.toggledDays, ["day:yesterday"]);
});
