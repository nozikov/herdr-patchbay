import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, state, reset } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { SIDEBAR_DEFAULT } from "../lib/settings.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 15, 12);
const LATE = 2000;
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const config = parseConfig("{}", "/h");
const made = (fields = {}) => Object.assign(Object.create(Patchbay.prototype), fields);
beforeEach(() => resetHost());

const TICKS = [
  { tick: "tasksStartTick", field: "tasksStartAt", opener: "openNew", key: "patchbay.tasks.start",
    req: (at) => ({ at, card: { id: "g/r!1", kind: "mr", title: "T", key: "r!1" }, action: "review" }) },
  { tick: "settingsRequestTick", field: "settingsReqAt", opener: "openSettings", key: "patchbay.settings.request", req: (at) => ({ at }) },
  { tick: "ideasRequestTick", field: "ideasReqAt", opener: "openIdeas", key: "patchbay.ideas.request", req: (at) => ({ at }) },
  { tick: "tasksRequestTick", field: "tasksOpenAt", opener: "openTasks", key: "patchbay.tasks.request", req: (at) => ({ at }) },
];

for (const { tick, field, opener, key, req } of TICKS) {
  test(`${tick}: a request is taken only when its stamp is newer than ${field}, the last one handled; a missing ${field} refuses it; 0 takes it`, () => {
    const calls = [];
    const make = (fields) => { const v = made({ config, ...fields }); v[opener] = (...a) => calls.push(a); return v; };
    H.shared[key] = req(NOW);
    const bare = make({});
    bare[tick]();
    assert.equal(calls.length, 0, "no last-at: refused");
    assert.equal(bare[field], undefined);
    const zero = make({ [field]: 0 });
    zero[tick]();
    assert.equal(calls.length, 1, "0: taken");
    assert.equal(zero[field], NOW);
    zero[tick]();
    assert.equal(calls.length, 1, "taken once");
    const same = make({ [field]: NOW });
    same[tick]();
    assert.equal(calls.length, 1, "not newer than the last one");
  });

  test(`${tick}: a request older than LATE updates ${field} and opens nothing`, () => {
    const calls = [];
    const v = made({ config, [field]: 0 });
    v[opener] = (...a) => calls.push(a);
    H.shared[key] = req(NOW - LATE - 1);
    v[tick]();
    assert.equal(v[field], NOW - LATE - 1);
    assert.equal(calls.length, 0);
    H.shared[key] = { at: "x" };
    v[tick]();
    assert.equal(v[field], NOW - LATE - 1, "a stamp that is no number is no request");
  });
}

test("tasksHelloTick: a missing tasksHelloAt answers nothing", () => {
  H.shared["patchbay.tasks.hello"] = { at: NOW };
  let published = 0;
  const make = (fields) => { const v = made({ config, ...fields }); v.publishTasks = () => { published++; }; return v; };
  make({}).tasksHelloTick();
  assert.equal(published, 0);
  const v = make({ tasksHelloAt: 0 });
  v.tasksHelloTick();
  assert.equal(published, 1);
  assert.equal(v.tasksHelloAt, NOW);
  assert.equal(v.tasksPub, NOW);
  v.tasksHelloTick();
  assert.equal(published, 1, "answered once");
});

test("sideTick: a branch whose startedAt is not a number is not still starting", () => {
  const entry = (startedAt) => ({ addr: "t51", session: null, parent: "s1", parentAddr: "a1", name: "", startedAt });
  const parent = { address: "a1", labels: { "herdr.tab": "t1" }, foreground: { argv: ["claude"] }, state: "live" };
  const branches = () => H.shared["patchbay.side"]?.branches ?? {};
  const twice = (startedAt) => {
    resetHost({ terminals: [parent], spaces: [{ id: "sp", tabs: [{ id: "t1" }] }] });
    H.shared["patchbay.side"] = { at: 1, branches: { t1: entry(startedAt) } };
    const k = made({ config });
    k.sideTick();
    const afterOne = Boolean(branches().t1);
    k.sideTick();
    return [afterOne, Boolean(branches().t1)];
  };
  assert.deepEqual(twice("x"), [true, false], "the fork never seen, no age: ended on the second tick");
  assert.deepEqual(twice(1), [true, false], "an old start: the same");
  assert.deepEqual(twice(NOW - 1000), [true, true], "a start just now: still starting");
});

test("sideTick: a plain resume of a branch whose startedAt is not a number ends the branch on the second tick", () => {
  const entry = (startedAt) => ({ addr: "t51", session: null, parent: "s1", parentAddr: "a1", name: "", startedAt });
  const parent = { address: "a1", labels: { "herdr.tab": "t1" }, foreground: { argv: ["claude"] }, state: "live" };
  const forkRevivedByACoreRestartAsAPlainResume = { address: "t51", labels: { "patchbay.side": "s1" }, foreground: { argv: ["claude", "--resume", "s1"] }, state: "live" };
  const twice = (startedAt) => {
    resetHost({ terminals: [parent, forkRevivedByACoreRestartAsAPlainResume], spaces: [{ id: "sp", tabs: [{ id: "t1" }] }] });
    H.shared["patchbay.side"] = { at: 1, branches: { t1: entry(startedAt) } };
    const k = made({ config });
    k.sideTick();
    const afterOne = Boolean(H.shared["patchbay.side"].branches.t1);
    k.sideTick();
    return [afterOne, Boolean(H.shared["patchbay.side"].branches.t1)];
  };
  assert.deepEqual(twice("x"), [true, false], "no age: not still starting");
  assert.deepEqual(twice(1), [true, false], "an old start: the same");
  assert.deepEqual(twice(NOW - 1000), [true, true], "a start just now: a shell in front may be a fork still starting");
});

test("brand toggle: wide → the width saved and sidebar.collapsed set too (mods from before the rail went by width read the flag), resized to 76 on macOS (room for the traffic lights), 44 elsewhere; rail → back to the saved width or SIDEBAR_DEFAULT", () => {
  const toggle = (px, win) => {
    H.tree = { id: "root", children: [{ id: "sidebar", size: { px } }] };
    H.window = win;
    reset();
    made({ config: null }).renderBrand();
    state.clicks["pb-brand-toggle"]({}, {});
    return H.runs.filter(([n]) => n === "layout.resize").map(([, a]) => a);
  };
  assert.deepEqual(toggle(300, { platform: "macos" }), [{ id: "sidebar", px: 76 }]);
  assert.equal(H.shared["sidebar.width"], 300);
  assert.equal(H.shared["sidebar.collapsed"], true);
  resetHost();
  assert.deepEqual(toggle(300, { platform: "linux" }), [{ id: "sidebar", px: 44 }]);
  resetHost();
  assert.deepEqual(toggle(44, { platform: "linux" }), [{ id: "sidebar", px: SIDEBAR_DEFAULT }], "no width saved");
  assert.equal(H.shared["sidebar.collapsed"], false);
  assert.equal(H.shared["sidebar.width"], undefined, "a rail does not overwrite the saved width");
  resetHost({ shared: { "sidebar.width": 321 } });
  assert.deepEqual(toggle(44, { platform: "linux" }), [{ id: "sidebar", px: 321 }]);
});

test("narrowTick: no tabs-row or no sidebar: nothing; a new width: resize, SIDEBAR_WIDE and NARROW_DEBUG", () => {
  const layout = (...nodes) => ({ id: "root", children: nodes });
  const sidebar = { id: "sidebar", size: { px: 300 } }, tabsRow = { id: "tabs-row" };
  const fresh = () => made({ narrowLast: { at: null, hidden: false }, fakeAt: null });
  H.shared["patchbay.window.width"] = { width: 900, at: 5 };
  for (const tree of [null, layout(sidebar), layout(tabsRow)]) {
    resetHost({ tree, shared: { "patchbay.window.width": { width: 900, at: 5 } } });
    fresh().narrowTick();
    assert.deepEqual(H.runs, []);
    assert.equal(H.shared["patchbay.narrow.debug"], undefined);
    assert.equal(H.shared["patchbay.sidebar.wide"], undefined);
  }
  resetHost({ tree: layout(sidebar, tabsRow), shared: { "patchbay.window.width": { width: 900, at: 5 } } });
  const k = fresh();
  k.narrowTick();
  assert.deepEqual(H.runs, [["layout.resize", { id: "sidebar", px: 44 }]]);
  assert.equal(H.shared["patchbay.sidebar.wide"], 300);
  assert.deepEqual(H.shared["patchbay.narrow.debug"], { width: 900, fake: false, hidden: false, sidebarPx: 300, wide: null, rail: 44,
    decision: { sidebarPx: 44, wide: 300 }, at: NOW });
  k.narrowTick();
  assert.equal(H.runs.length, 1, "the same width again: nothing more");
});
