import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { STEP_MS } = await import("../roles/log-reads.js");
const { SAVE_STUCK_MS } = await import("../roles/records.js");
const io = await import("../io.js");

const NOW = Date.UTC(2026, 11, 25, 8);
const SHOW_AGAIN_MS = 5000;
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
beforeEach(() => { resetHost(); mock.timers.setTime(NOW); });

const never = () => new Promise(() => {});
const host = { sleep: async () => {}, notify() {}, spawn(f) { Promise.resolve().then(() => f(this)); } };
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
const later = (ms) => mock.timers.setTime(Date.now() + ms);

function sidebar(ids, over = {}) {
  const p = Object.assign(Object.create(Patchbay.prototype), { live: ids.map((id) => ({ id, agent: "claude" })), logs: new Map(), due: new Map(),
    last: new Map(), reading: new Map(), counts: { refreshes: 0 }, loaded: true, needPids: false, dirty: false, saving: false,
    keepRecords: async () => {}, publish() {}, refresh: async () => false, ...over });
  for (const id of ids) p.due.set(id, NOW);
  return p;
}

test("keeping the records stopped by Herdr halfway holds no place: every log is read, and the records are kept again", async () => {
  const read = [];
  let kept = 0, published = 0;
  const p = sidebar(["s1", "s2", "s3", "s4", "s5"], { refresh: async (_cx, id) => { read.push(id); return true; },
    keepRecords: () => (kept++ === 0 ? never() : Promise.resolve()), publish: () => { published++; } });
  p.readDue(host);
  await settle();
  assert.deepEqual(read, ["s1", "s2", "s3", "s4", "s5"]);
  assert.equal(p.reading.size, 0);
  assert.equal(published, 0);
  later(SHOW_AGAIN_MS);
  p.readDue(host);
  await settle();
  assert.equal(published, 1, "what the stopped one had to show is shown by the next");
  later(SHOW_AGAIN_MS);
  p.readDue(host);
  await settle();
  assert.equal(kept, 2, "and nothing is left to do");
});

test("reads that end together are kept and shown together, not once for each", async () => {
  let kept = 0, published = 0;
  const p = sidebar(["s1", "s2", "s3", "s4", "s5", "s6"], { refresh: async () => true, keepRecords: async () => { kept++; }, publish: () => { published++; } });
  p.readDue(host);
  await settle();
  assert.ok(kept < 6 && published < 6, `${kept} and ${published} for six reads`);
});

test("the shown session is read at once though every place is taken by reads that never answer", async () => {
  const begun = [];
  const p = sidebar(["s1", "s2", "s3", "s4", "open"], { refresh: (_cx, id) => { begun.push(id); return never(); } });
  p.live.at(-1).shown = true;
  p.readDue(host);
  await settle();
  assert.deepEqual(begun, ["open", "s1", "s2", "s3"]);
  p.reading.delete("open");
  p.due.set("open", NOW);
  p.readDue(host);
  await settle();
  assert.equal(begun.at(-1), "open");
  assert.equal(p.reading.size, 4);
});

test("a read is dropped when it makes no step for STEP_MS, and the step it stood at is written down; one that goes on step by step is not", async () => {
  const steps = new Map();
  const p = sidebar(["dead", "slow"], { refresh: (_cx, id, step) => { steps.set(id, step); step("parsing"); return never(); } });
  p.readDue(host);
  await settle();
  later(STEP_MS - 1);
  steps.get("slow")("reading the range");
  later(1);
  p.readDue(host);
  assert.deepEqual([...p.reading.keys()], ["slow"]);
  assert.match(p.loopErrors[0].message, /^log dead stood at "parsing" for 15000 ms$/);
});

test("a dropped read that fails late leaves the newer read of the same log alone", async () => {
  let fail;
  const p = sidebar(["s1"], { refresh: () => new Promise((_, reject) => { fail = reject; }) });
  p.logs.set("s1", { offset: 5, parser: {} });
  p.readDue(host);
  await settle();
  later(STEP_MS);
  p.readDue(host);
  const fresh = { offset: 9, parser: {} };
  p.logs.set("s1", fresh);
  p.reading.set("s1", { at: Date.now(), limit: STEP_MS });
  fail(new Error("too late"));
  await settle();
  assert.equal(p.logs.get("s1"), fresh);
  assert.equal(p.reading.size, 1);
});

test("a look at a log gives its process less time than a read may stand still, so a slow disk is not taken for a dead read", async () => {
  const limits = [];
  H.exec = async (_c, _a, options) => { limits.push(options?.timeout); return { code: 0, stdout: "1\n", stderr: "" }; };
  await io.fileSize("/x");
  await io.readFromByte("/x", 1);
  await io.readRange("/x", 0, 1);
  await io.readFirstLine("/x", 1);
  assert.equal(limits.length, 4);
  assert.ok(limits.every((ms) => ms < STEP_MS), String(limits));
});

test("pids that answer after a newer answer do not replace it", async () => {
  const answers = [];
  H.terminals = [{ address: "t1", foreground: { pid: 7, argv: ["claude"] }, program: { key: "claude" } }];
  const p = sidebar([], { needPids: true, tick() {} });
  const read = mock.method(fsp, "readFile", () => new Promise((r) => answers.push(r)));
  syncBuiltinESMExports();
  p.readDue(host);
  await settle();
  later(SHOW_AGAIN_MS);
  p.needPids = true;
  p.readDue(host);
  await settle();
  assert.equal(answers.length, 2);
  answers[1](JSON.stringify({ sessionId: "new" }));
  await settle();
  answers[0](JSON.stringify({ sessionId: "old" }));
  await settle();
  read.mock.restore();
  syncBuiltinESMExports();
  assert.deepEqual(p.pids, { 7: "new" });
});

test("a save Herdr stopped halfway does not end saving for good: after SAVE_STUCK_MS the store is written again, changed since or not", async () => {
  const p = sidebar([], { store: { version: 1, records: {} } });
  p.saving = true;
  p.savingAt = NOW;
  p.dirty = false;
  const written = [];
  p.writeStore = async (store) => { written.push(store); };
  await p.flush();
  assert.equal(written.length, 0);
  later(SAVE_STUCK_MS);
  await p.flush();
  assert.deepEqual(written, [p.store]);
  assert.equal(p.saving, false);
});

test("a stuck save that lands late, over a newer one, is followed by one more write of the latest store", async () => {
  const p = sidebar([], { store: { n: 1 }, dirty: true });
  const written = [], waiting = [];
  p.writeStore = (store) => { written.push(store.n); return written.length === 1 ? new Promise((r) => waiting.push(r)) : Promise.resolve(); };
  const first = p.flush();
  later(SAVE_STUCK_MS);
  p.store = { n: 2 };
  await p.flush();
  waiting[0]();
  await first;
  await settle();
  assert.deepEqual(written, [1, 2, 2]);
  assert.equal(p.saving, false);
  assert.equal(p.dirty, false);
});
