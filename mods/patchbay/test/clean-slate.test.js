import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { slateHome } from "./slate-kit.mjs";
import { t } from "../lib/i18n.js";
import { CLEAN_START_MS, CLEAN_TURN_MS, CLEAN_ID_MS, CLEAN_POLL_MS, CLEAN_READY_MS, CLEAN_REPEATS, CLEAN_FIRST_MS, CLEAN_FIRST_RETRY_MS, cleanSlateArgs } from "../lib/clean-slate.js";
import { cleanSlateAgain, CLEAN_SLATE_NOTE, CLEAN_SLATE_FIRST, NOTEBOOK_READY } from "../lib/clean-slate-texts.js";

const { default: Patchbay } = await import("../main.js");
const home = slateHome();

const NOW = Date.UTC(2026, 10, 20, 10);
const MENU_ACT = "patchbay.menu.act";
const MAIL_LOOK_MS = 900;
const ok = { code: 0, stdout: "", stderr: "" };

mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());

beforeEach(() => {
  mock.timers.setTime(NOW);
  resetHost(home.begin());
});

const typed = () => H.hcs.filter(([verb]) => verb !== "read");
const sends = () => typed().filter(([verb]) => verb === "send");

function coord(over = {}) {
  return { id: "c1", agent: "claude", address: "t1", name: "Coordinator", state: "idle", coordinates: "fw", closed: false, ...over };
}

const READY_LOGS = { get: () => ({ facts: { lastAssistantText: `Written down.\n${NOTEBOOK_READY}`, lastAssistantAt: Date.now() + 1, lastUserAt: 0 } }) };

function viewOf(sessions, store = { version: 1, records: {} }) {
  return Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", config: { language: "en" }, store, cleanSlates: new Map(), needPids: false,
    sessions: () => sessions, request() {}, logs: READY_LOGS,
  });
}

function refusal(view, cx) {
  view.cleanSlate("c1", cx);
}

test("the steps run in order: note and wait, the new-conversation command, the new id, the first message", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const store = { version: 1, records: {} };
  const view = viewOf(sessions, store);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.deepEqual(typed(), [cleanSlateArgs("t1", CLEAN_SLATE_NOTE)]);
  assert.equal(view.cleanSlates.has("t1"), true);
  assert.equal(H.notified[0].level, "info");
  assert.equal(H.notified[0].title, t("en", "cleanSlate.started"));

  sessions[0].state = "working";
  await clock.advance(CLEAN_POLL_MS);
  assert.equal(typed().length, 1);

  sessions[0].state = "idle";
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual(typed()[1], cleanSlateArgs("t1", "/clear"));

  sessions[0].id = "c1-new";
  await clock.advance(CLEAN_POLL_MS);
  await clock.settle();
  assert.equal(view.needPids, true);
  assert.deepEqual(sends()[2], cleanSlateArgs("t1", CLEAN_SLATE_FIRST));
  assert.equal(view.cleanSlates.has("t1"), false);
});

test("a coordinator without a status report still gets its clean slate: the newer finishedAt from its log ends the turn", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const store = { version: 1, records: {} };
  const view = viewOf(sessions, store);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual(typed()[1], cleanSlateArgs("t1", "/clear"));
});

test("a coordinator waiting for the owner gets nothing typed", () => {
  const clock = hostClock();
  const view = viewOf([coord({ state: "waiting" })]);
  refusal(view, clock.cx);
  assert.deepEqual(typed(), []);
  assert.equal(H.notified[0].level, "warning");
  assert.equal(H.notified[0].title, t("en", "cleanSlate.answerFirst"));
});

test("a working coordinator gets nothing typed", () => {
  const clock = hostClock();
  const view = viewOf([coord({ state: "working" })]);
  refusal(view, clock.cx);
  assert.deepEqual(typed(), []);
  assert.equal(H.notified[0].level, "warning");
  assert.equal(H.notified[0].title, t("en", "cleanSlate.working"));
});

test("a dialog refuses the note and nothing else is sent", async () => {
  const clock = hostClock();
  const view = viewOf([coord()]);
  H.hcResult = { code: 9, stdout: "", stderr: JSON.stringify({ error: { kind: "blocked", message: "blocked" } }) };

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.answerFirst"));
  assert.equal(view.cleanSlates.has("t1"), false);
});

test("a dialog during the turn stops before the new conversation", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "waiting";
  await clock.advance(CLEAN_POLL_MS);
  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.answerFirst"));
  assert.equal(view.cleanSlates.has("t1"), false);
});

test("a turn that ends with a question stops too", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "working";
  await clock.advance(CLEAN_POLL_MS);
  sessions[0].state = "waiting";
  await clock.advance(CLEAN_POLL_MS);
  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.answerFirst"));
});

test("a turn that does not end in time stops before the new conversation", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "working";
  await clock.advance(CLEAN_TURN_MS);
  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).level, "error");
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.turn", { minutes: 10 }) }));
  assert.equal(view.cleanSlates.has("t1"), false);
});

test("a note no turn took stops before the new conversation", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  await clock.advance(CLEAN_START_MS);
  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.notStarted") }));
});

test("no new conversation within the wait sends no first message", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const store = { version: 1, records: {} };
  const view = viewOf(sessions, store);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "working";
  await clock.advance(CLEAN_POLL_MS);
  sessions[0].state = "idle";
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual(typed()[1], cleanSlateArgs("t1", "/clear"));

  await clock.advance(CLEAN_ID_MS);
  await clock.settle();
  assert.equal(typed().length, 2);
  assert.equal(view.needPids, true);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.newId") }));
});

test("a second press while it runs starts nothing, and a press after the run starts again", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.equal(typed().length, 1);

  view.cleanSlate("c1", clock.cx);
  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.running"));

  await clock.advance(CLEAN_START_MS);
  assert.equal(view.cleanSlates.has("t1"), false);

  const before = typed().length;
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.equal(typed().length, before + 1);
  assert.deepEqual(typed().at(-1), cleanSlateArgs("t1", CLEAN_SLATE_NOTE));
});

test("the chat's request starts it through the sidebar's own menu path", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = Object.create(Patchbay.prototype);
  view.role = "sidebar";
  const timers = [];
  view.initSidebar({ spawn() {}, notify() {}, timer: { every: (ms, f) => timers.push([ms, f]), after() {} } });
  Object.assign(view, {
    loaded: true, config: { language: "en" }, store: { version: 1, records: {} },
    sessions: () => sessions, followEpics() {}, launchTick() {},
  });
  H.hcResult = ok;

  H.shared[MENU_ACT] = { name: "cleanSlate", kind: "session", id: "c1", at: Date.now() };
  for (const [ms, run] of timers) if (ms === MAIL_LOOK_MS) run(clock.cx);
  await clock.settle();

  assert.deepEqual(typed()[0], cleanSlateArgs("t1", CLEAN_SLATE_NOTE));
  assert.equal(view.cleanSlates.has("t1"), true);

  for (const [ms, run] of timers) if (ms === MAIL_LOOK_MS) run(clock.cx);
  await clock.settle();
  assert.equal(typed().length, 1);
  assert.equal(H.notified.length, 1);
});

test("a press on the new conversation while the run finishes starts nothing", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const store = { version: 1, records: {} };
  const view = viewOf(sessions, store);
  H.hcResult = (args) => (args[4] === CLEAN_SLATE_FIRST ? new Promise(() => {}) : ok);

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "working";
  await clock.advance(CLEAN_POLL_MS);
  sessions[0].state = "idle";
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  sessions[0].id = "c1-new";
  await clock.advance(CLEAN_POLL_MS);
  await clock.settle();

  assert.equal(sends().length, 3);
  view.cleanSlate("c1-new", clock.cx);
  assert.equal(sends().length, 3);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.running"));
  assert.equal(view.cleanSlates.has("t1"), true);
});

test("a closed session on the address is not the new conversation", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const store = { version: 1, records: {} };
  const view = viewOf(sessions, store);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "working";
  await clock.advance(CLEAN_POLL_MS);
  sessions[0].state = "idle";
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual(typed()[1], cleanSlateArgs("t1", "/clear"));

  sessions.push({ ...coord({ id: "c1-closed", closed: true }) });
  await clock.advance(CLEAN_ID_MS);
  await clock.settle();
  assert.equal(typed().length, 2);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.newId") }));
});

test("a coordinator closed during the turn is reported", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions.length = 0;
  await clock.advance(CLEAN_POLL_MS);

  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).level, "error");
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.gone") }));
  assert.equal(view.cleanSlates.has("t1"), false);
});

test("a coordinator busy again before the new conversation gets no /clear", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const store = { version: 1, records: {} };
  const view = viewOf(sessions, store);
  let readsAfterFinish = 0;
  view.sessions = () => {
    if (store.records.c1?.finishedAt && ++readsAfterFinish >= 2) return [{ ...sessions[0], state: "working" }];
    return sessions;
  };
  H.hcResult = ok;

  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  sessions[0].state = "working";
  await clock.advance(CLEAN_POLL_MS);
  sessions[0].state = "idle";
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);

  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).level, "error");
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.busy") }));
  assert.equal(view.cleanSlates.has("t1"), false);

  H.hcs.length = 0;
  H.notified.length = 0;
  store.records = {};
  sessions[0].state = "idle";
  let waitingReads = 0;
  view.sessions = () => {
    if (store.records.c1?.finishedAt && ++waitingReads >= 2) return [{ ...sessions[0], state: "waiting" }];
    return sessions;
  };
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);

  assert.equal(typed().length, 1);
  assert.equal(H.notified.at(-1).level, "warning");
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.answerFirst"));
  assert.equal(view.cleanSlates.has("t1"), false);
});

async function clearedInto(clock, sessions, view, next) {
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  view.store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual(typed()[1], cleanSlateArgs("t1", "/clear"));
  sessions[0] = next;
  await clock.advance(CLEAN_POLL_MS);
}

test("a new conversation that is busy gets its first message as soon as it is free", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;
  await clearedInto(clock, sessions, view, coord({ id: "c1-new", state: "working" }));
  assert.equal(typed().length, 2);
  sessions[0].state = "idle";
  await clock.advance(CLEAN_FIRST_RETRY_MS);
  assert.deepEqual(sends()[2], cleanSlateArgs("t1", CLEAN_SLATE_FIRST));
  assert.equal(H.notified.at(-1).level, "info");
  assert.equal(view.cleanSlates.size, 0);
});

test("a first message that never goes in is told to the owner, with what to do", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = (args) => (args[4] === CLEAN_SLATE_FIRST ? { code: 1, stdout: "", stderr: "no" } : ok);
  await clearedInto(clock, sessions, view, coord({ id: "c1-new" }));
  await clock.advance(CLEAN_FIRST_MS + CLEAN_FIRST_RETRY_MS);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.first") }));
  assert.equal(view.cleanSlates.size, 0);
});

test("a new conversation that asks something at once gets nothing typed", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;
  await clearedInto(clock, sessions, view, coord({ id: "c1-new", state: "waiting" }));
  assert.equal(typed().length, 2);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.answerFirst"));
});

test("a coordinator that does not confirm its notebook keeps its conversation, by hand too", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  view.logs = { get: () => ({ facts: { lastAssistantText: "I could not write the file.", lastAssistantAt: Date.now() + 1, lastUserAt: 0 } }) };
  H.hcResult = ok;
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  for (let n = 0; n <= CLEAN_REPEATS; n++) {
    view.store.records.c1 = { finishedAt: Date.now() + 1 };
    await clock.advance(CLEAN_POLL_MS + CLEAN_READY_MS + CLEAN_POLL_MS);
  }
  assert.deepEqual(typed().map((args) => args.at(-1)), [CLEAN_SLATE_NOTE, cleanSlateAgain([], false), cleanSlateAgain([], false)]);
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.notReady") }));
});

test("a note cut short on a busy computer is told in plain words", async (run) => {
  run.mock.method(console, "log", () => {});
  const clock = hostClock(), view = viewOf([coord()]);
  H.hcResult = () => { throw new Error("`herdr.hc`: hc took longer than 30 s and was stopped"); };
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.equal(H.notified.at(-1).title, t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.tooBusy") }));
});

test("a spawn that throws leaves no guard behind", async () => {
  const clock = hostClock();
  const sessions = [coord()];
  const view = viewOf(sessions);
  H.hcResult = ok;

  const release = clock.takeEverythingLeft();
  view.cleanSlate("c1", clock.cx);
  assert.equal(view.cleanSlates.has("t1"), false);
  assert.equal(H.notified.at(-1).level, "error");
  assert.equal(
    H.notified.at(-1).title,
    t("en", "cleanSlate.failed", { reason: t("en", "cleanSlate.reason.send") }),
  );

  release();
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.deepEqual(typed()[0], cleanSlateArgs("t1", CLEAN_SLATE_NOTE));
  assert.equal(view.cleanSlates.has("t1"), true);
});
