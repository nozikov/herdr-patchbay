import { test } from "node:test";
import assert from "node:assert/strict";
import { autoCleanRefusal, contextKnown, isInterruption, triesLeft, CLEAN_SLATE_AT, CLEAN_QUIET_MS, CLEAN_RETRY_MS, CLEAN_TRIES } from "../lib/clean-slate-auto.js";
import { openQuestion, notebookAnswer, typedSinceNote, slatesShare, CLEAN_TURN_MS, CLEAN_HOLD_MS, CLEAN_READY_MS, CLEAN_ID_MS, CLEAN_FIRST_MS } from "../lib/clean-slate.js";
import { t } from "../lib/i18n.js";
import { CLEAN_SLATE_NOTE, CLEAN_SLATE_FIRST, NOTEBOOK_READY, cleanSlateNote, cleanSlateFirst } from "../lib/coordinator-texts.js";
import { parseStore, serializeStore } from "../lib/store.js";

const NOW = Date.UTC(2026, 11, 22, 12);
const LONG_AGO = NOW - CLEAN_QUIET_MS - 60000;
const READ_AT = LONG_AGO + 60000;

function refusal({ session = {}, facts = {}, record = {}, on = true } = {}) {
  return autoCleanRefusal({ on, now: NOW,
    session: { id: "c1", agent: "claude", address: "t1", coordinates: "fw", state: "idle", shown: false, lastAt: LONG_AGO, turnAt: LONG_AGO, children: [], ...session },
    facts: facts && { context: CLEAN_SLATE_AT + 1, lastAssistantAt: LONG_AGO, tasks: [], pendingAsk: false, ...facts },
    record: { seenAt: READ_AT, finishedAt: LONG_AGO, ...record } });
}

test("the owner's numbers: 150 thousand tokens and half an hour", () => {
  assert.deepEqual([CLEAN_SLATE_AT, CLEAN_QUIET_MS], [150000, 1800000]);
});

test("a large, read and quiet coordinator starts anew by itself, with a read question too", () => {
  assert.equal(refusal(), null);
  assert.equal(refusal({ session: { state: "seen" } }), null);
});

const REFUSED = [
  ["the setting is off", { on: false }, "off"],
  ["an ordinary session", { session: { coordinates: null } }, "notNow"],
  ["a closed coordinator", { session: { closed: true } }, "notNow"],
  ["a working coordinator", { session: { state: "working" } }, "notNow"],
  ["a coordinator waiting for an answer", { session: { state: "waiting" } }, "notNow"],
  ["an agent without a new-conversation command", { session: { agent: "codex" } }, "notNow"],
  ["a log not read yet", { facts: null }, "contextUnknown"],
  ["an agent whose context the panel does not know", { session: { agent: "pi" }, facts: { context: undefined } }, "contextUnknown"],
  ["a context just compacted", { facts: { context: null } }, "contextUnknown"],
  ["a context at the threshold", { facts: { context: CLEAN_SLATE_AT } }, "small"],
  ["a conversation tried less than two hours ago", { record: { slateTried: "c1", slateTries: 1, slateTriedAt: NOW - CLEAN_RETRY_MS + 1 } }, "tried"],
  ["a conversation tried three times", { record: { slateTried: "c1", slateTries: CLEAN_TRIES, slateTriedAt: 1 } }, "tried"],
  ["a conversation on the owner's screen", { session: { shown: true } }, "shown"],
  ["a reply not read yet", { session: { state: "done" } }, "unread"],
  ["a session whose terminal says nothing", { session: { state: "lost" } }, "unread"],
  ["an unread reply whose mark has faded by the setting", { session: { state: "seen" }, record: { seenAt: LONG_AGO - 1 } }, "unread"],
  ["a conversation the owner marked unread", { record: { unreadAt: READ_AT + 1 } }, "unread"],
  ["a question of Claude's own dialog", { facts: { pendingAsk: true } }, "asks"],
  ["a background helper", { facts: { tasks: [{ id: "h" }] } }, "helpers"],
  ["an agent beside at work", { session: { children: [{ state: "working" }] } }, "helpers"],
  ["a reply given less than half an hour ago", { session: { lastAt: NOW - CLEAN_QUIET_MS + 1 } }, "quiet"],
  ["a conversation the owner left less than half an hour ago", { record: { seenAt: NOW - CLEAN_QUIET_MS + 1 } }, "quiet"],
];
for (const [what, input, reason] of REFUSED) test(`no automatic clean slate: ${what}`, () => assert.equal(refusal(input), reason));

test("the mark of a try belongs to one conversation: moved to the next one it stops nothing", () => {
  assert.equal(refusal({ record: { slateTried: "c0" } }), null);
});

test("a failed try is repeated two hours later, three tries for a conversation at most", () => {
  assert.deepEqual([CLEAN_TRIES, CLEAN_RETRY_MS], [3, 7200000]);
  assert.equal(refusal({ record: { slateTried: "c1", slateTries: 2, slateTriedAt: NOW - CLEAN_RETRY_MS } }), null);
  assert.deepEqual([1, 2, 3].map((slateTries) => triesLeft({ slateTried: "c1", slateTries }, "c1")), [2, 1, 0]);
});

test("a mark left by the version that never tried again counts as one try long ago, so that coordinator is not locked out", () => {
  assert.equal(refusal({ record: { slateTried: "c1" } }), null);
});

test("the mark of a try survives a restart", () => {
  const records = { c1: { slateTried: "c1", slateTries: 2, slateTriedAt: 5 }, c2: { slateTried: null, slateTries: null, slateTriedAt: null } };
  const store = parseStore(serializeStore({ version: 1, records, ui: {} }));
  const { slateTried, slateTries, slateTriedAt } = store.records.c1;
  assert.deepEqual([slateTried, slateTries, slateTriedAt, Object.keys(store.records.c2).filter((k) => k.startsWith("slate"))], ["c1", 2, 5, []]);
});

test("the setting is offered only for an agent whose context the panel knows", () => {
  assert.deepEqual(["claude", "codex", "opencode", "pi", "antigravity"].filter(contextKnown), ["claude"]);
});

test("someone coming back is an interruption, a broken run is not", () => {
  assert.equal(["answerFirst", "busy", "interrupted", "shown", "typed", "unreadable", "commands"].every(isInterruption), true);
  assert.equal(["turn", "notStarted", "newId", "gone", "send", "notReady", "first"].some(isInterruption), false);
});

test("an unanswered question goes word for word into the note and the first message", () => {
  const facts = { lastAssistantText: "Tests are green.\n\nMerge the branch api-v2?", lastAssistantAt: 20, lastUserAt: 10 };
  const question = openQuestion(facts, {});
  assert.equal(question, "Merge the branch api-v2?");
  assert.ok(cleanSlateNote(question).startsWith(CLEAN_SLATE_NOTE) && cleanSlateNote(question).includes(question));
  assert.ok(cleanSlateFirst(question).startsWith(CLEAN_SLATE_FIRST) && cleanSlateFirst(question).includes(question));
});

test("an answered or dismissed question, or no question, adds nothing", () => {
  const asked = { lastAssistantText: "Merge?", lastAssistantAt: 20, lastUserAt: 10 };
  assert.equal(openQuestion({ ...asked, lastUserAt: 30 }, {}), null);
  assert.equal(openQuestion(asked, { dismissedAt: 25 }), null);
  assert.equal(openQuestion({ ...asked, lastAssistantText: "Merged." }, {}), null);
  assert.equal(openQuestion(null, undefined), null);
  assert.deepEqual([cleanSlateNote(null), cleanSlateFirst(null)], [CLEAN_SLATE_NOTE, CLEAN_SLATE_FIRST]);
});

test("the notebook is ready only by the agreed last line of a reply to the note", () => {
  const reply = (text, over = {}) => notebookAnswer({ lastAssistantText: text, lastAssistantAt: 20, lastUserAt: 10, ...over }, 15);
  assert.equal(reply(`Written.\n\n**${NOTEBOOK_READY}**\n`), "ready");
  assert.equal(reply(`${NOTEBOOK_READY}\nBut one brief is missing.`), "notReady");
  assert.equal(reply(`Not ${NOTEBOOK_READY}`), "notReady");
  assert.equal(reply(NOTEBOOK_READY, { lastAssistantAt: 14 }), "wait");
  assert.equal(reply(NOTEBOOK_READY, { lastUserAt: 21 }), "wait");
  assert.equal(notebookAnswer(null, 15), "wait");
});

test("only the note itself may have come in since the note", () => {
  assert.equal(typedSinceNote({ inputs: 5 }, 4), false);
  assert.equal(typedSinceNote({ inputs: 6 }, 4), true);
  assert.equal(typedSinceNote({ inputs: 2 }, 4), true);
  assert.equal(typedSinceNote({}, undefined), false);
});

test("the board names the clean slates only while one runs", () => {
  assert.deepEqual([slatesShare(undefined), slatesShare(new Map())], [{}, {}]);
  assert.deepEqual(slatesShare(new Map([["t1", { id: "c1", run: { question: "Merge?" } }]])), { slates: [{ id: "c1" }] });
});

test("a coordinator has ten minutes for its notebook, and the hold on reports outlives every wait of a run", () => {
  assert.equal(CLEAN_TURN_MS, 600000);
  assert.ok(CLEAN_HOLD_MS >= CLEAN_TURN_MS + CLEAN_READY_MS + CLEAN_ID_MS + CLEAN_FIRST_MS + 300000);
  assert.ok(CLEAN_HOLD_MS < CLEAN_RETRY_MS);
  for (const lang of ["en", "ru"]) assert.ok(t(lang, "cleanSlate.reason.turn").includes(String(CLEAN_TURN_MS / 60000)));
});

test("the owner's questions outlive a clean slate on their list; a notebook from before it is carried over", () => {
  assert.match(CLEAN_SLATE_NOTE, /there with patchbay-ask if patchbay-state does not show it/);
  assert.match(CLEAN_SLATE_NOTE, /Only if patchbay-ask is not there, under the heading "Unanswered questions"/);
  assert.match(CLEAN_SLATE_FIRST, /do not ask them again/);
  assert.match(CLEAN_SLATE_FIRST, /under "Unanswered questions" that are not on the list, put them there/);
});
