import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { H, resetHost, reset, state } from "./stubs/ui.mjs";
import { hasStartScreen } from "../lib/view.js";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");
const NEW = "patchbay.new.request";

const LAYOUT = JSON.parse(readFileSync(new URL("../../../layouts/patchbay.json", import.meta.url), "utf8"));
const tree = (active) => ({ id: "root", children: [{ id: "work-view", active, children: [{ id: "main" }, { id: "start" }, { id: "chat" }] }] });
const keys = () => Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: null, views: new Map(), unsaved: new Map(),
  opened: new Map(), openingAt: 0, viewTab: "t1", viewAt: 0, keysStart: Date.now(),
  store: { records: {} } });
const selects = () => H.runs.filter(([name]) => name === "layout.select").map(([, args]) => args.child);

beforeEach(() => resetHost());

test("the layout holds the first screen next to the terminal and the chat", () => {
  assert.equal(hasStartScreen(LAYOUT), true);
});

test("with no session at all the middle shows the first screen", () => {
  H.tree = tree("main");
  keys().viewTick();
  assert.deepEqual(selects(), ["start"]);
});

test("the first space brings the terminal back", () => {
  H.tree = tree("start");
  H.spaces = [{ id: "sp1", tabs: [] }];
  keys().viewTick();
  assert.deepEqual(selects(), ["main"]);
});

test("a person with sessions never sees it", () => {
  H.tree = tree("chat");
  H.spaces = [{ id: "sp1", tabs: [] }];
  const view = keys();
  view.viewOnRedraw();
  assert.deepEqual(selects().filter((child) => child === "start"), []);
});

const asleep = { asleepAt: 5, asleepSnap: { agent: "claude", cwd: "/w" } };
const shows = (view) => { H.tree = tree("main"); view.viewTick(); return selects().includes("start"); };

test("nothing known yet is not the same as no sessions: the first screen waits", () => {
  H.machines = [{ name: null, layout: "loading" }];
  assert.equal(shows(keys()), false, "the layout of this computer is still read");
  H.machines = [{ name: null, layout: "unavailable" }, { name: "box", layout: "ready" }];
  assert.equal(shows(keys()), false, "the core of this computer does not answer");
  H.machines = [{ name: null, layout: "ready" }];
  assert.equal(shows(Object.assign(keys(), { store: null })), false, "the sessions are not read yet");
});

function publishedBy(records) {
  const view = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, boot: Date.now() + 1,
    config: parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "W", projects: [{ id: "p", name: "p", folder: "/w" }] }] }), "/h"),
    store: { version: 1, records }, live: [], knownKeys: new Set(), logs: new Map(), published: {} });
  view.publish([]);
  return H.shared["patchbay.sessions.board"];
}

test("a person whose only session sleeps keeps the terminal: through what the sidebar really publishes", () => {
  publishedBy({ a: asleep });
  assert.equal(shows(Object.assign(keys(), { store: { records: {} } })), false, "a copy of the store up to five minutes old does not decide");
  H.shared = {};
  publishedBy({ a: { ...asleep, parkedAt: 4, parkedReason: "later", parkedSnap: { agent: "claude", cwd: "/w" } } });
  assert.equal(shows(Object.assign(keys(), { store: { records: {} } })), false, "a blocked session that sleeps is a session too");
  H.shared = {};
  publishedBy({ a: { parkedAt: 4, parkedReason: "later", parkedSnap: { agent: "claude", cwd: "/w" } } });
  assert.equal(shows(Object.assign(keys(), { store: null })), true, "only a closed card is left: no session");
});

test("without the sidebar's cards the file says whether a session sleeps", () => {
  assert.equal(shows(Object.assign(keys(), { store: { records: { a: asleep } } })), false);
  assert.equal(shows(keys()), true);
});

test("its button asks for a new session", () => {
  const view = Object.assign(Object.create(Patchbay.prototype), { role: "start", config: null, configAt: 0, startCx: { timer: { after() {} } } });
  reset();
  view.render();
  state.clicks["pb-start-new"]({ }, { stop_propagation() {}, notify() {} });
  assert.equal(H.shared[NEW].projectId, null);
});
