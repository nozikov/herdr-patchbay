import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { pollCommands } = await import("../open.js");
const ticks = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test("pollCommands: a wait of 5 s that times out goes round again and keeps the one pending command; each command goes to onCommand, then notify", async () => {
  let open;
  const first = new Promise((r) => { open = r; });
  const queue = ["a", "b"];
  let asked = 0, notified = 0;
  const sleeps = [];
  state.nextCommand = () => (++asked === 1 && first) || (queue.length ? Promise.resolve(queue.shift()) : new Promise(() => {}));
  const cx = { sleep: (ms) => (sleeps.push(ms) <= 2 ? Promise.resolve(undefined) : new Promise(() => {})), notify: () => { notified++; },
    spawn: (body) => { body(cx).catch(() => {}); } };
  const got = [];
  pollCommands(cx, async (c, cx2) => { got.push([c, cx2]); });
  await ticks();
  assert.deepEqual(sleeps, [5000, 5000, 5000], "two 5 s timeouts go round again, the third wait is pending");
  assert.equal(asked, 1, "one nextCommand for the two timeouts");
  assert.equal(notified, 0);
  open("focus");
  await ticks();
  assert.deepEqual(got, [["focus", cx], ["a", cx], ["b", cx]]);
  assert.equal(asked, 4, "a handled command asks for the next one");
  assert.equal(notified, 3, "a notify after each handled command");
});

test("pollCommands: hours without a command hold no more memory than one wait, since Herdr's script memory is one for all mods: the pending command is subscribed to once, however many waits time out", async () => {
  const WAITS = 500;
  const quiet = new Promise(() => {});
  let subscribed = 0, slept = 0;
  quiet.then = (...a) => { subscribed++; return Promise.prototype.then.apply(quiet, a); };
  state.nextCommand = () => quiet;
  const cx = { sleep: () => (++slept <= WAITS ? Promise.resolve(undefined) : new Promise(() => {})), notify() {} };
  pollCommands(cx, async () => {});
  for (let i = 0; i < WAITS; i++) await ticks();
  assert.equal(slept, WAITS + 1);
  assert.equal(subscribed, 1);
});

test("pollCommands: a sleep that throws after a reload ends the old build's loop, though no command ever came", async () => {
  state.nextCommand = () => new Promise(() => {});
  const replaced = new Error("build replaced");
  let slept = 0;
  const cx = { sleep: () => { if (++slept > 1) throw replaced; return Promise.resolve(undefined); }, notify() {} };
  await assert.rejects(pollCommands(cx, async () => {}), replaced);
});

test("pollCommands: a command whose handling throws or never ends, its script stopped, does not end the loop: the next command is handled", async () => {
  const queue = ["throws", "hangs", "ok"], got = [];
  state.nextCommand = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise(() => {}));
  const cx = { sleep: () => new Promise(() => {}), notify() {}, spawn: (body) => { body(cx).catch(() => {}); } };
  pollCommands(cx, (c) => {
    got.push(c);
    if (c === "throws") throw new Error("no");
    return c === "hangs" ? new Promise(() => {}) : undefined;
  });
  await ticks();
  assert.deepEqual(got, ["throws", "hangs", "ok"]);
});
