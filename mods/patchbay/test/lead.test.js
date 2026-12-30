import { test, beforeEach, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, resetHost, H } from "./stubs/ui.mjs";
import { ALL_WORLDS, NO_WORLD, worldFilter } from "../lib/world-filter.js";
import { LEAD_SETTLE_MS } from "../lib/lead.js";
import { tk, tr, cx, has, CFG, S, handlers, draw } from "./sidebar-kit.mjs";

const { default: Patchbay } = await import("../main.js");
const { railLead } = await import("../ui/lead.js");
const { TAB_SELECT, PENDING } = await import("../roles/shared.js");

const NOW = 5_000_000;
const lead = (id, turn, lastAt, over = {}) => S(id, turn, lastAt, { worldId: null, projectId: null, coordinates: "fw", program: { key: "claude", name: "Claude", coordinator: true }, ...over });
const WORK = [S("b", "waiting", 2, { worldId: "fw", projectId: "be", question: "Commit?" }), S("i", "idle", 3, { worldId: "fw", projectId: "be" }), S("a", "waiting", 1)];

let clock, timers, sessions;
function sidebar(list, { picked = "fw", by = "state", boot = NOW - LEAD_SETTLE_MS } = {}) {
  sessions = list;
  timers = [];
  const readCx = { timer: { after: (ms, f) => timers.push({ ms, f }) } };
  return Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CFG, tab: "status", opened: {}, pids: {}, live: [], boot, readCx, hold: null,
    last: new Map(), logs: new Map(), store: { version: 1, records: {}, ui: { statusWorld: picked, statusView: by } }, listed: () => sessions, sessions: () => sessions, flush: async () => {} });
}
const shownBelow = (m) => m.status.groups.flatMap((g) => [...g.rows, ...(g.folded ?? [])].map((r) => r.sessionId));
const leadOf = (v) => v.model().sidebar.lead;

beforeEach(() => {
  resetHost({ spaces: [], terminals: [] });
  clock = NOW;
  mock.method(Date, "now", () => clock);
});
afterEach(() => mock.restoreAll());

test("the coordinator of the chosen world stands on top once, in both views, and not in a group below", () => {
  for (const by of ["state", "project"]) {
    const m = sidebar([lead("k", "working", 9), ...WORK], { by }).model().sidebar;
    assert.equal(m.lead.kind, "row");
    assert.equal(m.lead.row.sessionId, "k");
    assert.deepEqual(shownBelow(m).sort(), ["b", "i"], by);
  }
});

test("with all worlds, or with sessions without a world, nobody is lifted to the top", () => {
  for (const picked of [ALL_WORLDS, NO_WORLD]) {
    const m = sidebar([lead("k", "idle", 9), ...WORK], { picked }).model().sidebar;
    assert.equal(m.lead, null, picked);
  }
  assert.ok(shownBelow(sidebar([lead("k", "idle", 9), ...WORK], { picked: ALL_WORLDS }).model().sidebar).includes("k"));
});

test("of two coordinators the live one is on top and the other keeps its place below; a sleeping one is lifted when it is the only one", () => {
  const asleep = lead("old", "idle", 99, { tab: null, asleep: { at: 1 } });
  const m = sidebar([asleep, lead("k", "idle", 9), ...WORK]).model().sidebar;
  assert.equal(m.lead.row.sessionId, "k");
  assert.ok(shownBelow(m).includes("old"));
  assert.equal(leadOf(sidebar([asleep, ...WORK])).row.asleep.at, 1);
});

test("the row is one height whatever the coordinator does, so the list below does not jump", () => {
  const heights = [];
  const states = [["working", { activity: { key: "run", params: { cmd: "npm test" } } }], ["waiting", { question: "Ship?" }], ["done", { outcome: "ok" }], ["idle", {}], ["sleeping", {}], ["idle", { tab: null, asleep: { at: 1 } }]];
  for (const [turn, over] of states) {
    const m = sidebar([lead("k", turn, 9, over)]).model().sidebar;
    draw(m);
    const at = state.calls.findIndex((x) => x[0] === "id" && x[1] === "pb-st-k");
    heights.push(state.calls.slice(at).find((x) => x[0] === "h")[1]);
  }
  assert.deepEqual([...new Set(heights)], [tk.size.row2]);
});

test("a working coordinator says what it does on its second line", () => {
  const { row } = leadOf(sidebar([lead("k", "working", 9, { activity: { key: "run", params: { cmd: "npm test" } } })]));
  assert.equal(row.live, null);
  assert.equal(row.line, "Running npm test");
});

test("the count on the tab still counts a waiting coordinator, and the jump to the next waiting one still finds it", () => {
  const v = sidebar([lead("k", "waiting", 1, { question: "Ship?" }), ...WORK.slice(1, 2)]);
  assert.equal(v.model().sidebar.waiting, 1);
  const opened = [];
  v.open = (target) => opened.push(target.id);
  v.next(cx);
  assert.deepEqual(opened, ["k"]);
});

test("«no coordinator yet» is said only after the list has settled", () => {
  const v = sidebar(WORK, { boot: NOW });
  assert.equal(leadOf(v).kind, "looking");
  assert.equal(timers.length, 1, "one timer draws the answer when it is due");
  leadOf(v);
  assert.equal(timers.length, 1);
  clock = NOW + LEAD_SETTLE_MS;
  assert.equal(leadOf(v).kind, "none");
});

test("a slow core or agents Herdr has not named yet are not «no coordinator»", () => {
  const v = sidebar(WORK);
  H.machines = [{ name: null, layout: "loading" }];
  assert.equal(leadOf(v).kind, "looking");
  clock += LEAD_SETTLE_MS * 4;
  assert.equal(leadOf(v).kind, "looking");
  H.machines = [{ name: null, layout: "ready" }];
  v.agentsUnnamed = true;
  assert.equal(leadOf(v).kind, "looking");
  v.agentsUnnamed = false;
  assert.equal(leadOf(v).kind, "looking", "ready only now: the terminals may still be on their way");
  clock += LEAD_SETTLE_MS;
  assert.equal(leadOf(v).kind, "none");
});

test("a coordinator gone for a moment, its agent restarting, is not «no coordinator», even if another world was chosen", () => {
  const v = sidebar([lead("k", "idle", 9), ...WORK], { picked: "sh" });
  leadOf(v);
  sessions = WORK;
  v.store.ui.statusWorld = "fw";
  clock += LEAD_SETTLE_MS - 1;
  assert.equal(leadOf(v).kind, "looking");
  clock += 1;
  assert.equal(leadOf(v).kind, "none");
});

test("the button starts one coordinator: a second press, and the start on its way, start nothing", async () => {
  const v = sidebar(WORK);
  let starts = 0, finish;
  v.startCoordinator = () => { starts++; return new Promise((done) => { finish = done; }); };
  const jobs = [], redrawn = [];
  const act = { notify: () => redrawn.push(1), spawn: (f) => jobs.push(f(act)) };
  v.coordinator("fw", act);
  v.coordinator("fw", act);
  assert.equal(starts, 1);
  assert.equal(leadOf(v).kind, "starting");
  H.shared[PENDING] = [{ at: clock, coordinates: "fw", tab: null }];
  finish(true);
  await Promise.all(jobs);
  assert.equal(leadOf(v).kind, "starting", "its tab is not known yet");
  v.coordinator("fw", act);
  assert.equal(starts, 1);
  assert.ok(redrawn.length >= 2);
  H.shared[PENDING] = [{ at: clock, coordinates: "fw", tab: "t9" }];
  H.spaces = [{ id: "sp", tabs: [{ id: "t9" }] }];
  assert.equal(leadOf(v).kind, "starting");
  v.coordinator("fw", act);
  assert.equal(starts, 1);
  assert.equal(H.runs.at(-1)[0], TAB_SELECT);
});

test("a start that failed gives the button back", async () => {
  const v = sidebar(WORK);
  v.startCoordinator = async () => false;
  const jobs = [], act = { notify() {}, spawn: (f) => jobs.push(f(act)) };
  v.coordinator("fw", act);
  await Promise.all(jobs);
  assert.equal(leadOf(v).kind, "none");
});

test("the missing row: a button only when there is surely no coordinator, and it asks for the chosen world", () => {
  const { world } = worldFilter(WORK, CFG, "fw");
  const model = (kind) => ({ tab: "status", by: "state", waiting: 1, world, worlds: [], lead: { kind, worldId: "fw" }, status: { groups: [], sleeping: 0 } });
  const log = [];
  for (const [kind, words] of [["none", "status.lead.sub"], ["starting", "status.lead.starting"], ["looking", "status.lead.looking"]]) {
    draw(model(kind), {}, handlers(log));
    assert.equal(state.ids.includes("pb-lead-start"), kind === "none", kind);
    assert.ok(has("child", tr(words)), kind);
    if (kind === "none") state.clicks["pb-lead-start"]({}, cx);
  }
  assert.deepEqual(log, [["coordinator", "fw"]]);
  draw({ ...model("none"), tab: "worlds" });
  assert.ok(!state.ids.includes("pb-lead"));
});

test("the narrow panel has the coordinator's tile first and none among the rest; without a coordinator there is no tile", () => {
  const m = sidebar([lead("k", "waiting", 1, { question: "?" }), ...WORK]).model();
  assert.deepEqual(m.railStatus().groups.flatMap((g) => g.rows.map((r) => r.sessionId)).sort(), ["b", "i"]);
  reset();
  assert.equal(railLead(m.sidebar.lead, tk, handlers()).length, 1);
  assert.ok(state.ids.includes("pb-rail-s-k"));
  assert.deepEqual(railLead({ kind: "none" }, tk, handlers()), []);
  assert.deepEqual(railLead(null, tk, handlers()), []);
});
