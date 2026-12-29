import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { FIRST } from "../lib/first-message.js";

const { default: Patchbay } = await import("../main.js");
const TEXT = "Напиши короткое предложение о кошках", HELD_MS = 120000;
const realNow = Date.now;
let now, core, box, sends, clipboard;

const cx = { spawn(f) { Promise.resolve().then(() => f(cx)); }, sleep: async (ms) => { now += ms; }, notify() {}, write_to_clipboard(v) { clipboard = v; } };
const settle = async () => { for (let i = 0; i < 80; i++) await new Promise((r) => setImmediate(r)); };
const claudeScreen = (words) => `${"─".repeat(40)}\n❯ ${words}\n${"─".repeat(40)}\n  ? for shortcuts`;
const never = () => new Promise(() => {});

function sidebar() {
  const v = Object.create(Patchbay.prototype);
  Object.assign(v, { role: "sidebar", loaded: true, config: { language: "ru" }, live: [], snapshot: () => [] });
  return v;
}

beforeEach(() => {
  now = 1_000_000; Date.now = () => now; clipboard = undefined; sends = 0;
  core = { state: "live", status: { state: "idle" }, turn: 0 };
  box = "";
  resetHost({ shared: { [FIRST]: [{ at: now, text: TEXT, cwd: "/w/a", space: "s1", tab: "tb2" }] }, spaces: [{ id: "s1", tabs: [{ id: "tb2" }] }],
    terminals: [{ address: "t2", state: "live", status: "idle", cwd: "/w/a", program: { key: "claude" }, labels: { "herdr.tab": "tb2", "herdr.space": "s1" } }] });
});
afterEach(() => { Date.now = realNow; });

function hostAnswers(send) {
  H.hcResult = (args) => {
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify(core), stderr: "" };
    if (args[0] === "read") return { code: 0, stdout: claudeScreen(box), stderr: "" };
    if (args[0] === "keys") { core.turn = 1; box = ""; return { code: 0, stdout: "", stderr: "" }; }
    sends++;
    return send(sends);
  };
}
const ok = { code: 0, stdout: '{"started":true}', stderr: "" };
const tooLong = () => { throw new Error("`herdr.hc`: hc took longer than 30 s and was stopped"); };

test("what is being typed is on record before it is typed, so a stopped script or a reload cannot make it be typed again unseen", async () => {
  hostAnswers(never);
  sidebar().deliverFirst(cx);
  assert.equal(H.shared[FIRST][0].out.typed, TEXT);
  assert.equal(sends, 0, "typed only after that");
  await settle();
  assert.equal(sends, 1);
});

test("the script stopped after the message went out: it is looked for, found by the turn it began, and not sent twice", async () => {
  hostAnswers(() => { core = { state: "live", status: { state: "working" }, turn: 1 }; return never(); });
  const v = sidebar();
  v.deliverFirst(cx); await settle();
  now += HELD_MS - 1;
  v.deliverFirst(cx); await settle();
  assert.equal(H.shared[FIRST].length, 1, "still its sender's");
  now += 1;
  v.deliverFirst(cx); await settle();
  assert.equal(sends, 1);
  assert.deepEqual(H.shared[FIRST], []);
  assert.deepEqual(H.notified, []);
});

test("a reload in the middle of the sending: the new view looks first and sends nothing twice", async () => {
  hostAnswers(() => { core.turn = 1; return never(); });
  sidebar().deliverFirst(cx); await settle();
  sidebar().deliverFirst(cx); await settle();
  assert.equal(sends, 1);
  assert.deepEqual(H.shared[FIRST], []);
});

test("cut short before it was typed: not in the agent, so it is sent again and arrives once", async () => {
  hostAnswers((n) => (n === 1 ? tooLong() : ok));
  const v = sidebar();
  v.deliverFirst(cx); await settle();
  assert.equal(sends, 1);
  assert.equal("out" in H.shared[FIRST][0], false);
  now += 2000;
  v.deliverFirst(cx); await settle();
  assert.equal(sends, 2);
  assert.deepEqual(H.shared[FIRST], []);
});

test("cut short between the words and Enter: Enter is pressed, the words are not typed again", async () => {
  hostAnswers(() => { box = TEXT; return tooLong(); });
  sidebar().deliverFirst(cx); await settle();
  assert.equal(sends, 1);
  assert.ok(H.hcs.some((a) => a[0] === "keys" && a[2] === "enter"));
  assert.deepEqual(H.shared[FIRST], []);
});

test("nobody can tell: it is not sent again, the owner is told and has the words on the clipboard", async () => {
  hostAnswers(() => { core = null; return tooLong(); });
  sidebar().deliverFirst(cx); await settle();
  assert.equal(sends, 1);
  assert.deepEqual(H.shared[FIRST], []);
  assert.equal(clipboard, TEXT);
  assert.equal(H.notified.at(-1).title, "Не видно, дошло ли первое сообщение");
});

test("a message looked for longer than a minute is not given up as undelivered meanwhile", async () => {
  hostAnswers(never);
  const v = sidebar();
  v.deliverFirst(cx); await settle();
  now += 61000;
  v.deliverFirst(cx); await settle();
  assert.deepEqual(H.notified, []);
  assert.equal(H.shared[FIRST].length, 1);
});

test("found absent after the minute an entry has: it still gets its next try, and at most three such looks, not for ever", async () => {
  hostAnswers((n) => { now += 50000; return n < 3 ? tooLong() : ok; });
  const v = sidebar();
  for (let i = 0; i < 3; i++) { v.deliverFirst(cx); await settle(); now += 2000; }
  assert.equal(sends, 3);
  assert.deepEqual(H.shared[FIRST], []);
  assert.deepEqual(H.notified, []);
});

test("an agent that never takes it is given up with a word to the owner, not tried for ever", async () => {
  hostAnswers(() => { now += 50000; return tooLong(); });
  const v = sidebar();
  for (let i = 0; i < 8; i++) { v.deliverFirst(cx); await settle(); now += 2000; }
  assert.ok(sends <= 4, `${sends} sends`);
  assert.deepEqual(H.shared[FIRST], []);
  assert.equal(H.notified.at(-1).title, "Первое сообщение не доставлено");
});

const LOG_ID = "0a1b2c3d-2222-4222-8333-444455556661";
const logged = (over) => (command) => {
  if (command === "find") return { code: 0, stdout: `/Users/me/.claude/projects/-w-a/${LOG_ID}.jsonl\n`, stderr: "" };
  if (command === "stat") return { code: 0, stdout: "100\n", stderr: "" };
  return over;
};

test("a log that is there but cannot be read is neither an empty log nor a missing one: nothing is sent twice and nothing is called delivered", async () => {
  for (const turn of [0, 1]) {
    H.shared[FIRST] = [{ at: now, text: TEXT, cwd: "/w/a", space: "s1", tab: "tb2" }];
    H.notified.length = 0; sends = 0; core.turn = 0;
    hostAnswers(() => { core.turn = turn; return tooLong(); });
    H.exec = logged({ code: 1, stdout: "", stderr: "tail: Permission denied" });
    const v = sidebar();
    v.live = [{ id: LOG_ID, address: "t2" }];
    v.deliverFirst(cx); await settle();
    assert.equal(sends, 1);
    assert.equal(H.notified.length, 1);
  }
});

test("an agent that tells Herdr no status and has no log yet proves nothing by an empty box: it is not sent twice", async () => {
  core = { state: "live", status: null, turn: 0 };
  hostAnswers(tooLong);
  sidebar().deliverFirst(cx); await settle();
  assert.equal(sends, 1);
  assert.equal(H.notified.length, 1);
});
