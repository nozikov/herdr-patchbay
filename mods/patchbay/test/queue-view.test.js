import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, H } from "./stubs/ui.mjs";
import { ALL_WORLDS, NO_WORLD } from "../lib/world-filter.js";
import { tr, cx, has, CFG, S, UI, handlers, draw } from "./sidebar-kit.mjs";
import { QUEUE_SHOWN, queueView, queuePeek, queueMenu } from "../lib/queue-view.js";

const { default: Patchbay } = await import("../main.js");
const { START_QUEUE, QUEUE_ACTS, MENU_ACT } = await import("../roles/shared.js");

const row = (id, over = {}) => ({ id, kind: "start", name: `n-${id}`, projectId: "be", priority: "medium", at: 1, task: null, brief: `Brief ${id}`, agent: null, ...over });
const shared = (rows, room = "full", world = "fw") => ({ worlds: { [world]: { rows, room } } });
const ANSWER = row("answer:k", { kind: "answer", name: "Talk", brief: null });
const FAILED = row("bad", { failed: { key: "queue.failed.blocked", params: { name: "Old" }, text: "The owner blocked it." } });

function sidebar(sessions = [], { picked = "fw", by = "state" } = {}) {
  return Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CFG, tab: "status", opened: {}, pids: {}, live: [], boot: 1, hold: null, unfolded: [],
    readCx: { timer: { after() {} } }, last: new Map(), logs: new Map(), store: { version: 1, records: {}, ui: { statusWorld: picked, statusView: by } }, listed: () => sessions, sessions: () => sessions, flush: async () => {} });
}
const shownIds = () => state.ids.filter((id) => /^pb-(sth-|q-[^n]|fold-queue|st-)/.test(id));

beforeEach(() => { resetHost({ spaces: [], terminals: [] }); });

test("the group stands between the working and the free, in both views, and is there when the world has no sessions", () => {
  H.shared[START_QUEUE] = shared([row("a")]);
  const at = { worldId: "fw", projectId: "be" }, work = [S("w", "working", 2, at), S("i", "idle", 3, at)];
  draw(sidebar(work).model().sidebar);
  assert.deepEqual(shownIds(), ["pb-sth-working", "pb-st-w", "pb-sth-queue", "pb-q-a", "pb-sth-free", "pb-st-i"]);
  draw(sidebar(work, { by: "project" }).model().sidebar);
  assert.ok(state.ids.indexOf("pb-q-a") > state.ids.indexOf("pb-st-w"));
  draw(sidebar([]).model().sidebar);
  assert.deepEqual(shownIds(), ["pb-sth-queue", "pb-q-a"]);
  assert.ok(!has("child", tr("sidebar.none")));
});

test("another world's queue is not shown for the chosen one; all worlds show each queue under its world", () => {
  H.shared[START_QUEUE] = { worlds: { fw: { rows: [row("a")], room: "full" }, sh: { rows: [row("b", { projectId: "shop" })], room: null } } };
  const listed = (picked) => { const { lists, room } = sidebar([], { picked }).model().sidebar.queue; return [lists.map((list) => list.world.id), room]; };
  assert.deepEqual([listed("sh"), listed("fw"), listed(ALL_WORLDS)], [[["sh"], null], [["fw"], "full"], [["sh", "fw"], null]]);
  assert.deepEqual(listed(NO_WORLD)[0].length, 0);
});

test("the first five are shown, the rest opens at a press; one that could not start is never hidden and has no number", () => {
  const queue = shared([ANSWER, ...["a", "b", "c", "d", "e", "f"].map((id) => row(id)), FAILED]);
  const [folded] = queueView(queue, CFG, { picked: "fw", t: tr }).lists, [open] = queueView(queue, CFG, { picked: "fw", unfolded: ["queue-fw"], t: tr }).lists;
  assert.deepEqual([folded.rows.length, folded.rest, folded.rows.at(-1).id, folded.rows.at(-1).place], [QUEUE_SHOWN + 1, 2, "bad", null]);
  assert.deepEqual(open.rows.map((x) => x.place), [1, 2, 3, 4, 5, 6, 7, null]);
  assert.equal(folded.rows.at(-1).note, tr("queue.failed.blocked", { name: "Old" }));
});

test("the second line says why it stands there: the answer first, next, raised, to wake", () => {
  const notes = (rows) => queueView(shared(rows), CFG, { picked: "fw", t: tr }).lists[0].rows.map((x) => x.note);
  assert.deepEqual(notes([ANSWER, row("a", { priority: "high" }), row("b", { priority: "low", raised: "high" }), row("c", { kind: "wake" })]),
    [tr("queue.answer"), tr("priority.high"), tr("queue.raised"), tr("queue.wake", { level: tr("priority.medium") })]);
  assert.deepEqual(notes([row("a")]), [`${tr("priority.medium")} · ${tr("queue.next")}`]);
});

test("under the pointer: start now and the menu; the press asks the queue, never the session records", () => {
  H.shared[START_QUEUE] = shared([row("a")]);
  const log = [], m = sidebar().model().sidebar;
  draw(m, { ...UI, over: "q:a" }, handlers(log));
  state.clicks["pb-q-now-a"]({}, cx);
  state.clicks["pb-more-q-a"]({}, cx);
  assert.deepEqual(log, [["startNow", "a"], ["menu", { kind: "queued", id: "a" }]]);
  const v = sidebar(), store = v.store;
  for (const act of [{ name: "startNow" }, { name: "unqueue" }, { name: "priority", level: "highest" }]) v.menuAct({ kind: "queued", id: "a", ...act }, cx);
  assert.deepEqual(H.shared[QUEUE_ACTS].map(({ kind, id, level }) => [kind, id, level]), [["now", "a", undefined], ["remove", "a", undefined], ["priority", "a", "highest"]]);
  assert.equal(v.store, store);
  assert.equal(H.shared[MENU_ACT], undefined);
});

test("the menu of a row: the owner's answer can only be started now; a row that has left the queue has no menu", () => {
  assert.deepEqual([queueMenu(ANSWER), queueMenu(row("a")), queueMenu(null)], [[["startNow"]], [["startNow", "priority"], ["unqueue"]], []]);
  H.shared[START_QUEUE] = shared([row("a", { priority: "low" })]);
  const v = sidebar(), opened = [];
  v.wtLook = () => ({});
  H.openOverlay = (o) => opened.push(o);
  v.menu({ kind: "queued", id: "gone" });
  assert.equal(opened.length, 0);
});

test("the card: the place, the brief and who is ahead; for a failed one the reason", () => {
  const { all } = queueView(shared([ANSWER, row("a"), row("b"), row("c"), FAILED]), CFG, { picked: "fw", t: tr }).lists[0];
  const card = queuePeek(all[3], all, null, tr);
  assert.deepEqual([card.title, card.items[0].name, card.items[0].text], ["n-c", tr("queue.place", { n: 4 }), "Brief c"]);
  assert.match(card.more, /Talk.*n-a.*1/);
  const failed = queuePeek(all.at(-1), all, null, tr);
  assert.deepEqual([failed.items[0].name, failed.items[0].text, failed.more], [tr("queue.failed.head"), tr("queue.failed.blocked", { name: "Old" }), null]);
});

test("in «Worlds» a start waiting in the queue stands in its project with its place; answers and wakes do not", () => {
  H.shared[START_QUEUE] = shared([ANSWER, row("a"), row("w", { kind: "wake" })]);
  const v = sidebar([S("i", "idle", 3, { worldId: "fw", projectId: "be" })]);
  v.tab = "worlds"; v.opened = { openedWorlds: ["fw"], openedProjects: ["be"] };
  draw(v.model().sidebar);
  assert.deepEqual(state.ids.filter((id) => id.startsWith("pb-qp-")), ["pb-qp-a"]);
  assert.ok(has("child", tr("queue.place", { n: 2 })));
});
