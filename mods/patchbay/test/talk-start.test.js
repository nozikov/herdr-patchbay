import "./stubs/hooks.mjs";
import { test, beforeEach, mock, after } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { startInput } from "../lib/coordinator-start.js";
import { planSession } from "../lib/new-session.js";
import { claimRecord, relink, parseStore } from "../lib/store.js";
import { moveParked } from "../lib/parked-store.js";
import { fallAsleep } from "../lib/asleep-store.js";
import { asleepSessions } from "../lib/asleep.js";
import { boardCards } from "../lib/parked.js";
import { talksShare } from "../lib/talks.js";
import { ownerWrote } from "../lib/owner-words.js";
import { briefWithTail, TALK_COORDINATOR_ERROR } from "../lib/coordinator-texts.js";
const { default: Patchbay } = await import("../main.js");
const { SESSION_ACTS, HISTORY_START, SESSIONS_BOARD, PENDING, OWNER_ASKS } = await import("../roles/shared.js");
const { postAct } = await import("../roles/session-acts.js");

const NOW = Date.UTC(2026, 10, 18, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const CONV = "0a1b2c3d-2222-4222-8333-444455556666";
const CFG = parseConfig(JSON.stringify({ version: 1, language: "en", defaultAgent: "claude", worlds: [{ id: "fw", name: "Eastley", projects: [
  { id: "product", folder: "/w/product", type: "code-product" }] }] }), "/h");
const PROGRAMS = [{ key: "claude", name: "Claude", run: ["claude"], installed: true }];
const args = { project: "product", name: "Export format", brief: "Decide.", talk: true };
const plan = (over = {}, perm = "ask") => {
  const input = startInput({ ...args, ...over }, { ...CFG, sessionStarts: { ...CFG.sessionStarts, perm } }, "Eastley");
  return planSession(input, CFG, { programs: PROGRAMS, home: "/h", branches: ["main"] });
};
beforeEach(() => resetHost({ home: "/h" }));

test("a topic opens in the project's folder unless a worktree is asked for, and its record says it is a topic", () => {
  assert.deepEqual([startInput(args, CFG).where, startInput({ ...args, where: "worktree" }, CFG).where], ["project", "worktree"]);
  assert.equal(plan().record.talk, true);
  assert.equal("talk" in plan({ talk: false }).record, false);
});

test("a topic that asks permission for commands may run only its two of Patchbay without a question; with full access nothing is added", () => {
  const allowed = (p) => p.agentArgv.slice(p.agentArgv.indexOf("--allowedTools"));
  assert.deepEqual(allowed(plan()).slice(0, 3), ["--allowedTools", "Bash(patchbay-ask *)", "Bash(patchbay-report *)"]);
  assert.ok(!plan({}, "full").agentArgv.includes("--allowedTools"));
  assert.ok(!plan({ talk: false }).agentArgv.includes("--allowedTools"));
});

test("the brief of a topic tells it to ask through the list and to report the outcome; it is not taken for the owner's words", () => {
  const text = briefWithTail("Decide.", "Eastley", { talk: true });
  for (const words of [/patchbay-ask "<question>"/, /never with your own question dialog/, /patchbay-report --done/, /world "Eastley" as a topic/]) assert.match(text, words);
  assert.equal(ownerWrote(text), false);
});

test("only a coordinator starts a topic", async () => {
  H.shared[SESSIONS_BOARD] = { boot: NOW, cards: boardCards({ records: {} }, [{ id: "s1", name: "API", worldId: "fw", projectId: "product", address: "t12", state: "working" }], CFG) };
  const v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: NOW - 1000 });
  const r = await v.startAnswer({ terminal: "t12", cwd: "/w/product", args }, { spawn() {}, sleep: async () => {} });
  assert.deepEqual([r.ok, r.error], [false, TALK_COORDINATOR_ERROR]);
});

test("the mark of a topic is kept on the disk, over a new id, a sleep and a block", () => {
  let store = claimRecord({ version: 1, records: {} }, CONV, { at: 1, name: "T", projectId: "product", startedFrom: "c1", talk: true }, NOW);
  store = parseStore(JSON.stringify(store));
  assert.equal(store.records[CONV].talk, true);
  assert.equal(relink(store, CONV, "next").records.next.talk, true);
  const blocked = { ...store, records: { [CONV]: { ...store.records[CONV], parkedAt: 5, parkedReason: "" } } };
  assert.equal(moveParked(blocked, CONV, "woken").records.woken.talk, true);
  const slept = fallAsleep(store, { id: CONV, name: "T", agent: "claude", projectId: "product" }, { cwd: "/w/product" }, NOW);
  const cards = boardCards(slept, [], CFG, undefined, asleepSessions(slept, [], CFG));
  const [talk] = talksShare(cards, {}, () => null).fw;
  assert.deepEqual([talk.id, talk.talk, talk.asleep, talk.address], [CONV, true, true, null]);
});

function sidebar(store) {
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CFG, store, live: [], logs: new Map(), published: {} });
  Object.assign(v, { sessions: () => [], publish() {}, flush() {} });
  const jobs = [], cx = { notify() {}, spawn: (f) => { jobs.push(f(cx)); } };
  return { v, act: async () => { v.takeSessionActs(cx); await Promise.all(jobs); } };
}

test("waking for an answer opens the conversation without taking the keyboard, once for a request", async () => {
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  const slept = fallAsleep({ version: 1, records: { [CONV]: { name: "T", projectId: "product", talk: true } } }, { id: CONV, agent: "claude", projectId: "product" }, { cwd: "/w/product" }, NOW);
  const { v, act } = sidebar(slept);
  postAct("wake", CONV);
  await act();
  const req = H.shared[HISTORY_START];
  assert.deepEqual([req.id, req.quiet], [CONV, true]);
  H.shared[HISTORY_START] = null;
  await act();
  assert.equal(H.shared[HISTORY_START], null);
  H.programs = PROGRAMS;
  H.shared[HISTORY_START] = req;
  Object.assign(v, { keysStart: NOW, snapshot: () => [], historyStartAt: 0 });
  const jobs = [];
  v.historyStartTick({ spawn: (f) => { jobs.push(f()); } });
  await Promise.all(jobs);
  assert.deepEqual(H.runs.map(([, a]) => a.focus), [false]);
  assert.equal(H.shared[PENDING][0].parkedFrom, CONV);
});

test("a woken session that is there already is not brought to the front", () => {
  const v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: NOW, snapshot: () => [{ id: CONV, address: "t5" }], historyStartAt: 0 });
  H.shared[HISTORY_START] = { at: NOW, kind: "resume", agent: "claude", id: CONV, cwd: "/w/product", quiet: true };
  v.historyStartTick({ spawn() { assert.fail("nothing is started"); } });
  assert.deepEqual(H.runs, []);
});

test("a delivered answer lifts only a block set before it", async () => {
  const { v, act } = sidebar({ version: 1, records: { a: { parkedAt: NOW - 5 }, b: { parkedAt: NOW + 50 } } });
  postAct("unpark", "a", { upTo: NOW }); postAct("unpark", "b", { upTo: NOW });
  await act();
  assert.deepEqual([v.store.records.a.parkedAt, v.store.records.b.parkedAt], [0, NOW + 50]);
});

test("two requests in one moment are both taken", async () => {
  const { v, act } = sidebar({ version: 1, records: { a: { talk: true }, b: { talk: true } } });
  postAct("talkDone", "a"); postAct("talkDone", "b");
  const [first, second] = H.shared[SESSION_ACTS];
  assert.ok(second.at > first.at);
  await act();
  assert.ok(v.store.records.a.talkDoneAt && v.store.records.b.talkDoneAt);
});

test("the window that closes a session counts its open questions", () => {
  const v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, live: [{ id: "s1", tab: "x", address: "t12" }] });
  v.listed = () => [{ id: "s1", name: "T", worldId: "fw", projectId: "product", cwd: "/w/product" }];
  const ask = { id: "q1", text: "A?", session: { id: "s1", name: "T", address: "t12" }, to: "session", at: 1 };
  H.shared[OWNER_ASKS] = { worlds: { fw: [ask, { ...ask, id: "q2", to: undefined }, { ...ask, id: "q3", session: { id: "s2", name: "U", address: "t13" } }] } };
  v.openFinish("s1");
  assert.equal(H.opened[0].props.asks, 1);
  H.shared[OWNER_ASKS] = null;
  v.openFinish("s1");
  assert.equal("asks" in H.opened[1].props, false);
});
