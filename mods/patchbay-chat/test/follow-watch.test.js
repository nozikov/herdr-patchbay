import "./stubs/hooks.mjs";
import { test, after, mock } from "node:test";
import assert from "node:assert/strict";

const { default: Chat } = await import("../main.js");
const { LogTail } = await import("../tail.js");
const { reply, block, row } = await import("./log-rows.mjs");

const NOW = Date.UTC(2026, 11, 25, 8);
const DEAD_MS = 40000, HIDDEN_NAP_MS = 60000, FLAG_MS = 90000;
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const never = () => new Promise(() => {});
const later = (ms) => mock.timers.setTime(Date.now() + ms);

function chat(over = {}) {
  const log = [];
  const c = Object.assign(Object.create(Chat.prototype), { addr: "t1", machine: "m", shown: true, phase: "ready", side: false, conv: null,
    tail: { path: "/a/s.jsonl", start: 0 }, queues: new Map(), locate: async () => {}, pull: async () => { log.push("pull"); },
    readActivity: async () => {}, readHint: async () => {}, publishDebug() {}, textsSoon() {}, showAtOnce: async () => {}, placeTurnEnd() {},
    fillPage: async () => {}, status: () => "idle", nap: never, ...over });
  const cx = { notify() { log.push("notify"); }, sleep: async () => {}, spawn(f) { Promise.resolve().then(() => f(cx)); } };
  return { c, cx, log };
}

test("a follow loop Herdr stopped in the middle of a pull is started again, its half-taken records built anew; one that only naps is left alone", async () => {
  let pulls = 0;
  const rebuilt = [];
  const { c, cx } = chat({ pull: () => (++pulls === 1 ? never() : Promise.resolve()) });
  c.follow(cx);
  await settle();
  Object.assign(c, { conv: { items: [] }, building: true, rebuild: async () => { rebuilt.push(c.building); }, diagramsFor: async () => {}, thumbsSoon() {} });
  later(DEAD_MS - 1);
  c.watchFollow(cx);
  await settle();
  assert.equal(pulls, 1);
  later(1);
  c.watchFollow(cx);
  await settle();
  assert.equal(pulls, 2);
  assert.deepEqual(rebuilt, [false]);
  c.watchFollow(cx);
  await settle();
  assert.equal(pulls, 2, "started once");
});

test("a hidden quiet chat naps a minute and is not taken for a stopped one", async () => {
  const { c, cx, log } = chat({ shown: false });
  c.follow(cx);
  await settle();
  later(HIDDEN_NAP_MS + DEAD_MS - 1);
  c.watchFollow(cx);
  await settle();
  assert.deepEqual(log.filter((x) => x === "pull"), ["pull"]);
});

test("a loop that wakes after another took over ends instead of following beside it", async () => {
  let wake, pulls = 0;
  const { c, cx } = chat({ pull: () => { pulls++; return pulls === 1 ? new Promise((r) => { wake = r; }) : Promise.resolve(); } });
  let ended = false;
  c.follow(cx).then(() => { ended = true; });
  await settle();
  later(DEAD_MS);
  c.watchFollow(cx);
  await settle();
  wake();
  await settle();
  assert.equal(ended, true);
  assert.equal(pulls, 2);
});

test("a flag of a read that was stopped before it could clear it is cleared by the clock, a fresh one is not", () => {
  const { c, cx } = chat({ loadingEarlier: true });
  c.watchFollow(cx);
  later(FLAG_MS - 1);
  c.loadingLater = true;
  c.watchFollow(cx);
  assert.equal(c.loadingEarlier, true);
  later(1);
  c.watchFollow(cx);
  assert.equal(c.loadingEarlier, false);
  assert.equal(c.loadingLater, true);
});

test("two reads of the same part of a log, the first one late: its records are not added twice", async () => {
  const answers = [];
  const tail = new LogTail(() => new Promise((r) => answers.push(r)));
  tail.open("/a/s.jsonl");
  Object.assign(tail, { start: 0, end: 10 });
  const late = tail.pull(), fresh = tail.pull();
  const part = reply(block(10, 20, [row(10, "{}")]));
  answers[1](part);
  assert.equal((await fresh).records.length, 1);
  answers[0](part);
  assert.equal((await late).news, "none");
  assert.equal(tail.records.length, 1);
});

test("a conversation being built when its script was stopped is built again, or the chat would read no more; the marks shared by the chats end by the clock too", async () => {
  const { restarting, answering } = await import("../chat/shared.js");
  const { c, cx } = chat({ building: true });
  let rebuilt = 0;
  c.rebuild = async () => { rebuilt++; };
  restarting.add("t1"); answering.add("t1");
  c.watchFollow(cx);
  later(FLAG_MS);
  c.watchFollow(cx);
  await settle();
  assert.equal(c.building, false);
  assert.equal(rebuilt, 1);
  assert.equal(restarting.has("t1"), true, "a restart may take longer");
  later(FLAG_MS);
  assert.equal(restarting.has("t1"), false);
  assert.equal(answering.has("t1"), false);
});
