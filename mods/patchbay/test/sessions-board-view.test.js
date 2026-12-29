import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t as tl } from "../lib/i18n.js";
import { sessionCards, buildSessionsBoard } from "../lib/parked.js";

const { sessionsBody } = await import("../ui/sessions-board.js");
const tk = tokens(true);
const t = (k, p) => tl("en", k, p);
const NOW = new Date(2026, 10, 30, 12).getTime();
const at = (days) => new Date(2026, 10, 30 - days, 9).getTime();
const cx = { stop_propagation() {}, notify() {} };
const CFG = { worlds: [{ id: "w1", hue: 10, projects: [{ id: "p1", name: "Proj" }] }] };
const s = (id, over = {}) => ({ id, name: `Session ${id}`, tab: `tab-${id}`, state: "idle", projectId: "p1", worldId: "w1", lastAt: at(0), ...over });

function draw(sessions, opts = {}) {
  const calls = [];
  const h = new Proxy({}, { get: (_o, k) => (...a) => calls.push([k, a[0]]) });
  const sessionsBoard = buildSessionsBoard(sessionCards(sessions, CFG), { now: NOW, ...opts });
  reset();
  sessionsBody({ lang: "en", now: NOW, session: null, sessionsExpanded: new Set(), sessions: sessionsBoard }, tk, t, h, { quiet: () => null });
  return calls;
}

test("the five stacks are drawn left to right: Inactive, Working, Blocked, Waiting for you, Done", () => {
  draw([]);
  const heads = ["idle", "working", "others", "mine", "done"].map((k) => t(`sessions.col.${k}`));
  assert.deepEqual(state.texts.filter((x) => heads.includes(x)), heads);
});

test("inactive is drawn by days: a day head per day, cards of the open day only; a click on a head asks to fold that day", () => {
  const calls = draw([s("t"), s("y", { lastAt: at(1) }), s("z", { state: "sleeping" })]);
  assert.ok(state.ids.includes("pb-sessions-day-day:today") && state.ids.includes("pb-sessions-day-day:yesterday"));
  assert.ok(state.ids.includes("pb-sessions-card-t") && !state.ids.includes("pb-sessions-card-y"), "yesterday is folded by default");
  assert.ok(state.texts.includes(t("status.day.today")) && state.texts.includes(t("status.day.yesterday")));
  assert.ok(state.texts.includes(t("sessions.more.asleep", { n: 1 })), "sleeping ones are counted under the days");
  state.clicks["pb-sessions-day-day:yesterday"]({}, cx);
  assert.deepEqual(calls, [["sessionsDay", "day:yesterday"]]);
});

test("a blocked card with news is bold with the unread dot and says what is new instead of the reason", () => {
  draw([s("b", { parked: { at: at(3), reason: "waiting for the bank" }, news: "AB-2039, !1236" })]);
  assert.ok(state.texts.includes(t("sessions.news", { what: "AB-2039, !1236" })));
  assert.ok(!state.texts.some((x) => String(x).includes("waiting for the bank")), "the reason moves to the pane");
  assert.ok(state.calls.some((c) => c[0] === "bg" && c[1] === tk.color.unread), "the unread dot");
});
