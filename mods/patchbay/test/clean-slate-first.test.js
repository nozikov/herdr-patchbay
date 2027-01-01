import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { slateHome } from "./slate-kit.mjs";
import { t } from "../lib/i18n.js";
import { CLEAN_ID_MS, CLEAN_POLL_MS } from "../lib/clean-slate.js";
import { CLEAN_SLATE_FIRST, NOTEBOOK_READY } from "../lib/clean-slate-texts.js";

const { default: Patchbay } = await import("../main.js");
const home = slateHome();

const NOW = Date.UTC(2026, 11, 25, 10), MINUTE = 60000, TURNS_BEFORE = 40;
const ok = { code: 0, stdout: '{"started":true}', stderr: "" };
const rule = "─".repeat(40);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());

let clock, view, session, core, box, onFirst, onClear;
const tooLong = () => { throw new Error("`herdr.hc`: hc took longer than 30 s and was stopped"); };
const firsts = () => H.hcs.filter((args) => args[0] === "send" && args.at(-1) === CLEAN_SLATE_FIRST).length;
const told = () => H.notified.at(-1).title;
const failed = (reason) => t("en", "cleanSlate.failed", { reason: t("en", `cleanSlate.reason.${reason}`) });
const renamed = () => { session = { ...session, id: "c1-new", state: "idle" }; };

beforeEach(() => {
  mock.timers.setTime(NOW);
  resetHost(home.begin());
  clock = hostClock();
  session = { id: "c1", agent: "claude", address: "t1", name: "C", state: "idle", coordinates: "fw", closed: false };
  core = { state: "live", status: { state: "idle" }, turn: TURNS_BEFORE };
  box = "";
  onFirst = () => ok;
  onClear = () => { renamed(); return ok; };
  H.hcResult = (args) => {
    if (args[0] === "get") return core ? { code: 0, stdout: JSON.stringify(core), stderr: "" } : { code: 1, stdout: "", stderr: "" };
    if (args[0] === "read") return { code: 0, stdout: `${rule}\n❯ ${box}\n${rule}\n  ? for shortcuts`, stderr: "" };
    if (args[0] === "send" && args.at(-1) === "/clear") return onClear();
    return args[0] === "send" && args.at(-1) === CLEAN_SLATE_FIRST ? onFirst(firsts()) : ok;
  };
  const facts = () => ({ lastAssistantText: NOTEBOOK_READY, lastAssistantAt: Date.now() + 1, lastUserAt: 0 });
  view = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: { language: "en" }, pidsOk: true,
    store: { version: 1, records: {} }, cleanSlates: new Map(), sessions: () => [session], request() {}, publish() {}, logs: { get: () => ({ facts: facts() }) } });
});

async function cleared() {
  view.cleanSlate("c1", clock.cx);
  await clock.settle();
  view.store.records.c1 = { finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS * 3);
}

test("the first message whose send was cut short but went in is found by the turn it began, and is not sent twice", async () => {
  onFirst = () => { core.turn++; return tooLong(); };
  await cleared();
  await clock.advance(2 * MINUTE);
  assert.equal(firsts(), 1);
  assert.equal(told(), t("en", "cleanSlate.done", { world: "fw" }));
});

test("the turns of the conversation before the clear are not taken for the first message: one that did not go in is sent again", async () => {
  onFirst = (n) => (n === 1 ? tooLong() : ok);
  await cleared();
  await clock.advance(2 * MINUTE);
  assert.equal(firsts(), 2);
  assert.equal(told(), t("en", "cleanSlate.done", { world: "fw" }));
});

test("a first message nobody can tell about is not sent again, and the owner is told to look", async () => {
  onFirst = () => { box = "words of somebody else"; core = null; return tooLong(); };
  await cleared();
  await clock.advance(3 * MINUTE);
  assert.equal(firsts(), 1);
  assert.equal(told(), failed("firstUnsure"));
  assert.equal(view.cleanSlates.size, 0);
});

test("turns that could not be counted before the send prove nothing after it", async () => {
  core = null;
  onFirst = () => { core = { state: "live", status: { state: "idle" }, turn: TURNS_BEFORE }; return tooLong(); };
  await cleared();
  await clock.advance(3 * MINUTE);
  assert.equal(firsts(), 1);
  assert.equal(told(), failed("firstUnsure"));
});

test("always cut short and never in: given up after a few tries, with a word to the owner", async () => {
  onFirst = tooLong;
  await cleared();
  await clock.advance(6 * MINUTE);
  assert.ok(firsts() > 1 && firsts() <= 4, `${firsts()} sends`);
  assert.equal(told(), failed("first"));
});

test("Herdr stopped the script while the first message was going: the owner is told, the reports go on, a late answer says nothing more", async () => {
  let answer;
  onFirst = () => new Promise((resolve) => { answer = resolve; });
  await cleared();
  assert.equal(view.cleanSlates.size, 1);
  await clock.advance(3 * MINUTE);
  await view.cleanSlatePass(clock.cx);
  assert.equal(view.cleanSlates.size, 0);
  assert.equal(told(), failed("firstUnsure"));
  const words = H.notified.length;
  answer(ok);
  await clock.settle();
  assert.equal(H.notified.length, words);
  assert.equal(firsts(), 1);
});

test("a clear whose send was cut short but went in still gets its first message", async () => {
  onClear = () => { renamed(); return tooLong(); };
  await cleared();
  assert.equal(firsts(), 1);
  assert.equal(told(), t("en", "cleanSlate.done", { world: "fw" }));
});

test("a clear cut short with no new conversation is told as a busy computer, and nothing more is sent", async (run) => {
  run.mock.method(console, "log", () => {});
  onClear = tooLong;
  await cleared();
  await clock.advance(CLEAN_ID_MS + CLEAN_POLL_MS);
  assert.equal(firsts(), 0);
  assert.equal(told(), failed("tooBusy"));
});
