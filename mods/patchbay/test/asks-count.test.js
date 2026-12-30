import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { S, CFG, tk, tr, LANG, handlers, draw, cx } from "./sidebar-kit.mjs";
import { withAsks } from "../lib/owner-asks-count.js";
import { buildSidebar, buildStatus, nextTarget } from "../lib/tree.js";
import { railModel } from "../lib/rail.js";
const { railView } = await import("../ui/rail.js");

const ASKS = { fw: [{ id: "q1", text: "Publish?", at: 5 }, { id: "q2", text: "Merge?", at: 7 }] };
const lead = (over = {}) => S("lead", "idle", 3, { worldId: "fw", projectId: null, coordinates: "fw", program: { coordinator: true }, ...over });
const status = (sessions, opts) => buildStatus(withAsks(sessions, ASKS), CFG, { t: tr, ...opts });
const group = (st, id) => st.groups.find((g) => g.id === id)?.rows ?? [];
const worlds = (sessions, asks = ASKS, view = {}) => ({ tab: "worlds", waiting: 0, worlds: buildSidebar(withAsks(sessions, asks), CFG, null, [], { ...view, asks }) });

test("a resting coordinator with open questions stands once in «Решить», with their number and the oldest of them", () => {
  for (const st of ["idle", "seen", "done", "waiting"]) {
    const s = status([lead({ state: st })]);
    assert.deepEqual(group(s, "waiting").map((r) => [r.sessionId, r.asks, r.state]), [["lead", 2, st]], st);
    assert.equal(s.count, 1, st);
    assert.equal(s.groups.length, 1, st);
  }
  assert.deepEqual(group(status([lead()]), "waiting").map((r) => [r.line, r.since]), [["Publish?", 5]]);
});

test("a working coordinator stays among the working ones and still carries the number", () => {
  const s = status([lead({ state: "working" })]);
  assert.deepEqual(group(s, "working").map((r) => r.asks), [2]);
  assert.equal(s.count, 0);
});

test("a coordinator opened by the owner does not jump out of «Решить» while its questions are open", () => {
  assert.equal(group(status([lead({ state: "seen" })], { hold: { id: "lead", group: "done" } }), "waiting").length, 1);
});

test("the text of a question is hidden with the other previews", () => {
  const s = buildStatus(withAsks([lead()], ASKS), { ...CFG, sidebar: { ...CFG.sidebar, hidePreviews: true } }, { t: tr });
  assert.equal(group(s, "waiting")[0].line, null);
});

test("«Next» leads to a coordinator whose questions wait", () => {
  assert.equal(nextTarget(status([lead()]))?.sessionId, "lead");
});

test("without questions a coordinator is grouped as before", () => {
  const s = buildStatus(withAsks([lead()], {}), CFG, { t: tr });
  assert.equal(group(s, "waiting").length, 0);
  assert.equal(Object.hasOwn(group(s, "free")[0], "asks"), false);
});

test("two live coordinators of one world: only the newest carries the number, the questions are not counted twice", () => {
  const all = withAsks([lead({ lastAt: 1 }), lead({ id: "new", lastAt: 9 })], ASKS);
  assert.deepEqual(all.map((s) => s.asks?.n), [undefined, 2]);
});

test("the world's head shows the number, folded or not, and a press on it opens the list without folding the world", () => {
  for (const view of [{}, { collapsedWorlds: ["fw"] }]) {
    const log = [];
    draw(worlds([lead()], ASKS, view), {}, handlers(log));
    assert.ok(state.ids.includes("pb-asks-w-fw") && state.texts.includes("2"));
    state.clicks["pb-asks-w-fw"]({}, cx);
    assert.deepEqual(log, [["asks", "fw"]]);
  }
});

test("a folded world does not repeat in words the question its number already counts", () => {
  const folded = (s) => worlds([s], ASKS, { collapsedWorlds: ["fw"] }).worlds.find((w) => w.id === "fw").counts.waiting;
  assert.equal(folded(lead({ state: "waiting" })), 0);
  assert.equal(folded(lead({ state: "waiting", blocking: true })), 1);
});

test("questions left by a closed coordinator are still seen, and the number starts one that reads them", () => {
  const log = [];
  draw(worlds([]), {}, handlers(log));
  state.clicks["pb-asks-w-fw"]({}, cx);
  assert.deepEqual(log, [["asks", "fw"]]);
});

test("no questions, no number", () => {
  draw(worlds([lead()], {}));
  assert.ok(!state.ids.some((id) => String(id).startsWith("pb-asks")));
});

test("the row in «Статус» has the number, and a press on it opens the list, not only the session", () => {
  const log = [];
  draw({ tab: "status", waiting: 1, status: status([lead()]) }, {}, handlers(log));
  state.clicks["pb-asks-st-lead"]({}, cx);
  assert.deepEqual(log, [["asks", "fw"]]);
});

test("the narrow panel shows the number on the coordinator's tile also when it rests, and its tile opens the list", () => {
  const log = [];
  reset();
  railView(railModel(status([lead()])), tk, LANG, handlers(log));
  assert.ok(state.ids.includes("pb-asks-rail-lead") && state.texts.includes("2"));
  state.clicks["pb-rail-s-lead"]({}, cx);
  assert.deepEqual(log, [["asks", "fw"]]);
});

const TOPIC = { fw: [{ id: "q1", text: "CSV or JSON?", at: 5, to: "session", session: { id: "k1", name: "Export" } }] };
const topic = (sessionState, over = {}) => S("k1", sessionState, 3, { worldId: "fw", projectId: "be", ...over });
const answered = { fw: [{ ...TOPIC.fw[0], answer: { text: "CSV", at: 6 } }] };

test("a topic whose question is open waits for the owner, once: not «finished», and not counted at the coordinator again", () => {
  for (const st of ["done", "idle", "seen"]) {
    const s = buildStatus(withAsks([lead(), topic(st)], TOPIC), CFG, { t: tr });
    assert.deepEqual(group(s, "waiting").map((r) => [r.sessionId, r.line]), [["k1", "CSV or JSON?"]], st);
    assert.deepEqual([s.count, group(s, "done").length], [1, 0]);
  }
  const project = buildSidebar(withAsks([lead(), topic("done")], TOPIC), CFG, null, [], { asks: TOPIC }).find((w) => w.id === "fw").projects.find((p) => p.counts.waiting);
  assert.deepEqual([project.counts.waiting, project.counts.done], [1, 0]);
});

test("a topic at work or already answered is shown as it is; one the owner blocked or that is gone leaves its question to the coordinator", () => {
  const states = (session, asks = TOPIC) => withAsks([lead(), session], asks).map((s) => [s.state, s.asks?.n]);
  assert.deepEqual(states(topic("working")), [["idle", undefined], ["working", undefined]]);
  assert.deepEqual(states(topic("done"), answered)[1], ["done", undefined]);
  assert.deepEqual(states(topic("done", { parked: { at: 1 } })), [["idle", 1], ["done", undefined]]);
  assert.deepEqual(withAsks([lead()], TOPIC).map((s) => s.asks?.n), [1]);
});
