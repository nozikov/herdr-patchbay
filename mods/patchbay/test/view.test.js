import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { takeAct, stackActive, childFor, flip, wantedView, actForTab, actSession, resendView, STACK, START, chatless, hasChatAgent } from "../lib/view.js";

const LATE = 2000;

test("an act is taken once, with a known view; replays and older ones (not newer than the marker) are not", () => {
  const a = { id: "s1", addr: "t1", view: "chat", at: 100 };
  assert.deepEqual(takeAct(a, 0, { now: 150, ready: true, late: LATE }), { take: a, at: 100 });
  assert.deepEqual(takeAct(a, 100, { now: 150, ready: true, late: LATE }), { take: null, at: 100 }, "seen already");
  assert.deepEqual(takeAct({ ...a, view: "split" }, 0, { now: 150, ready: true, late: LATE }), { take: null, at: 100 });
  assert.deepEqual(takeAct(null, 7, { now: 150, ready: true, late: LATE }), { take: null, at: 7 });
  assert.deepEqual(takeAct({ view: "chat" }, 7, { now: 150, ready: true, late: LATE }), { take: null, at: 7 });
});

test("a replay after a restart is not applied: the marker is seeded from the shared value", () => {
  const leftInSharedJsonByTheLastRun = { id: "s1", view: "chat", at: 5000 };
  const markerSeededAtInitFromTheSharedValue = leftInSharedJsonByTheLastRun.at;
  assert.equal(takeAct(leftInSharedJsonByTheLastRun, markerSeededAtInitFromTheSharedValue, { now: 9_000_000, ready: true, late: LATE }).take, null);
});

test("not ready: an act waits, until it is too late, then it is dropped", () => {
  const a = { id: "s1", view: "chat", at: 1000 };
  assert.deepEqual(takeAct(a, 0, { now: 1500, ready: false, late: LATE }), { take: null, at: 0 }, "waits");
  assert.deepEqual(takeAct(a, 0, { now: 3500, ready: false, late: LATE }), { take: null, at: 1000 }, "dropped");
});

test("the stack's active child is read from the layout tree", () => {
  const tree = { id: "root", children: [{ id: "work", children: [{ id: "work-body", children: [
    { id: STACK, type: "stack", active: "chat", children: [{ id: "main" }, { id: "chat" }] }, { id: "panel" }] }] }] };
  assert.equal(stackActive(tree, STACK), "chat");
  assert.equal(stackActive({ ...tree, children: [] }, STACK), null);
  assert.equal(stackActive({ id: STACK, type: "stack", children: [{ id: "main" }, { id: "chat" }] }, STACK), "main", "no active: the first child");
  assert.equal(stackActive(null, STACK), null);
});

test("child for a view, flip", () => {
  assert.equal(childFor("chat"), "chat");
  assert.equal(childFor("terminal"), "main");
  assert.equal(childFor("other"), "main");
  assert.equal(flip("chat"), "terminal");
  assert.equal(flip("terminal"), "chat");
  assert.equal(flip(undefined), "chat");
});

test("the wanted view: this copy's own memory, then the row's, else terminal; no agent: terminal", () => {
  const local = new Map([["s1", "chat"]]);
  assert.equal(wantedView({ id: "s1", view: "terminal" }, local), "chat");
  assert.equal(wantedView({ id: "s2", view: "chat" }, local), "chat");
  assert.equal(wantedView({ id: "s3" }, local), "terminal");
  assert.equal(wantedView(null, local), "terminal");
});

test("the wanted view: a session with no view of its own gets the default one (config.chat.defaultView), Chat only for an agent the chat reads", () => {
  const local = new Map([["s1", "terminal"]]);
  assert.equal(wantedView({ id: "s3", view: null, agent: "claude" }, local, "chat"), "chat");
  assert.equal(wantedView({ id: "s3", view: "terminal" }, local, "chat"), "terminal", "its own view wins");
  assert.equal(wantedView({ id: "s1", view: null }, local, "chat"), "terminal", "this copy's memory wins");
  assert.equal(wantedView({ id: "s3" }, local, "split"), "terminal", "an unknown default: terminal");
  assert.equal(wantedView(null, local, "chat"), "terminal", "no session: terminal");
  assert.equal(wantedView({ id: "s4", view: null, agent: "opencode" }, local, "chat"), "chat");
  assert.equal(wantedView({ id: "s4", view: null, agent: "codex" }, local, "chat"), "chat");
  assert.equal(wantedView({ id: "s4", view: null, agent: "pi" }, local, "chat"), "chat");
});

test("an act is for the shown tab when its terminal is in it, else when it names the shown session", () => {
  const terms = [{ address: "t1", tab: "tbA" }, { address: "t2", tab: "tbB" }];
  assert.equal(actForTab({ addr: "t1" }, "tbA", terms, null), true);
  assert.equal(actForTab({ addr: "t2" }, "tbA", terms, { id: "s1" }), false);
  assert.equal(actForTab({ id: "s1" }, "tbA", terms, { id: "s1" }), true);
  assert.equal(actForTab({ id: "s9" }, "tbA", terms, { id: "s1" }), false);
  assert.equal(actForTab({ addr: null, id: null, view: "terminal" }, "tbA", terms, null), false);
});

test("an act from a chat with no log yet (no session id) is for the shown tab when it names the shown row's terminal, even one Herdr does not list as an agent", () => {
  assert.equal(actForTab({ addr: "t89", id: null, view: "terminal" }, "tbA", [], { id: "s1", address: "t89" }), true);
  assert.equal(actForTab({ addr: "t90", id: null, view: "terminal" }, "tbA", [], { id: "s1", address: "t89" }), false);
});

test("the session an act is for: by its live address first, else its id when that is live", () => {
  const live = [{ id: "s1", address: "t1" }, { id: "s2", address: "t2" }];
  assert.equal(actSession({ addr: "t2", id: "stale" }, live), "s2");
  assert.equal(actSession({ addr: "t9", id: "s1" }, live), "s1");
  assert.equal(actSession({ addr: null, id: "s1" }, live), "s1");
  assert.equal(actSession({ addr: "t9", id: "s9" }, live), null);
  assert.equal(actSession({ addr: null, id: null }, live), null);
});

test("Terminal asked for a session whose row has no view yet (null): still posted until the row has it", () => {
  const unsaved = new Map([["s1", { view: "terminal", addr: "t1", at: 1000, tries: 0 }]]);
  const r = resendView(unsaved, { fresh: true, rows: [{ id: "s1", view: null }] }, 9000, 1500);
  assert.deepEqual(r.act, { id: "s1", addr: "t1", view: "terminal", at: 9000 });
  assert.equal(resendView(unsaved, { fresh: true, rows: [{ id: "s1", view: "terminal" }] }, 99999, 1500).act, null);
  assert.equal(unsaved.size, 0);
});

test("a view the sidebar has not kept is posted again once its rows are this run's (it seeds past acts made before it started, so one posted before then is never kept), until they show it", () => {
  const GAP = 1500;
  const unsaved = new Map([["s1", { view: "chat", addr: "t1", at: 1000, tries: 0 }]]);
  let r = resendView(unsaved, { fresh: false, rows: [{ id: "s1", view: "terminal" }] }, 9000, GAP);
  assert.equal(r.act, null, "the sidebar has not started this run (stale rows): nothing is posted");
  assert.equal(unsaved.get("s1").tries, 0, "stale rows: nothing is counted");
  r = resendView(unsaved, { fresh: true, rows: [{ id: "s1", view: "terminal" }] }, 9000, GAP);
  assert.deepEqual(r.act, { id: "s1", addr: "t1", view: "chat", at: 9000 }, "this run's rows: the act again, with a new time");
  assert.equal(unsaved.get("s1").tries, 1);
  assert.equal(resendView(unsaved, { fresh: true, rows: [{ id: "s1", view: "terminal" }] }, 9500, GAP).act, null, "not again within GAP");
  r = resendView(unsaved, { fresh: true, rows: [{ id: "s1", view: "chat" }] }, 12000, GAP);
  assert.equal(r.act, null); assert.equal(unsaved.has("s1"), false, "kept: forgotten");
  const u2 = new Map([["s2", { view: "chat", addr: "t2", at: 0, tries: 3 }]]);
  assert.equal(resendView(u2, { fresh: true, rows: [{ id: "s2", view: "terminal" }] }, 99999, GAP).act, null, "at most 3 tries");
  assert.equal(u2.has("s2"), false, "three tries: given up");
  const u3 = new Map([["s3", { view: "chat", addr: "t3", at: 0, tries: 0 }]]);
  assert.equal(resendView(u3, { fresh: true, rows: [] }, 5000, GAP).act, null, "a session not in the rows yet: not posted");
  assert.equal(u3.has("s3"), true, "a session not in the rows yet: kept");
  resendView(u3, { fresh: true, rows: [] }, 60001, GAP);
  assert.equal(u3.has("s3"), false, "still missing a minute on: forgotten");
});

test("resendView posts one act per call, as the act is a single shared key a second one would overwrite", () => {
  const unsaved = new Map([["s1", { view: "chat", addr: "t1", at: 0, tries: 0 }], ["s2", { view: "chat", addr: "t2", at: 0, tries: 0 }]]);
  const rows = [{ id: "s1", view: "terminal" }, { id: "s2", view: "terminal" }];
  assert.equal(resendView(unsaved, { fresh: true, rows }, 9000, 1500).act.id, "s1");
  assert.equal(resendView(unsaved, { fresh: true, rows }, 9000, 1500).act.id, "s2");
  assert.equal(resendView(unsaved, { fresh: true, rows }, 9000, 1500).act, null);
});

test("restartHold: while the chat restarts a tab's agent (shared patchbay.chat.restarting), chat stays on that tab", async () => {
  const { restartHold } = await import("../lib/view.js");
  const hold = { addr: "t1", tab: "tb1", until: 5000 };
  assert.equal(restartHold(hold, "tb1", 4000), true);
  assert.equal(restartHold(hold, "tb2", 4000), false);
  assert.equal(restartHold(hold, "tb1", 5001), false);
  assert.equal(restartHold(null, "tb1", 0), false);
  assert.equal(restartHold({ tab: "tb1", until: "x" }, "tb1", 0), false);
  assert.equal(restartHold(hold, null, 0), false);
});

test("STACK is the layout's work-view stack, its children the terminal, the first screen and the chat", () => {
  const layout = JSON.parse(readFileSync(new URL("../../../layouts/patchbay.json", import.meta.url), "utf8"));
  const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
  const stack = find(layout, STACK);
  assert.equal(stack.type, "stack");
  assert.deepEqual(stack.children.map((c) => c.id), [childFor("terminal"), START, childFor("chat")]);
});

test("chatless: a session with no conversation yet has a chat only when the chat reads its agent (it starts empty there)", () => {
  assert.equal(chatless({ id: "t-x-1", bare: true, agent: "nosuchagent" }), true);
  assert.equal(chatless({ id: "t-x-1", bare: true, agent: "opencode" }), false);
  assert.equal(chatless({ id: "t-x-1", bare: true, agent: "codex" }), false);
  assert.equal(chatless({ id: "t-x-1", bare: true, agent: "pi" }), false);
  assert.equal(chatless({ id: "s1", bare: false, agent: "nosuchagent" }), false);
  assert.equal(wantedView({ id: "t-x-1", bare: true, agent: "nosuchagent", view: "chat" }, new Map([["t-x-1", "chat"]]), "chat"), "terminal");
});

test("hasChatAgent: a tab's agent the chat reads, by Herdr's app name alone (claude-code, OpenCode and Pi too), no session id needed, as discovery can lag behind the live agent (Codex's shared daemon most of all)", () => {
  const agents = [{ address: "t1", tab: "tb1", app: "claude-code" }, { address: "t2", tab: "tb2", app: "claude" }, { address: "t3", tab: "tb3", app: "opencode" }, { address: "t4", tab: "tb4", app: "pi" }];
  assert.deepEqual(["tb1", "tb2", "tb3", "tb4", "tb9", null].map((tab) => hasChatAgent(tab, agents)), [true, true, true, true, false, false]);
});
