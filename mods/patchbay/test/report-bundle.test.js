import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { putAsk, answerAsk, openAsks, parseAsks } from "../lib/owner-asks.js";
import { REPORT_KEEP_MS, ANSWER_TRY_MS, BUNDLE_MAX } from "../lib/coordinator-report.js";
const { SESSIONS_BOARD } = await import("../roles/shared.js");
const { LEASE_MS } = await import("../roles/queue-lease.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const API = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend" };
const FRONT = { ...API, id: "s2", name: "Front", address: "t13" };
const SENT = { code: 0, stdout: "{}", stderr: "" }, DIALOG = { code: 9, stdout: "", stderr: "blocked" };
const flush = () => new Promise((resolve) => setImmediate(resolve));
let v, now;

const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: () => flush() };
const coordinatorIs = (status) => { H.agents = [{ address: "t3", status }]; };
const board = (list) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, list, CFG) }; };
const report = (terminal, text) => v.agentAnswer({ kind: "report", terminal, cwd: "/w/backend", args: { text } }, cx);
const texts = () => H.hcs.map((args) => args[4]);
async function tick() { v.reportsTick(cx); await flush(); await flush(); }
const start = () => { v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue(); };
const asks = () => openAsks(v.ownerAsks, "fw");

function answered(...words) {
  let doc = parseAsks(null);
  words.forEach((w, i) => { doc = answerAsk(putAsk(doc, "fw", { text: `Question ${i + 1}?`, session: null }, i).doc, "fw", `q${i + 1}`, w, now + i); });
  v.ownerAsks = doc;
}

beforeEach(() => {
  now = Date.now();
  resetHost({ terminals: ["t12", "t13", "t3"].map((address) => ({ address, state: "live" })), hcResult: SENT });
  board([COORD, API, FRONT]);
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: now });
  v.publishOwnerAsks = () => {};
  v.editOwnerAsks = async (edit) => { v.ownerAsks = edit(v.ownerAsks); return v.ownerAsks; };
  start();
});

test("a free coordinator gets a report at once, whether the owner is there or not", async () => {
  coordinatorIs("idle");
  assert.match((await report("t12", "Done.")).text, /^Delivered/);
  assert.deepEqual(texts(), ["[backend / API] Done."]);
});

test("what came during the coordinator's turn is given after it as one message, each report under its own heading, in order", async () => {
  coordinatorIs("working");
  assert.match((await report("t12", "Done.\nGreen")).text, /when its turn ends/);
  await report("t13", "Stuck");
  await tick();
  assert.deepEqual(texts(), []);
  coordinatorIs("idle");
  await tick();
  assert.deepEqual(texts(), ["[backend / API] Done.\nGreen\n\n[backend / Front] Stuck"]);
  assert.deepEqual(v.reportsWaiting, []);
});

test("a coordinator whose turn is over with only a command left gets its reports at once, though Herdr still says working", async () => {
  coordinatorIs("working");
  board([{ ...COORD, state: "done", rests: true }, API, FRONT]);
  assert.match((await report("t12", "Done.")).text, /^Delivered/);
  coordinatorIs("blocked");
  await report("t13", "Stuck");
  assert.deepEqual(texts(), ["[backend / API] Done."], "a dialog still holds them");
});

test("a long turn, and a dialog in the middle of one, do not run a report's time out", async (t) => {
  let clock = now;
  t.mock.method(Date, "now", () => clock);
  coordinatorIs("working");
  await report("t12", "Done.");
  for (const [i, status] of ["working", "blocked", "working"].entries()) {
    coordinatorIs(status);
    clock = now + (i + 1) * (REPORT_KEEP_MS - 1000);
    H.shared[SESSIONS_BOARD].boot = Date.now();
    await tick();
  }
  coordinatorIs("idle");
  await tick();
  assert.deepEqual(texts(), ["[backend / API] Done."]);
});

test("a very large bundle goes in parts", async () => {
  coordinatorIs("working");
  for (let i = 0; i <= BUNDLE_MAX; i++) await report("t12", `Report ${i}`);
  coordinatorIs("idle");
  await tick();
  assert.equal(texts()[0].split("\n\n").length, BUNDLE_MAX);
  await tick();
  assert.deepEqual(texts()[1], `[backend / API] Report ${BUNDLE_MAX}`);
});

test("a bundle that did not go stays whole and in order", async () => {
  coordinatorIs("working");
  await report("t12", "One");
  await report("t13", "Two");
  coordinatorIs("idle");
  H.hcResult = DIALOG;
  await tick();
  assert.equal(v.reportsWaiting.length, 2);
  H.hcResult = SENT;
  await tick();
  assert.equal(texts()[1], "[backend / API] One\n\n[backend / Front] Two");
});

test("a reload of the mod loses no waiting report: it goes once the lead of the old copy is over", async (t) => {
  coordinatorIs("working");
  await report("t12", "Done.");
  start();
  coordinatorIs("idle");
  const over = Date.now() + LEASE_MS;
  t.mock.method(Date, "now", () => over);
  await tick(); await tick();
  assert.deepEqual(texts(), ["[backend / API] Done."]);
  start();
  await tick();
  assert.equal(H.hcs.length, 1);
});

test("the owner's answer goes with its question, and the question leaves the list only then", async () => {
  coordinatorIs("working");
  answered("Yes");
  await tick();
  assert.equal(asks().length, 1);
  coordinatorIs("idle");
  await tick();
  assert.deepEqual(texts(), ["[Owner's answer to q1] Question 1?\nYes"]);
  assert.deepEqual(asks(), []);
});

test("answers and reports that waited together make one message", async () => {
  coordinatorIs("working");
  await report("t12", "Done.");
  answered("Yes", "No");
  await tick();
  coordinatorIs("idle");
  await tick();
  assert.equal(H.hcs.length, 1);
  assert.equal(texts()[0].split("\n\n").length, 3);
});

test("an answer that does not go stays on the list with the reason, and is not tried behind the owner's back", async (t) => {
  answered("Yes");
  coordinatorIs("blocked");
  H.hcResult = DIALOG;
  await tick();
  assert.equal(asks()[0].answer.failed, undefined);
  t.mock.method(Date, "now", () => now + 2 * ANSWER_TRY_MS);
  await tick();
  assert.equal(asks()[0].answer.failed, "the coordinator is waiting for an answer in its dialog");
  const tried = H.hcs.length;
  H.hcResult = SENT;
  await tick();
  assert.equal(H.hcs.length, tried);
});

test("without a live coordinator the answer says so", async (t) => {
  answered("Yes");
  board([API]);
  await tick();
  t.mock.method(Date, "now", () => now + 2 * ANSWER_TRY_MS);
  await tick();
  assert.equal(asks()[0].answer.failed, "the coordinator is not running");
});

test("an answer taken back before it went is not sent", async () => {
  coordinatorIs("working");
  answered("Yes");
  await tick();
  v.ownerAsks = putAsk(parseAsks(null), "fw", { text: "Question 1?", session: null }, 0).doc;
  coordinatorIs("idle");
  await tick();
  assert.deepEqual(H.hcs, []);
});

test("a delivered answer whose question could not be struck off the disk is not sent twice", async () => {
  coordinatorIs("idle");
  answered("Yes");
  const edit = v.editOwnerAsks;
  v.editOwnerAsks = async () => ({ error: "disk" });
  await tick();
  await tick();
  assert.equal(H.hcs.length, 1);
  v.editOwnerAsks = edit;
  await tick();
  assert.deepEqual(asks(), []);
  assert.equal(H.hcs.length, 1);
});

test("the owner's block is told at once, also in the middle of a turn, while the reports wait for its end", async () => {
  coordinatorIs("working");
  await report("t12", "Done.");
  v.reportsWaiting.push({ worldId: "fw", cardId: "s2", blockOf: "s2", text: "[Patchbay] The owner blocked it.", until: now + REPORT_KEEP_MS });
  await tick();
  assert.deepEqual(texts(), ["[Patchbay] The owner blocked it."]);
  coordinatorIs("idle");
  await tick();
  assert.equal(texts()[1], "[backend / API] Done.");
});
