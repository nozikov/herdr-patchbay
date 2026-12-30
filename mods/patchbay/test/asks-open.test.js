import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { CFG, S } from "./sidebar-kit.mjs";
const { default: Patchbay } = await import("../main.js");
const { CHAT_PREFS, OWNER_ASKS, TAB_SELECT, VIEW_ACT } = await import("../roles/shared.js");

const cx = { spawn: (f) => f(cx), notify() {} };
const lead = (over = {}) => S("lead", "idle", 3, { worldId: "fw", projectId: null, coordinates: "fw", address: "t3", ...over });
const VIDEO = S("video", "idle", 1, { name: "484 Year video", address: "t9" });
let v, woken;

beforeEach(() => {
  resetHost({ shared: { [OWNER_ASKS]: { worlds: { fw: [{ id: "q1", text: "Publish?", at: 5 }] } }, [CHAT_PREFS]: { codeWrap: false, asksFolded: true } } });
  woken = [];
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, store: { records: {} } });
  v.listed = () => [lead(), VIDEO];
  v.sessions = v.listed;
  v.isAsleep = (id) => id === "nap";
  v.parkResume = async (id) => { woken.push(id); };
});

test("the number opens the coordinator's chat with the list unfolded, and keeps the chat's other settings", () => {
  v.openAsks("fw", cx);
  assert.deepEqual(H.runs, [[TAB_SELECT, { id: "tlead" }]]);
  assert.deepEqual(H.shared[CHAT_PREFS], { codeWrap: false, asksFolded: false });
  const { id, addr, view } = H.shared[VIEW_ACT];
  assert.deepEqual([id, addr, view], ["lead", "t3", "chat"]);
});

test("a coordinator whose agent has no chat just opens", () => {
  v.listed = v.sessions = () => [lead({ agent: "hermes" })];
  v.openAsks("fw", cx);
  assert.equal(H.shared[VIEW_ACT], undefined);
  assert.equal(H.runs.length, 1);
});

const press = (over) => v.menuAct({ name: "openAsked", kind: "session", id: "video", address: "t9", sessionName: "484 Year video", at: 1, ...over }, cx);

test("«Open session» finds the session by its id, after /clear by its terminal, after a restart by its name", () => {
  press();
  press({ id: "old" });
  press({ id: "old", address: "t77" });
  assert.deepEqual(H.runs, Array(3).fill([TAB_SELECT, { id: "tvideo" }]));
});

test("a session asleep is woken", () => {
  v.listed = () => [{ ...VIDEO, id: "nap", tab: null, address: null, asleep: { at: 1 } }];
  press({ id: "nap" });
  assert.deepEqual(woken, ["nap"]);
});

test("a session that is gone is explained in words, nothing opens", () => {
  press({ id: "x", address: null, sessionName: "Gone" });
  assert.deepEqual(H.runs, []);
  assert.equal(H.notified.length, 1);
  assert.equal(H.notified[0].title, "This session is closed");
  assert.match(H.notified[0].body, /History: .*Gone/);
  assert.equal(H.notified[0].level, "info");
});

test("the world's number opens the coordinator's list also when every question in it is a topic's", () => {
  H.shared[OWNER_ASKS] = { worlds: { fw: [{ id: "q1", text: "CSV?", at: 5, to: "session", session: { id: "video", name: "484 Year video" } }] } };
  v.openAsks("fw", cx);
  assert.deepEqual([H.shared[VIEW_ACT].id, H.shared[VIEW_ACT].view], ["lead", "chat"]);
});
