import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const { default: Tabs } = await import("../main.js");

const ENABLED = ["files", "changes"];
const panel = (active, hidden = false) => [{ id: "panel", hidden }, { id: "panel-body", active }];
function tabs(panels = {}) {
  const t = Object.create(Tabs.prototype);
  Object.assign(t, { panels: { ...panels }, space: undefined, pending: null });
  return t;
}
const sync = (t, space, active, hidden = false) => t.syncPanel({ id: space }, ...panel(active, hidden), ENABLED);
const panelRuns = () => state.runs.filter(([n]) => n.startsWith("layout."));

beforeEach(() => {
  Object.assign(state, { shared: {}, focused: null, runs: [] });
});

test("switching spaces brings back that space's panel; opening one records it (as before)", () => {
  const t = tabs({ s2: "changes" });
  state.focused = { tab: "t1", space: "s1" };
  sync(t, "s1", "files");
  assert.equal(t.panels.s1, "files");
  state.focused = { tab: "t2", space: "s2" };
  sync(t, "s2", "files");
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]);
});

test("the side chat is never recorded as a space's panel", () => {
  const t = tabs();
  state.focused = { tab: "t1", space: "s1" };
  sync(t, "s1", "files");
  state.shared["patchbay.side"] = { at: 1, branches: { t1: { addr: "t51" } } };
  sync(t, "s1", "side");
  assert.equal(t.panels.s1, "files");
  assert.equal(JSON.parse(store.get("panels")).s1, "files");
});

test("into a space on a tab with a branch: no restore or hide (the keys copy shows side), and nothing recorded meanwhile", () => {
  const t = tabs({ s1: "files", s2: "changes" });
  state.focused = { tab: "t1", space: "s1" };
  sync(t, "s1", "files");
  state.shared["patchbay.side"] = { at: 1, branches: { t2: { addr: "t51" } } };
  state.focused = { tab: "t2", space: "s2" };
  const panelS1Left = "files";
  sync(t, "s2", panelS1Left);
  sync(t, "s2", "files");
  assert.deepEqual(panelRuns(), []);
  assert.equal(t.panels.s2, "changes", "s1's panel is not s2's choice");
  sync(t, "s2", "side");
  assert.equal(t.panels.s2, "changes");
});

test("into a space with no branch on its tab while the side chat shows: that space's choice comes back", () => {
  const t = tabs({ s1: "files", s2: null });
  state.shared["patchbay.side"] = { at: 1, branches: { t1: { addr: "t51" } } };
  state.focused = { tab: "t1", space: "s1" };
  sync(t, "s1", "side");
  state.focused = { tab: "t2", space: "s2" };
  sync(t, "s2", "side");
  assert.deepEqual(panelRuns(), [["layout.hide", { id: "panel" }]]);
});

test("no space or no panel node: nothing is run or recorded", () => {
  const t = tabs({ s1: "files" });
  t.syncPanel(null, ...panel("files"), ENABLED);
  t.syncPanel({ id: "s1" }, null, { id: "panel-body", active: "files" }, ENABLED);
  assert.deepEqual(panelRuns(), []);
  assert.equal(t.space, undefined);
});

test("a first visit to a space with no stored choice keeps what shows and records it; a hidden panel is null", () => {
  const t = tabs();
  sync(t, "s1", "changes");
  assert.deepEqual(panelRuns(), []);
  assert.equal(t.panels.s1, "changes");
  sync(t, "s1", "changes", true);
  assert.equal(t.panels.s1, null);
});

test("a stored choice no longer enabled hides the panel; one already shown runs nothing", () => {
  const t = tabs({ s1: "gone", s2: "files" });
  sync(t, "s1", "files");
  assert.deepEqual(panelRuns(), [["layout.hide", { id: "panel" }]]);
  state.runs = [];
  sync(t, "s2", "files");
  assert.deepEqual(panelRuns(), []);
  assert.equal(t.pending, null);
  assert.equal(t.panels.s2, "files");
});

test("while a restore is pending the old state is no choice; once it lands, or the wait ends, the shown one is recorded", () => {
  const real = Date.now;
  let now = 1000;
  Date.now = () => now;
  try {
    const t = tabs({ s1: "files", s2: "changes", s3: "changes" });
    sync(t, "s1", "files");
    sync(t, "s2", "files");
    assert.deepEqual(t.pending, { want: "changes", until: 2000 });
    sync(t, "s2", "files");
    assert.equal(t.panels.s2, "changes", "the old state, before until");
    sync(t, "s2", "changes");
    assert.equal(t.pending, null, "landed");
    assert.equal(t.panels.s2, "changes");
    sync(t, "s3", "files");
    now = 2000;
    sync(t, "s3", "files");
    assert.equal(t.pending, null, "the wait ended");
    assert.equal(t.panels.s3, "files");
    assert.equal(JSON.parse(store.get("panels")).s3, "files");
  } finally { Date.now = real; }
});
