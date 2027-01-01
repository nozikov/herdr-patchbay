import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { slateHome } from "./slate-kit.mjs";
import { t } from "../lib/i18n.js";
import { CLEAN_JUST_WROTE_MS, CLEAN_POLL_MS, CLEAN_SETTLE_MS } from "../lib/clean-slate.js";
import { CLEAN_QUIET_MS, CLEAN_SLATE_AT } from "../lib/clean-slate-auto.js";
import { NOTEBOOK_READY } from "../lib/clean-slate-texts.js";

const { default: Patchbay } = await import("../main.js");
const home = slateHome();
const { SLATES, CHAT_WROTE } = await import("../roles/shared.js");
const NOW = Date.UTC(2026, 11, 29, 9);
const ok = { code: 0, stdout: "", stderr: "" };

mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());

let clock, session, facts, view;
beforeEach(() => {
  mock.timers.setTime(NOW);
  resetHost(home.begin());
  H.hcResult = ok;
  clock = hostClock();
  session = { id: "c1", agent: "claude", address: "t1", name: "C", state: "idle", coordinates: "fw", closed: false, children: [] };
  facts = { inputs: 7, context: CLEAN_SLATE_AT + 1, lastAssistantText: "Green.", lastAssistantAt: NOW - 1000, lastUserAt: NOW - 2000, tasks: [] };
  view = Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", loaded: true, pidsOk: true, config: { language: "en", worlds: [{ id: "fw", name: "Eastley" }], coordinator: { autoCleanSlate: true } },
    store: { version: 1, records: { c1: { seenAt: NOW } } }, cleanSlates: new Map(), live: [],
    sessions: () => [session], request() {}, publish() {}, logs: { get: () => ({ facts }) }, flush: async () => {} });
});

const sends = () => H.hcs.filter(([verb]) => verb === "send").map((args) => args.at(-1));
const ownerWrites = () => { H.shared[CHAT_WROTE] = { t1: Date.now() }; };
const phase = () => H.shared[SLATES]?.[0]?.phase ?? null;
async function begin() {
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  session.state = "working";
  await clock.advance(CLEAN_POLL_MS);
}
async function notebookDone() {
  facts = { ...facts, inputs: 8, lastUserAt: Date.now(), lastAssistantAt: Date.now() + 1, lastAssistantText: NOTEBOOK_READY };
  view.store.records.c1.finishedAt = Date.now() + 1;
  session.state = "idle";
}

test("the owner writes while the notebook is updated: no new conversation, and the chat is told the slate is over", async () => {
  await begin();
  assert.equal(phase(), "notebook");
  ownerWrites();
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual([view.cleanSlates.size, H.shared[SLATES]], [0, []]);
  await notebookDone();
  await clock.advance(CLEAN_POLL_MS * 5);
  assert.equal(sends().length, 1);
  assert.match(H.notified.at(-1).title, new RegExp(t("en", "cleanSlate.reason.interrupted")));
});

test("the owner writes between the ready notebook and /clear: the conversation stays", async () => {
  await begin();
  await notebookDone();
  view.request = ownerWrites;
  const { lastAssistantText } = facts;
  facts = { ...facts, lastAssistantAt: 0 };
  await clock.advance(CLEAN_POLL_MS);
  facts = { ...facts, lastAssistantAt: Date.now() + 1, lastAssistantText };
  await clock.advance(CLEAN_POLL_MS * 3);
  assert.deepEqual([sends().length, view.cleanSlates.size], [1, 0]);
});

test("the chat is told to hold its words before /clear is typed, until the first message is in and a moment more", async () => {
  const seen = [];
  H.hcResult = (args) => { if (args[0] === "send") seen.push([args.at(-1).slice(0, 6), phase()]); return ok; };
  await begin();
  await notebookDone();
  await clock.advance(CLEAN_POLL_MS);
  ownerWrites();
  session = { ...session, id: "c1-new" };
  await clock.advance(CLEAN_POLL_MS * 2);
  assert.deepEqual(seen.map(([, p]) => p), ["notebook", "clear", "clear"]);
  assert.equal(seen[1][0], "/clear");
  assert.equal(view.cleanSlates.size, 0);
  const [left] = H.shared[SLATES];
  assert.deepEqual([left.address, left.phase], ["t1", "clear"]);
  assert.ok(left.until > Date.now() && left.until <= Date.now() + CLEAN_SETTLE_MS);
});

test("a /clear that was refused lets the words go at once", async () => {
  H.hcResult = (args) => (args.at(-1) === "/clear" ? { code: 1, stdout: "", stderr: "no" } : ok);
  await begin();
  await notebookDone();
  await clock.advance(CLEAN_POLL_MS * 2);
  assert.deepEqual([view.cleanSlates.size, H.shared[SLATES]], [0, []]);
});

test("a message sent a moment ago keeps a clean slate from starting", async () => {
  ownerWrites();
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.deepEqual([sends(), H.notified.at(-1).title], [[], t("en", "cleanSlate.working")]);
  await clock.advance(CLEAN_JUST_WROTE_MS + 100);
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  assert.equal(sends().length, 1);
});

test("an automatic slate the owner's words stopped says nothing and does not start again until half an hour of quiet", async () => {
  const { spawnCleanSlate } = await import("../roles/clean-slate.js");
  const { autoCleanRefusal } = await import("../lib/clean-slate-auto.js");
  view.live = [{ id: "c1", address: session.address, pid: 10, agent: "claude" }];
  const was = H.exec, RULE = "─".repeat(40);
  H.hcResult = (args) => (args[0] === "read" ? { ...ok, stdout: `${RULE}\n❯ \n${RULE}\n  ? for shortcuts` } : ok);
  H.exec = (command, args) => (command === "ps" ? { code: 0, stdout: "10 1 claude", stderr: "" } : was(command, args));
  spawnCleanSlate(view, session, clock.cx, true);
  await clock.settle();
  assert.equal(sends().length, 1);
  ownerWrites();
  await clock.advance(CLEAN_POLL_MS);
  assert.deepEqual([view.cleanSlates.size, H.notified], [0, []]);
  await notebookDone();
  view.store.records.c1.seenAt = Date.now() + 2;
  const refusal = () => autoCleanRefusal({ session, record: view.store.records.c1, facts, on: true, now: Date.now() });
  assert.equal(refusal(), "quiet");
  await clock.advance(CLEAN_QUIET_MS / 2);
  assert.equal(refusal(), "quiet");
});
