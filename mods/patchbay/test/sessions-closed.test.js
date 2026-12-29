import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, InputState } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t as tl } from "../lib/i18n.js";

const { sessionsBody } = await import("../ui/sessions-board.js");
const { sessionPane } = await import("../ui/session-pane.js");
const tk = tokens(true);
const t = (k, p) => tl("en", k, p);
const NOW = Date.now();
const cx = { stop_propagation() {}, notify() {} };
const PARKED = { at: NOW - 3600000, reason: "waiting for the bank" };

const card = (id, over = {}) => ({ id, tab: `tab-${id}`, column: "others", name: `Session ${id}`, project: "patrons", hue: 10, worldId: "w", task: null,
  state: "idle", program: { key: "claude", name: "Claude", icon: "icons/claude.svg" }, parked: PARKED, words: null, since: PARKED.at,
  asleep: false, branch: null, said: null, notes: [], closed: false, ...over });
const closed = (id, over = {}) => card(id, { tab: null, closed: true, ...over });

function drawBoard(cards) {
  const calls = [];
  const h = new Proxy({}, { get: (_o, k) => (...a) => calls.push([k, a[0]]) });
  const m = { lang: "en", now: NOW, session: null, sessionsExpanded: new Set(),
    sessions: { searching: false, columns: [{ id: "others", count: cards.length, cards, more: { asleep: 0 } }] } };
  reset();
  sessionsBody(m, tk, t, h, { quiet: () => null });
  return calls;
}

const DOUBLE = { click_count: 2 };

test("a closed card draws the quiet word closed instead of the status light and no button; a double click calls sessionResume with the card", () => {
  const c = closed("c1");
  const calls = drawBoard([c]);
  assert.ok(state.texts.includes(t("sessions.closed")));
  assert.ok(!state.svgs.some((p) => p.includes("claude")), "no agent glyph on a closed card");
  assert.ok(!state.texts.includes(t("tasks.act.open")), "the board's cards carry no Open button");
  assert.ok(state.texts.includes(PARKED.reason), "the reason line stays");
  state.clicks["pb-sessions-card-c1"](DOUBLE, cx);
  assert.deepEqual(calls, [["sessionResume", c]]);
});

test("a closed card whose folder is gone opens its pane on a double click, never a resume", () => {
  const calls = drawBoard([closed("c2", { gone: true })]);
  state.clicks["pb-sessions-card-c2"](DOUBLE, cx);
  assert.deepEqual(calls.map((x) => x[0]), []);
  state.clicks["pb-sessions-card-c2"]({ click_count: 1 }, cx);
  assert.deepEqual(calls.map((x) => x[0]), ["sessionCard"]);
});

test("a live card: its light, no closed word; a click opens the pane, a double click goes to the session; a live card without a tab only opens its pane", () => {
  const calls = drawBoard([card("l1"), card("l2", { tab: null })]);
  assert.ok(state.svgs.some((p) => p.includes("claude")));
  assert.ok(!state.texts.includes(t("sessions.closed")));
  state.clicks["pb-sessions-card-l1"]({ click_count: 1 }, cx);
  state.clicks["pb-sessions-card-l1"](DOUBLE, cx);
  state.clicks["pb-sessions-card-l2"](DOUBLE, cx);
  assert.deepEqual(calls.map((x) => [x[0], x[1].id]), [["sessionCard", "l1"], ["sessionOpen", "l1"]]);
});

function drawPane(over) {
  const calls = [];
  const h = new Proxy({}, { get: (_o, k) => (...a) => calls.push([k, a[0]]) });
  const m = { ...card("p1", over), lang: "en", now: NOW, about: null, said: "Stopped on the format", saidOpen: true, notes: [{ at: NOW, text: "Wrote to Alice" }],
    note: { input: InputState.new({ placeholder: "" }), focused: false }, parking: null };
  reset();
  sessionPane(m, tk, t, h);
  return { m, calls };
}

test("a closed session's pane: the head chip reads closed, the foot's primary keeps the label Open session and calls sessionResume; Unblock, reason, notes and the last reply stay", () => {
  const { m, calls } = drawPane({ tab: null, closed: true });
  assert.ok(state.texts.includes(t("sessions.closed")));
  assert.equal(state.texts.filter((x) => x === t("sessions.col.others")).length, 1, "the reason block's head only, no stack chip");
  assert.ok(state.ids.includes("pb-session-resume"));
  assert.ok(!state.ids.includes("pb-session-open"));
  assert.ok(state.texts.includes(t("session.open")), "the live pane's label");
  assert.ok(state.ids.includes("pb-session-unpark"));
  assert.ok(state.texts.includes(PARKED.reason) && state.texts.includes("Wrote to Alice"));
  assert.ok(state.markdown.some((x) => x.text === "Stopped on the format"));
  assert.ok(!state.texts.includes(t("sessions.gone")));
  state.clicks["pb-session-resume"]({}, cx);
  assert.deepEqual(calls, [["sessionResume", m]]);
});

test("a live session's pane without a tab: Open session is disabled, no quiet line", () => {
  drawPane({ tab: null });
  assert.ok(state.ids.includes("pb-session-open"));
  assert.equal(state.clicks["pb-session-open"], undefined);
  assert.ok(!state.texts.includes(t("sessions.gone")));
});

test("a session that cannot be reopened: Open session is disabled and the quiet line says it cannot be reopened", () => {
  drawPane({ tab: null, closed: true, gone: true });
  assert.ok(state.ids.includes("pb-session-resume"));
  assert.equal(state.clicks["pb-session-resume"], undefined);
  assert.ok(state.texts.includes(t("sessions.gone")));
});

test("a live session's pane keeps the stack chip and Open session", () => {
  drawPane({});
  assert.equal(state.texts.filter((x) => x === t("sessions.col.others")).length, 2, "the stack chip and the reason block's head");
  assert.ok(state.ids.includes("pb-session-open"));
  assert.ok(!state.texts.includes(t("sessions.gone")));
  assert.ok(!state.ids.includes("pb-session-resume"));
  assert.ok(!state.texts.includes(t("sessions.closed")));
});
