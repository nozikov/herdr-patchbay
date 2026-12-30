import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { reportText, REPORT_CHARS_MAX } from "../lib/coordinator-report.js";
import { sentAgain } from "../lib/coordinator-texts.js";
import { cardRecord, letterKey } from "../lib/report-card.js";
import { blockedText } from "../lib/block-news.js";
const { SESSIONS_BOARD } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "Backend", folder: "/w/backend", worktreeRoots: ["/wt/backend"] }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const API = { id: "s1", name: "756 API", worldId: "fw", projectId: "backend", address: "t12", dir: "/wt/backend/756-api", branch: "bugfix/756", task: "756" };
const FILE_WRITES_MS = 500;
const flush = () => new Promise((resolve) => { setTimeout(resolve, FILE_WRITES_MS); });
const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: () => flush() };
let v, home;

const report = (args) => v.agentAnswer({ kind: "report", terminal: "t12", cwd: "/wt/backend/756-api", args }, cx);
const cardsDir = () => join(home, "data", "patchbay", "report-cards");
const kept = () => readdirSync(cardsDir()).map((name) => [name, JSON.parse(readFileSync(join(cardsDir(), name), "utf8"))]);
const moves = async (command, args) => { if (command === "mv") renameSync(...args); return { code: 0, stdout: "", stderr: "" }; };

afterEach(() => { rmSync(home, { recursive: true, force: true }); });
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pb-report-cards-"));
  resetHost({ appHome: home, exec: moves, terminals: ["t12", "t3"].map((address) => ({ address, state: "live" })), hcResult: { code: 0, stdout: "{}", stderr: "" } });
  H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, [COORD, API], CFG) };
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue();
});

test("a report says in a word whether the session finished or is stuck, and nothing when it did not say", () => {
  assert.equal(reportText(API, "It works\nPR open", "Backend", "done"), "[Backend / 756 API] Done: It works\nPR open");
  assert.equal(reportText(API, "No emulator", "Backend", "stuck"), "[Backend / 756 API] Stuck: No emulator");
  assert.equal(reportText(API, "Done. It works", "Backend", "done"), "[Backend / 756 API] Done. It works");
  assert.equal(reportText(API, "It works", "Backend"), "[Backend / 756 API] It works");
});

test("every line of a report reaches the coordinator, and what does not fit is said to be cut", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `line ${i}`).join("\n");
  assert.equal(reportText(API, nine, "Backend"), `[Backend / 756 API] ${nine}`);
  assert.equal(reportText(API, "x".repeat(REPORT_CHARS_MAX + 7), "Backend"),
    `[Backend / 756 API] ${"x".repeat(REPORT_CHARS_MAX)}\n[Cut here: 7 more characters did not fit. hc read t12 shows the session.]`);
});

test("a letter's key does not depend on how an agent's log breaks its lines, and differs with its words", () => {
  assert.equal(letterKey("[a / b] one\ntwo"), letterKey(" [a / b]  one two "));
  assert.notEqual(letterKey("[a / b] one"), letterKey("[a / b] two"));
  assert.match(letterKey("[a / b] one"), /^[a-z0-9]+-[a-z0-9]+$/);
});

test("a card tells a worktree from the project's folder, and leaves out what is not known", () => {
  const place = cardRecord(CFG, API, "done");
  assert.deepEqual(place, { kind: "done", session: { id: "s1", address: "t12", name: "756 API" }, world: { id: "fw", name: "Eastley" }, project: "Backend", task: "756", branch: "bugfix/756", worktree: "756-api" });
  assert.equal(cardRecord(CFG, { ...API, dir: "/w/backend" }, "done").worktree, false);
  assert.equal(cardRecord(CFG, { ...API, dir: "/w/backend/src" }, "done").worktree, false);
  assert.equal(cardRecord(CFG, { ...API, dir: "/elsewhere/756-api" }, "done").worktree, "756-api");
  assert.equal("worktree" in cardRecord(CFG, { ...API, dir: null }, "done"), false);
  assert.equal("project" in cardRecord(CFG, { ...API, projectId: null }, "done"), false);
});

test("the session's card is kept beside the report, under the key of the very words the coordinator gets", async () => {
  assert.equal((await report({ text: "It works\nPR open", state: "done" })).ok, true);
  await flush();
  const sent = H.hcs[0][4];
  assert.equal(sent, "[Backend / 756 API] Done: It works\nPR open");
  assert.deepEqual(kept(), [[`${letterKey(sent)}.json`, cardRecord(CFG, H.shared[SESSIONS_BOARD].cards[1], "done")]]);
  assert.equal(kept()[0][1].worktree, "756-api");
});

test("a report of an old session is kept without a word it did not say, an unknown state too", async () => {
  await report({ text: "Done." });
  await report({ text: "Fine", state: "constructor" });
  await flush();
  assert.deepEqual(kept().map(([, card]) => card.kind), ["report", "report"]);
  assert.deepEqual(H.hcs.map((args) => args[4]), ["[Backend / 756 API] Done.", "[Backend / 756 API] Fine"]);
});

test("a card that could not be saved, or whose saving never ends, does not hold the report", async () => {
  H.exec = () => new Promise(() => {});
  assert.match((await report({ text: "It works", state: "done" })).text, /^Delivered/);
});

test("a card is saved in a task of its own: Herdr may never finish a call made outside one", async () => {
  let inTask = 0;
  const answer = v.agentAnswer({ kind: "report", terminal: "t12", cwd: "/w", args: { text: "It works" } }, { ...cx, spawn() { inTask++; } });
  await flush();
  assert.throws(kept, /ENOENT/);
  assert.equal(inTask, 2);
  await answer;
});

test("a repeat keeps the word after its mark, so its card is found by the words without the mark", () => {
  const text = reportText(API, "It works", "Backend", "done");
  assert.equal(sentAgain(text), "[Backend / 756 API] (Sent again: this may have reached you already.) Done: It works");
});

test("a block's notice keeps the owner's reason in full", async () => {
  const reason = `Waiting ${"for the file ".repeat(60)}`.trim(), at = Date.now() - 6000;
  H.shared[SESSIONS_BOARD].cards = boardCards({ records: {} }, [COORD, { ...API, parked: { at, reason } }], CFG);
  v.reportsTick(cx);
  await flush();
  const [[name, record]] = kept(), card = H.shared[SESSIONS_BOARD].cards[1];
  assert.equal(name, `${letterKey(blockedText(card, reason, "Backend"))}.json`);
  assert.deepEqual([record.kind, record.reason], ["blocked", reason]);
});

test("the folder of cards is closed to other users of the computer before a card goes into it", async () => {
  const commands = [];
  H.exec = (command, args) => { commands.push([command, args[0], args.at(-1)]); return moves(command, args); };
  await report({ text: "It works", state: "done" });
  await flush();
  assert.deepEqual(commands.find(([command]) => command === "chmod"), ["chmod", "700", cardsDir()]);
  assert.ok(commands.findIndex(([command]) => command === "chmod") < commands.findIndex(([command]) => command === "mv"));
});

test("a session the owner leads leaves no card: neither for its report, done or stuck, nor for its block", async () => {
  const mine = { ...API, star: true };
  const show = (session) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, [COORD, session], CFG) }; };
  show(mine);
  await report({ text: "It works", state: "done" });
  await report({ text: "No emulator", state: "stuck" });
  show({ ...mine, parked: { at: Date.now() - 6000, reason: "Wait" } });
  v.reportsTick(cx);
  await flush();
  assert.deepEqual([H.hcs, v.reportsWaiting], [[], []]);
  assert.throws(kept, { code: "ENOENT" });
});
