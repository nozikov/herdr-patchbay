import "./stubs/hooks.mjs";
import { isHeld } from "../lib/hold.js";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { execShellAtOnce, slateHome } from "./slate-kit.mjs";
import { t } from "../lib/i18n.js";
import { CLEAN_POLL_MS, CLEAN_READY_MS, CLEAN_TURN_MS, CLEAN_ID_MS, CLEAN_FIRST_MS } from "../lib/clean-slate.js";
import { CLEAN_SLATE_AT, CLEAN_QUIET_MS, CLEAN_RETRY_MS } from "../lib/clean-slate-auto.js";
import { NOTEBOOK_READY, cleanSlateNote, cleanSlateFirst } from "../lib/clean-slate-texts.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 11, 22, 12);
const LONG_AGO = NOW - CLEAN_QUIET_MS - 60000;
const QUESTION = "Merge the branch api-v2?";
const home = slateHome(), app = home.root;
const drafts = join(app, "data/patchbay/chat-drafts");
const journal = join(app, "data/patchbay/clean-slates.json");
const rule = "─".repeat(20);
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });

mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());

let clock, view, session, facts, box, processes;

const suggestion = (words) => ({ shows: (typed) => (typed ? typed : words) });
const draft = (words) => ({ shows: (typed) => words + typed });

function terminal() {
  let typed = "";
  return ([verb, , key]) => {
    if (verb === "keys") typed = key === "space" ? " " : "";
    return ok(verb === "read" ? ["done", rule, `❯ ${box.shows(typed)}`, rule].join("\n") : "");
  };
}

beforeEach(() => {
  mock.timers.setTime(NOW);
  resetHost(home.begin());
  mkdirSync(drafts, { recursive: true });
  clock = hostClock();
  box = draft("");
  processes = "10 1 claude";
  session = { id: "c1", agent: "claude", address: "t1", name: "C", state: "seen", coordinates: "fw", shown: false, closed: false, lastAt: LONG_AGO, turnAt: LONG_AGO, children: [] };
  facts = { context: CLEAN_SLATE_AT + 1, inputs: 7, lastAssistantText: `Green.\n\n${QUESTION}`, lastAssistantAt: LONG_AGO, lastUserAt: LONG_AGO - 1000, tasks: [], pendingAsk: false };
  H.hcResult = terminal();
  H.exec = (command, args) => (command === "ps" ? ok(processes) : execShellAtOnce(command, args));
  view = Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", loaded: true, pidsOk: true, config: { language: "en", worlds: [{ id: "fw", name: "Eastley" }], coordinator: { autoCleanSlate: true } },
    store: { version: 1, records: { c1: { seenAt: LONG_AGO + 1000 } } }, cleanSlates: new Map(), live: [{ id: "c1", address: "t1", pid: 10, agent: "claude" }],
    logs: { get: (id) => (id === "c1" ? { facts } : undefined) }, sessions: () => [session], request() {}, publish() {}, flush: async () => {},
  });
});

const sends = () => H.hcs.filter(([verb]) => verb === "send").map((args) => args.at(-1));
const keys = () => H.hcs.filter(([verb]) => verb === "keys").map((args) => args[2]);
const tried = () => view.store.records.c1.slateTried;

async function pass() {
  let over = false;
  clock.cx.spawn(async (cx) => { try { await view.cleanSlatePass(cx); } finally { over = true; } });
  for (let n = 0; n < 5 && !over; n++) await clock.advance(CLEAN_POLL_MS);
  await clock.settle();
}

async function replies(text, { inputs = 8 } = {}) {
  session.state = "working";
  await clock.advance(CLEAN_POLL_MS);
  facts = { ...facts, inputs, lastUserAt: Date.now(), lastAssistantAt: Date.now() + 1, lastAssistantText: text };
  view.store.records.c1.finishedAt = Date.now() + 1;
  session.state = "done";
  await clock.advance(CLEAN_POLL_MS * 4);
}

async function becomesNew() {
  session = { ...session, id: "c1-new", state: "idle" };
  await clock.advance(CLEAN_POLL_MS * 2);
}

test("a whole run: the notebook, the new conversation, the open question repeated, one short notice", async () => {
  await pass();
  assert.deepEqual(sends(), [cleanSlateNote(QUESTION)]);
  assert.deepEqual([view.cleanSlates.get("t1").id, view.cleanSlates.get("t1").worldId, H.notified], ["c1", "fw", []]);
  await replies(`Written.\n${NOTEBOOK_READY}`);
  assert.equal(sends()[1], "/clear");
  await becomesNew();
  assert.equal(sends()[2], cleanSlateFirst(QUESTION));
  assert.deepEqual(H.notified.map((n) => [n.level, n.title]), [["info", t("en", "cleanSlate.done", { world: "Eastley" })]]);
  assert.equal(view.cleanSlates.size, 0);
});

test("Claude's own suggestion in the box is told from the owner's words by one key, taken back at once, before the run and before its first asking", async () => {
  box = suggestion("yes, merge");
  await pass();
  await clock.advance(CLEAN_POLL_MS * 2);
  assert.deepEqual([keys(), sends().length], [["space", "backspace", "space", "backspace"], 1]);
});

test("the owner's words in the box stop it, and nothing is lost from them", async () => {
  box = draft("yes, but");
  await pass();
  assert.deepEqual([keys(), sends(), tried()], [["space", "backspace"], [], undefined]);
});

test("an owner who opens the conversation during the check loses no letter to the key taken back", async () => {
  box = suggestion("yes, merge");
  const answer = terminal();
  H.hcResult = (args) => { if (args[0] === "keys") session.shown = true; return answer(args); };
  await pass();
  assert.deepEqual([keys(), sends()], [["space"], []]);
});

const HELD = [
  ["a draft in the chat", () => writeFileSync(join(drafts, "c1.json"), "{}")],
  ["a command in the background", () => { processes += "\n11 10 /bin/zsh -c source /h/.claude/shell-snapshots/s.sh && sleep 900"; }],
  ["a process list that does not know the coordinator", () => { processes = ""; }],
  ["a screen that cannot be read", () => { H.hcResult = () => ({ code: 1, stdout: "", stderr: "" }); }],
  ["the setting turned off", () => { view.config.coordinator.autoCleanSlate = false; }],
  ["the process ids not known yet", () => { view.pidsOk = false; }],
  ["another clean slate at work", () => { view.cleanSlates.set("t9", { id: "c9" }); }],
];
for (const [what, arrange] of HELD) {
  test(`nothing is sent: ${what}`, async () => {
    arrange();
    await pass();
    assert.deepEqual([sends(), H.notified, tried()], [[], [], undefined]);
  });
}

test("a coordinator that did not finish its notebook in time keeps the conversation, the owner is told and it is asked again only two hours later", async () => {
  await pass();
  Object.assign(session, { state: "working" });
  await clock.advance(CLEAN_TURN_MS);
  assert.equal(sends().length, 1);
  const reason = t("en", "cleanSlate.reason.turn", { minutes: 10 });
  assert.deepEqual(H.notified.map((n) => [n.level, n.title]), [["error", t("en", "cleanSlate.autoFailedForNow", { world: "Eastley", reason })]]);
  const readAndQuiet = () => {
    Object.assign(session, { state: "idle" });
    Object.assign(view.store.records.c1, { seenAt: Date.now() - CLEAN_QUIET_MS - 1 });
  };
  await clock.advance(CLEAN_QUIET_MS);
  readAndQuiet();
  await pass();
  assert.deepEqual([sends().length, H.notified.length, tried()], [1, 1, "c1"]);
  await clock.advance(CLEAN_RETRY_MS);
  readAndQuiet();
  await pass();
  assert.deepEqual([sends().length, view.store.records.c1.slateTries], [2, 2]);
});

test("a message that came in while the notebook was written keeps the conversation, silently, and another try is allowed", async () => {
  await pass();
  await replies(`Merged. Written.\n${NOTEBOOK_READY}`, { inputs: 9 });
  assert.deepEqual([sends().length, H.notified, tried(), view.cleanSlates.size], [1, [], null, 0]);
});

test("an owner who opened the conversation or began to type while the notebook was written keeps it", async () => {
  await pass();
  session.shown = true;
  await replies(NOTEBOOK_READY);
  assert.deepEqual([sends().length, H.notified], [1, []]);
  session = { ...session, state: "seen", shown: false };
  facts = { ...facts, inputs: 7, lastAssistantAt: LONG_AGO, lastUserAt: LONG_AGO - 1 };
  view.store.records.c1 = { seenAt: LONG_AGO };
  await pass();
  box = draft("yes");
  await replies(NOTEBOOK_READY);
  assert.deepEqual([sends().filter((x) => x === "/clear"), H.notified], [[], []]);
});

test("a run broken in the middle tells the owner, lets the reports go and does not go round again", async () => {
  await pass();
  await replies(NOTEBOOK_READY);
  assert.equal(sends()[1], "/clear");
  await clock.advance(CLEAN_ID_MS + CLEAN_POLL_MS);
  const reason = t("en", "cleanSlate.reason.newId");
  assert.deepEqual(H.notified.map((n) => n.title), [t("en", "cleanSlate.autoFailed", { world: "Eastley", reason })]);
  assert.equal(view.cleanSlates.size, 0);
  Object.assign(session, { state: "idle" });
  await clock.advance(CLEAN_POLL_MS);
  await pass();
  assert.deepEqual([sends().length, tried()], [2, "c1"]);
  await clock.advance(CLEAN_RETRY_MS);
  Object.assign(view.store.records.c1, { seenAt: Date.now() - CLEAN_QUIET_MS - 1 });
  await pass();
  assert.equal(sends().length, 2);
});

test("a first message that never went in leaves no empty record for the conversation that moved on", async () => {
  await pass();
  await replies(NOTEBOOK_READY);
  const answer = H.hcResult;
  H.hcResult = (args) => (args[0] === "send" ? { code: 1, stdout: "", stderr: "no" } : answer(args));
  const { c1, ...rest } = view.store.records;
  view.store = { ...view.store, records: { ...rest, "c1-new": c1 } };
  await becomesNew();
  await clock.advance(CLEAN_FIRST_MS + CLEAN_POLL_MS);
  assert.match(H.notified[0].title, new RegExp(t("en", "cleanSlate.reason.first").slice(0, 30)));
  assert.deepEqual(Object.keys(view.store.records), ["c1-new"]);
});

test("a run that throws lets the reports go, says so in plain words and keeps the detail in the log", async (run) => {
  const lines = [];
  run.mock.method(console, "log", (line) => lines.push(line));
  await pass();
  view.request = () => { throw new Error("boom"); };
  await replies("Not yet.");
  assert.equal(view.cleanSlates.size, 0);
  assert.match(H.notified[0].title, /could not send the message to the coordinator/);
  assert.equal(lines.filter((line) => /boom/.test(line)).length, 1);
});

async function written() {
  for (let n = 0; n < 200; n++) {
    await new Promise((r) => setTimeout(r, 2));
    if (isHeld(view, "save clean slates") || view.slateRunsUnsaved) continue;
    try { return JSON.parse(readFileSync(journal, "utf8")).runs; } catch {}
  }
  return null;
}

test("every try leaves its step, reason and times on disk, and not a word of the conversation", async () => {
  await pass();
  for (const inputs of [8, 9, 10]) {
    await replies("I could not write the file.", { inputs });
    await clock.advance(CLEAN_READY_MS + CLEAN_POLL_MS);
  }
  const [run, ...others] = await written();
  assert.deepEqual(others, []);
  assert.deepEqual({ ...run, startedAt: 0, stepAt: 0, endedAt: 0 },
    { id: "c1", world: "fw", auto: true, startedAt: 0, step: "notebook", stepAt: 0, endedAt: 0, reason: "notReady", cleared: false });
  assert.ok(NOW <= run.startedAt && run.startedAt < run.stepAt && run.stepAt < run.endedAt);
  assert.doesNotMatch(readFileSync(journal, "utf8"), /Merge|write the file/);
});

test("a try that ends with no word, as when Herdr stops its script, is on disk with the step it was at, beside the earlier ones", async () => {
  writeFileSync(journal, JSON.stringify({ version: 1, runs: [{ id: "c0", step: "clear", reason: "send" }] }));
  await pass();
  const runs = await written();
  assert.deepEqual(runs.map((r) => [r.id, r.step, r.reason]), [["c0", "clear", "send"], ["c1", "turn", null]]);
});

test("a run that vanished without letting go does not hold the others for ever", async () => {
  view.cleanSlates.set("t9", { id: "c9", address: "t9", until: Date.now() - 1 });
  await pass();
  assert.equal(sends().length, 1);
  assert.equal(view.cleanSlates.has("t9"), false);
});
