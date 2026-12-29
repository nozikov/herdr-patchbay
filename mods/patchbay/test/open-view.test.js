import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { openRuns, viewOfTab, behind } from "../lib/view.js";
import { openedTab, NAME_WAIT_MS, OPENED_HOLD_MS } from "../lib/opening.js";
import { tabsShare } from "../lib/tabs.js";

const { default: Patchbay } = await import("../main.js");
const { openTab, launchPlan } = await import("../roles/new-create.js");
const { OPENING, ROWS, TABS, TAB_SELECT } = await import("../roles/shared.js");
const { showTab, showRuns } = await import("../roles/open-tab.js");

const NOW = Date.UTC(2026, 11, 25, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
beforeEach(() => { mock.timers.setTime(NOW); resetHost(); });

const treeOn = (active) => ({ id: "root", children: [{ id: "work-view", active, children: [{ id: "main" }, { id: "chat" }] }] });
const row = (id, tab, address, extra = {}) => ({ id, tab, address, state: "idle", view: null, agent: "claude", ...extra });
const toView = (child) => ["layout.select", { stack: "work-view", child }];
const toTab = (id) => [TAB_SELECT, { id }];
const DEFAULT_CHAT = parseConfig('{"chat":{"defaultView":"chat"}}', "/h");

function keysCopy({ active = "main", rows = [], config = parseConfig("{}", "/h"), over = {} } = {}) {
  H.tree = treeOn(active);
  H.focused = { tab: "t1", terminal: "a1" };
  H.shared[ROWS] = { boot: NOW, rows };
  H.onRun = (name, args) => { if (name === "layout.select") H.tree.children[0].active = args.child; };
  return Object.assign(Object.create(Patchbay.prototype), { role: "keys", config, store: null, pids: {}, knownKeys: new Set(),
    keysStart: NOW, keysReady: true, views: new Map(), unsaved: new Map(), opened: new Map(), openingAt: 0, viewTab: "t0", viewAt: 0, viewDebug: null, ...over });
}

test("the view is chosen before the tab in the same turn, so no frame shows the new tab in the old view", () => {
  assert.deepEqual(openRuns(treeOn("main"), "chat", [toTab("t2")]), [toView("chat"), toTab("t2")]);
  assert.deepEqual(openRuns(treeOn("chat"), "terminal", [toTab("t2")]), [toView("main"), toTab("t2")]);
});

test("a view that shows already, one nobody knows, and a layout without the two views only open the tab", () => {
  assert.deepEqual(openRuns(treeOn("chat"), "chat", [toTab("t2")]), [toTab("t2")]);
  assert.deepEqual(openRuns(treeOn("chat"), null, [toTab("t2")]), [toTab("t2")]);
  assert.deepEqual(openRuns({ id: "root", children: [] }, "chat", [toTab("t2")]), [toTab("t2")]);
});

test("a tab's view as published: chat when named so, else terminal; unknown while nothing is published or there is no tab", () => {
  const tabs = { t1: { view: "chat" }, t2: {} };
  assert.deepEqual(["t1", "t2", "t3"].map((tab) => viewOfTab(tabs, tab)), ["chat", "terminal", "terminal"]);
  assert.equal(viewOfTab(undefined, "t1"), null);
  assert.equal(viewOfTab(tabs, null), null);
});

test("the sidebar publishes the view a tab opens in: the remembered one, else the default, and never chat for an agent the chat cannot read", () => {
  const session = (tab, over) => ({ id: tab, tab, name: tab, state: "idle", agent: "claude", ...over });
  const share = (config) => tabsShare([session("t1", { view: "chat" }), session("t2", {}), session("t3", { view: "terminal" }),
    session("t4", { view: "chat", bare: true, agent: "nosuchagent" })], config, () => null);
  const views = (config) => Object.values(share(config)).map((x) => x.view);
  assert.deepEqual(views(parseConfig("{}", "/h")), ["chat", undefined, undefined, undefined]);
  assert.deepEqual(views(DEFAULT_CHAT), ["chat", "chat", undefined, undefined]);
});

test("every way Patchbay opens a session picks its view with its tab", () => {
  H.tree = treeOn("main");
  H.shared[TABS] = { tabs: { t2: { view: "chat" } } };
  const copy = (over) => Object.assign(Object.create(Patchbay.prototype), over);
  const ways = [
    () => showTab("t2"),
    () => copy({ asleep: new Set() }).open({ id: "s2", tab: "t2" }, {}),
    () => copy({}).pick({ tab: "t2" }),
    () => copy({ iw: { done: false } }).ideaGo({ work: { tab: "t2" } }),
    () => copy({ cw: { child: { kind: "task" }, session: { tab: "t2" } } }).childOpen(),
    () => showRuns([toTab("t2"), ["pane.focus", { terminal: "a2" }]]),
  ];
  for (const way of ways) {
    H.runs.length = 0;
    way();
    assert.deepEqual(H.runs.slice(0, 2), [toView("chat"), toTab("t2")]);
  }
});

test("back, forward and next in the keys copy use the view it remembers itself, ahead of what the sidebar has published", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1"), row("s2", "t2", "a2")] });
  v.views.set("s2", "chat");
  v.visits = { list: [{ id: "s2", at: NOW - 9000 }, { id: "s1", at: NOW - 5000 }], at: 1, going: null };
  assert.equal(v.viewFor("t2"), "chat");
  assert.equal(v.viewFor("t1"), "terminal");
  showTab("t2", v.viewFor("t2"));
  assert.deepEqual(H.runs, [toView("chat"), toTab("t2")]);
});

test("a tab changed by Herdr itself gets its view in the redraw that follows, not a beat later", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1", { view: "chat" })] });
  v.renderKeys();
  assert.deepEqual(H.runs, [toView("chat")]);
  assert.equal(v.viewTab, "t1");
  v.renderKeys();
  assert.equal(H.runs.length, 1, "once per tab change");
});

test("a redraw publishes nothing: setShared there would redraw every mod again", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1", { view: "chat" })] });
  H.events.length = 0;
  v.renderKeys();
  assert.deepEqual(H.events.filter(([kind]) => kind === "shared"), []);
});

test("the sidebar's own list is enough to choose a view: the store and the pids are not waited for", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1", { view: "chat" })], over: { keysReady: false } });
  v.renderKeys();
  assert.deepEqual(H.runs, [toView("chat")]);
});

test("a new tab that needs another view opens behind, and the keys copy is told which tabs were there", () => {
  H.tree = treeOn("main");
  H.spaces = [{ id: "sp1", tabs: [{ id: "t1" }] }];
  openTab("tab.new", { space: "sp1", name: "New" }, "chat");
  assert.deepEqual(H.runs, [["tab.new", { space: "sp1", name: "New", focus: false }]]);
  assert.deepEqual(H.shared[OPENING], { at: NOW, view: "chat", space: "sp1", tabName: "New", known: ["t1"] });
});

test("a terminal session over a terminal, a background start and another layout open as before", () => {
  const cases = [["main", "terminal", {}], ["main", "chat", { focus: false }], [null, "chat", {}]];
  for (const [active, view, args] of cases) {
    resetHost();
    H.tree = active && treeOn(active);
    openTab("tab.new", args, view);
    assert.deepEqual(H.runs, [["tab.new", args]]);
    assert.equal(H.shared[OPENING], undefined);
  }
});

test("a terminal session started from a chat opens behind too, so the old chat is not drawn over it", () => {
  H.tree = treeOn("chat");
  openTab("tab.new", {}, "terminal");
  assert.equal(H.shared[OPENING].view, "terminal");
  assert.equal(H.runs[0][1].focus, false);
});

test("a started session's view: its record's, else the default for its agent", () => {
  const plan = (over) => ({ cwd: "/w", agent: "claude", agentArgv: ["claude"], record: { name: "N", projectId: null, ...over } });
  const opened = (config, record) => {
    resetHost();
    H.tree = treeOn("main");
    launchPlan({ config }, plan(record));
    return H.shared[OPENING]?.view ?? "terminal";
  };
  const plain = parseConfig("{}", "/h");
  assert.equal(opened(plain, {}), "terminal");
  assert.equal(opened(plain, { view: "chat" }), "chat");
  assert.equal(opened(DEFAULT_CHAT, {}), "chat");
  assert.equal(opened(DEFAULT_CHAT, { view: "terminal" }), "terminal");
});

const SPACE = (...tabs) => [{ id: "sp1", tabs: [{ id: "t1" }, ...tabs] }];
const opening = (over) => ({ at: NOW, view: "chat", space: "sp1", tabName: null, known: ["t1"], ...over });

test("the opened tab is the new one with its name; a namesake that was there and a neighbour's start are not it", () => {
  const named = opening({ tabName: "New" });
  assert.equal(openedTab(SPACE(), named, NOW), null);
  assert.equal(openedTab(SPACE({ id: "t2", name: "New", named: true }), named, NOW), "t2");
  assert.equal(openedTab(SPACE({ id: "t2", name: "Other", named: true }), named, NOW), null);
  assert.equal(openedTab(SPACE({ id: "t2", name: "Other", named: true }), opening(), NOW), null);
  assert.equal(openedTab(SPACE({ id: "t2", name: "2", named: false }), opening(), NOW), "t2");
});

test("a tab whose name never comes is shown after a second rather than left behind", () => {
  const named = opening({ tabName: "New" });
  const tabs = SPACE({ id: "t2", name: "2", named: false });
  assert.equal(openedTab(tabs, named, NOW), null);
  assert.equal(openedTab(tabs, named, NOW + NAME_WAIT_MS), "t2");
});

test("the keys copy shows the tab opened behind together with its view, once", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1")], over: { viewTab: "t1" } });
  H.spaces = SPACE();
  H.shared[OPENING] = opening();
  v.renderKeys();
  assert.deepEqual(H.runs, [], "not there yet");
  H.spaces = SPACE({ id: "t2" });
  v.renderKeys();
  assert.deepEqual(H.runs, [toView("chat"), toTab("t2")]);
  v.renderKeys();
  assert.equal(H.runs.length, 2);
});

function justOpened(over = {}) {
  const v = keysCopy({ active: "chat", rows: [], over: { viewTab: "t1", opened: new Map([["t2", { view: "chat", until: NOW + OPENED_HOLD_MS }]]), ...over } });
  H.focused = { tab: "t2", terminal: "a2" };
  return v;
}

test("a session just opened in chat keeps it while its agent starts and its row is unknown or bare", () => {
  const v = justOpened();
  v.renderKeys();
  v.viewTick();
  H.shared[ROWS].rows = [row("bare:a2", "t2", "a2", { bare: true })];
  v.viewTick();
  assert.deepEqual(H.runs, []);
});

test("an agent that never came up gives the tab back to the terminal, where its error is", () => {
  const v = justOpened();
  v.viewTick();
  mock.timers.setTime(NOW + OPENED_HOLD_MS + 1);
  v.viewTick();
  assert.deepEqual(H.runs, [toView("main")]);
});

test("the owner's ⌘J on a session just opened wins over the view it was opened in", () => {
  const v = justOpened();
  v.renderKeys();
  v.keysView({ timer: { after() {} } });
  assert.deepEqual(H.runs, [toView("main")]);
  v.viewTick();
  v.viewTab = "t9";
  v.renderKeys();
  assert.deepEqual(H.runs, [toView("main")]);
});

test("a new tab opened behind lists every tab there was, in any space, so none of them is taken for it", () => {
  const spaces = [{ id: "sp1", tabs: [{ id: "t1" }] }, { id: "sp2", tabs: [{ id: "t2" }] }];
  assert.deepEqual(behind(treeOn("main"), "chat", spaces, {}, NOW), { at: NOW, view: "chat", space: null, tabName: null, known: ["t1", "t2"] });
});

test("a tab whose name never comes is shown by the quiet beat too, as nothing may redraw meanwhile", () => {
  const v = keysCopy({ rows: [row("s1", "t1", "a1")], over: { viewTab: "t1" } });
  H.spaces = SPACE({ id: "t2", name: "2", named: false });
  H.shared[OPENING] = opening({ tabName: "New" });
  v.renderKeys();
  assert.deepEqual(H.runs, []);
  mock.timers.setTime(NOW + NAME_WAIT_MS);
  v.viewTick();
  assert.deepEqual(H.runs, [toView("chat"), toTab("t2")]);
});

test("the header's Terminal | Chat switch on a session just opened wins as well, before its row is known", () => {
  const v = justOpened();
  v.renderKeys();
  H.shared["patchbay.view.act"] = { id: null, addr: "a2", view: "terminal", at: NOW + 1 };
  v.viewTick();
  assert.deepEqual(H.runs, [toView("main")]);
  v.viewTab = "t9";
  v.renderKeys();
  assert.deepEqual(H.runs, [toView("main")], "coming back to it keeps the choice");
});
