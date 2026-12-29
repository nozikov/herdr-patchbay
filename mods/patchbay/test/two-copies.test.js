import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { withPlaces } from "../lib/term-place.js";
import { liveAgents, liveSessions, currentFirst, copyTabs } from "../lib/live.js";
import { sessionRows } from "../lib/jump.js";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

const CONFIG = parseConfig(JSON.stringify({ language: "en", defaultAgent: "claude",
  worlds: [{ id: "w", name: "W", hue: 200, projects: [{ id: "shop", name: "shop", type: "code-work", folder: "/Users/a/p" }] }] }), "/Users/a");
const SPACES = [{ id: "sp", name: "shop", active: true, tabs: [{ id: "old", name: "tab 17", named: true }, { id: "new", name: "current", named: true, active: true }] }];
const PANES = [{ pane: "p1", terminal: "t1", tab: "old" }, { pane: "p2", terminal: "t2", tab: "new" }, { pane: "p3", terminal: null, mod: "x", tab: "new" }];
const claude = (address, over = {}) => ({ address, state: "live", parent: null, program: { key: "claude", agent: true },
  foreground: { argv: ["claude"], pid: 7, cwd: "/Users/a/p" }, created_ms: 1, labels: { "revive.session": "S" }, ...over });
const fromPhone = () => claude("t1", { status: "idle", status_ms: 100 });
const fromDesktop = () => claude("t2", { status: "working", status_ms: 900, labels: { "revive.session": "S", "herdr.space": "sp", "herdr.tab": "new" } });

beforeEach(() => { resetHost(); H.panes = []; });

test("a terminal started from the phone carries no tab label: its tab and space come from the pane that shows it", () => {
  const [phone, desktop] = withPlaces([fromPhone(), fromDesktop()], () => PANES, SPACES);
  assert.deepEqual([phone.labels["herdr.tab"], phone.labels["herdr.space"], phone.labels["revive.session"]], ["old", "sp", "S"]);
  assert.equal(desktop.labels["herdr.tab"], "new");
});

test("the panes are asked only when a live terminal lacks its tab; a terminal in no pane stays without one", () => {
  const labelled = [fromDesktop()];
  assert.equal(withPlaces(labelled, () => assert.fail("not needed"), SPACES), labelled);
  const child = [claude("t5", { parent: "t2" })];
  assert.equal(withPlaces(child, () => assert.fail("not needed"), SPACES), child);
  const [parked] = withPlaces([claude("t9")], () => PANES, SPACES);
  assert.equal(parked.labels["herdr.tab"], undefined);
  assert.deepEqual(withPlaces(null, () => PANES, SPACES), []);
});

test("a conversation open in two terminals is one session: the copy whose agent changed last, whatever order Herdr lists them in", () => {
  for (const terms of [[fromPhone(), fromDesktop()], [fromDesktop(), fromPhone()]]) {
    const live = liveAgents(withPlaces(terms, () => PANES, SPACES), { agents: [], spaces: SPACES, pids: {} });
    const sessions = liveSessions(live, {}, { version: 1, records: {} }, { config: CONFIG, exists: () => true, now: 1000 });
    assert.deepEqual(sessions.map((s) => [s.address, s.tab, s.state]), [["t2", "new", "working"]]);
    assert.deepEqual(sessionRows(sessions, live, CONFIG).map((r) => [r.address, r.tab]), [["t2", "new"]]);
    assert.deepEqual(live.map((a) => a.address), ["t2", "t1"], "the other copy stays known, so its own tab's buttons work");
  }
});

test("a copy with a tab goes before one that has none, even a later one; a copy that never reported counts from its start", () => {
  const row = (address, tab, changedAt, id = "S") => ({ row: { address, id, tab }, term: { address, created_ms: 0, status_ms: changedAt } });
  const order = (...copies) => currentFirst(copies.map((c) => c.row), copies.map((c) => c.term)).map((a) => a.address);
  assert.deepEqual(order(row("a", null, 9), row("b", "x", 1)), ["b", "a"]);
  assert.deepEqual(order(row("a", "x", 5), row("b", "y", 5)), ["a", "b"], "equal copies keep Herdr's order");
  assert.deepEqual(order(row("a", "x", 1), row("other", "z", 0, "T"), row("b", "y", 2)), ["b", "a", "other"]);
  const startedLast = [claude("t3", { status_ms: 40 }), claude("t4", { created_ms: 50 })];
  assert.deepEqual(liveAgents(startedLast, { agents: [], spaces: SPACES, pids: {} }).map((a) => a.address), ["t4", "t3"]);
});

test("the other copy's tab belongs to the session's project, so it does not show in every project", () => {
  const sessions = [{ id: "S", tab: "new", projectId: "shop", dir: "/Users/a/p" }];
  const live = [{ id: "S", tab: "new" }, { id: "S", tab: "old" }, { id: "S", tab: null }, { id: "gone", tab: "z" }];
  assert.deepEqual(copyTabs(sessions, live).map((s) => [s.tab, s.projectId]), [["old", "shop"]]);
});

const START = "patchbay.history.start";
const resume = async (over = {}) => {
  H.programs = [{ key: "claude", name: "Claude Code", run: ["claude"] }];
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  H.spaces = SPACES;
  H.shared[START] = { at: Date.now(), kind: "resume", agent: "claude", id: "S", cwd: "/Users/a/p", ...over };
  const view = Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: CONFIG, historyStartAt: 0, pids: {} });
  const spawned = [];
  view.historyStartTick({ spawn: (f) => spawned.push(f()), notify() {} });
  await Promise.all(spawned);
  return H.runs.map(([name]) => name);
};

test("resuming a conversation that is already running goes to it and starts no second copy", async () => {
  for (const kind of ["resume", "worktree"]) {
    resetHost();
    H.terminals = [fromPhone()];
    H.panes = PANES;
    assert.deepEqual(await resume({ kind }), ["tab.select", "pane.focus"]);
    assert.deepEqual([H.runs[0][1], H.runs[1][1], H.opened], [{ id: "old" }, { terminal: "t1" }, []]);
  }
});

test("a running conversation with no tab at all is peeked at, not started again", async () => {
  H.terminals = [fromPhone()];
  assert.deepEqual(await resume(), ["terminal.peek"]);
});

test("a conversation whose terminal is back at the shell is resumed", async () => {
  H.terminals = [claude("t1", { program: { key: "shell", shell: true }, foreground: { argv: ["zsh"], pid: 8, cwd: "/Users/a/p" } })];
  assert.ok((await resume()).includes("tab.new"));
});

test("a running conversation Herdr has no session label for is known from the sidebar's published rows; a row whose agent has gone does not hold the resume back", async () => {
  const published = () => { H.shared["patchbay.sessions"] = { boot: Date.now(), rows: [{ id: "S", tab: "new", address: "t2" }] }; };
  H.terminals = [claude("t2", { labels: { "herdr.tab": "new", "herdr.space": "sp" } })];
  published();
  assert.deepEqual(await resume(), ["tab.select", "pane.focus"]);
  resetHost();
  H.terminals = [];
  published();
  assert.ok((await resume()).includes("tab.new"));
});
