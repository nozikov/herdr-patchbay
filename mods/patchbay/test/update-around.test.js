import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { asleepSessions, inTheirTabs, namedBack, withoutLeft } from "../lib/asleep.js";
import { wakeLive } from "../lib/asleep-store.js";
import { rowLine } from "../lib/status-tree.js";
import { sessionRows } from "../lib/jump.js";
import { parseStore, serializeStore } from "../lib/store.js";
import { t } from "../lib/i18n.js";
import { heldByDaemon, placeRefusal } from "../lib/update-rules.js";
import { unopened } from "../lib/update-left.js";
import { slatesShare } from "../lib/clean-slate.js";
import { heldByCleanSlate } from "../lib/coordinator-report.js";

const { default: Patchbay } = await import("../main.js");
const { HISTORY_START, MENU_ACT } = await import("../roles/shared.js");
const { askRetry } = await import("../roles/update.js");

const CFG = { ...parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "p1", name: "Proj", folder: "/w/p1" }] }] }), "/h"), language: "en" };
const ID = "0a1b2c3d-2222-4222-8333-444455556661";
const live = { id: ID, agent: "claude", address: "t3", tab: "tab3", name: "C", state: "idle", coordinates: "fw", worldId: "fw", lastAt: 10, children: [], program: { key: "claude" } };
const asleepRecord = (failed) => ({ coordinates: "fw", asleepAt: 5, asleepSnap: { agent: "claude", cwd: "/h/x", name: "C" },
  updatedAt: 5, updateLeft: { at: 5, address: "t3", tab: "tab3", space: null, from: "2.1.356", to: "2.1.358", failed } });

let view;
beforeEach(() => {
  resetHost();
  view = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CFG, live: [{ id: ID, address: "t3", pid: 10, agent: "claude" }],
    store: { version: 1, records: { [ID]: { coordinates: "fw" } } }, logs: new Map(), cleanSlates: new Map(), sessions: () => [live] });
});

const items = () => H.opened.at(-1).props.items;
const knows = (running, installed) => { view.cliVersions = new Map([[ID, { pid: 10, at: Date.now(), running, installed }]]); };

test("the menu offers the update only when another version is installed, with its number", async () => {
  knows("2.1.358", "2.1.358");
  await view.menu({ id: ID });
  assert.ok(!items().includes("updateNow"));
  knows("2.1.356", "2.1.358");
  await view.menu({ id: ID });
  assert.ok(items().includes("updateNow"));
  assert.deepEqual(H.opened.at(-1).props.update, { from: "2.1.356", to: "2.1.358" });
});

test("the menu opens even when the versions cannot be read", async () => {
  H.exec = () => { throw new Error("busy"); };
  await view.menu({ id: ID });
  assert.ok(items().includes("finish") && !items().includes("updateNow"));
});

test("versions known for another process of the session say nothing about this one", async () => {
  knows("2.1.356", "2.1.358");
  view.live = [{ ...view.live[0], pid: 11 }];
  await view.menu({ id: ID });
  assert.ok(!items().includes("updateNow"));
});

test("one that did not open offers one more try instead of waking up, and nothing while it still moves", async () => {
  view.sessions = () => [];
  view.live = [];
  for (const [failed, wanted] of [[true, ["updateRetry"]], [false, []]]) {
    view.store = { version: 1, records: { [ID]: asleepRecord(failed) } };
    await view.menu({ id: ID });
    assert.deepEqual(items().filter((x) => ["wake", "updateRetry", "updateNow"].includes(x)), wanted);
  }
});

test("the row says where it moves or that it did not open; the mark outlives a restart of Patchbay", () => {
  const words = (failed) => {
    const store = parseStore(serializeStore({ version: 1, records: { [ID]: asleepRecord(failed) } }));
    return rowLine(asleepSessions(store, [], CFG)[0], (key, params) => t("en", key, params)).line;
  };
  assert.deepEqual([words(false), words(true)], [t("en", "update.lead.going", { to: "2.1.358" }), t("en", "update.lead.failed")]);
});

test("its tab keeps the session's name and world, and the bare terminal does not show as a terminal of its own", () => {
  const asleep = asleepSessions({ version: 1, records: { [ID]: asleepRecord(false) } }, [], CFG);
  assert.deepEqual(withoutLeft([{ address: "t3" }, { address: "t9" }], asleep).map((sh) => sh.address), ["t9"]);
  const [tabbed] = inTheirTabs(asleep);
  assert.deepEqual([tabbed.tab, tabbed.name, tabbed.worldId], ["tab3", "C", "fw"]);
});

test("the chat learns of the newer version from the session's row", () => {
  const update = { from: "1", to: "2" };
  assert.deepEqual(sessionRows([live], view.live, CFG, new Map([[ID, update]]))[0].update, update);
  assert.equal("update" in sessionRows([live], view.live, CFG)[0], false);
});

test("reports for one that moves, was cut short or did not open wait until it opens, however long; closing the session for good lets them go", () => {
  const records = { [ID]: asleepRecord(true), other: asleepRecord(false) };
  const [held] = unopened({ records });
  assert.deepEqual([held.id, held.worldId, unopened({ records }).length], [ID, "fw", 2]);
  assert.ok(heldByCleanSlate(slatesShare(new Map(), [held]).slates, { card: { startedFrom: ID }, target: null, worldId: "fw", now: Date.now() + 1e12 }));
  assert.deepEqual(unopened({ records: { [ID]: { ...asleepRecord(true), archived: true } } }), []);
});

test("an agent on its way back, not named yet, is the session that moves, not a second one beside it", () => {
  const store = { records: { [ID]: asleepRecord(false) } }, bare = { id: "t-t3-77", address: "t3" }, other = { id: "t-t9-78", address: "t9" };
  assert.deepEqual(namedBack([bare, other], store), [{ id: ID, address: "t3" }, other]);
  assert.deepEqual(namedBack([bare, other], { records: { [ID]: asleepRecord(true) } }), [bare, other]);
});

test("a session on its way back is not taken for a woken one before its box is seen, whatever the mod remembers after a reload", () => {
  const store = { version: 1, records: { [ID]: asleepRecord(false) } }, back = [{ id: ID, address: "t3" }];
  assert.equal(wakeLive(store, back, null, 9), store);
  assert.equal(wakeLive({ version: 1, records: { [ID]: asleepRecord(true) } }, back, null, 9).records[ID].asleepAt, undefined);
});

test("an ordinary wake does not open a move cut short, or one that asks something, a second time", async () => {
  for (const asks of [false, true]) {
    view.store = { version: 1, records: { [ID]: { ...asleepRecord(false), updateLeft: { ...asleepRecord(false).updateLeft, asks } } } };
    view.sessions = () => [];
    view.readCx = { spawn: (f) => f({}) };
    for (const quiet of [true, false]) await view.parkResume(ID, { quiet });
  }
  assert.equal(H.shared[HISTORY_START], undefined);
  assert.equal(rowLine(asleepSessions(parseStore(serializeStore(view.store)), [], CFG)[0], (key, params) => t("en", key, params)).line, t("en", "update.lead.asks"));
});

test("a wake asked by a waiting report or answer does not try again by itself; the owner's press does", async () => {
  view.store = { version: 1, records: { [ID]: asleepRecord(true) } };
  view.sessions = () => [];
  const asked = [];
  view.updateRetry = (id) => { asked.push(id); };
  view.readCx = { spawn: (f) => f() };
  await view.parkResume(ID, { quiet: true });
  assert.deepEqual(asked, []);
  await view.parkResume(ID);
  assert.deepEqual(asked, [ID]);
});

test("Try again in the notice reaches the sidebar as an act", () => {
  askRetry();
  assert.equal(H.shared[MENU_ACT].name, "updateRetry");
});

test("a Codex started by hand keeps its conversation in the background, so it is refused in words; one started by Patchbay is not", () => {
  const facts = { cwd: "/x", shell: true, copies: 1, box: "empty", commands: false };
  const by = (agent, argv) => placeRefusal({ ...facts, inDaemon: heldByDaemon(agent, argv) });
  assert.deepEqual([by("codex", ["codex"]), by("codex", ["codex", "--no-daemon"]), by("claude", ["claude"])], ["daemon", null, null]);
  assert.notEqual(t("ru", "update.no.daemon.body"), "update.no.daemon.body");
});
