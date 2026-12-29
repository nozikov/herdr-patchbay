import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const screen = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");

function chatShowingT1({ fg = ["claude"], scr = screen("claude-empty"), live = true } = {}) {
  const calls = [];
  state.agents = live ? [{ address: "t1", status: "idle" }] : [];
  state.hc = async (args) => {
    calls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: fg } }) };
    if (args[0] === "read") return { code: 0, stdout: scr };
    return { code: 0, stdout: "" };
  };
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), addr: "t1", queues: new Map(), sentAt: new Map(), note: null });
  let task = null;
  const cx = { spawn: (fn) => { task = fn(cx); }, notify() {}, sleep: async () => {} };
  const msg = { id: "m1", addr: "t1", machine: null, kind: "claude", text: "hi", files: [] };
  return { c, cx, msg, calls, run: async () => { c.deliver(msg, cx); await task; } };
}

const sends = (calls) => calls.filter((a) => a[0] === "send");

test("deliver: an agent in front, its box empty: typed with hc send, the words after --, never --force", async () => {
  const s = chatShowingT1();
  await s.run();
  assert.deepEqual(sends(s.calls), [["send", "t1", "--", "hi"]]);
  assert.deepEqual(s.c.queues.get("t1"), []);
});

test("deliver: a shell in front: refused, nothing typed, kept as a failed row", async () => {
  const s = chatShowingT1({ fg: ["-zsh"] });
  await s.run();
  assert.deepEqual(sends(s.calls), []);
  const q = s.c.queues.get("t1");
  assert.equal(q.length, 1);
  assert.equal(q[0].text, "hi");
  assert.equal(q[0].failed, s.c.tk.text.notAgent);
  assert.ok(q[0].failed);
});

test("deliver: not in agents(): refused, hc not even asked", async () => {
  const s = chatShowingT1({ live: false });
  await s.run();
  assert.deepEqual(s.calls, []);
  assert.equal(s.c.queues.get("t1")[0].failed, s.c.tk.text.notAgent);
});

test("deliver: words in the agent's box (its suggestion, a draft) don't hold the message", async () => {
  for (const name of ["claude-draft", "claude-draft-2lines"]) {
    const s = chatShowingT1({ scr: screen(name) });
    await s.run();
    assert.deepEqual(sends(s.calls), [["send", "t1", "--", "hi"]], name);
  }
});

test("deliver: a dialog in place of the agent's box: held first in line, not typed, not failed", async () => {
  for (const name of ["claude-switch-dialog"]) {
    const s = chatShowingT1({ scr: screen(name) });
    await s.run();
    assert.deepEqual(sends(s.calls), [], name);
    const q = s.c.queues.get("t1");
    assert.equal(q.length, 1);
    assert.equal(q[0].failed, undefined);
    assert.equal(q[0].sending, undefined);
    assert.equal(s.c.note?.text, s.c.tk.text.held);
  }
});

test("deliver: Send now skips the screen only while the agent works (Claude holds it); idle, it is read", async () => {
  const s = chatShowingT1({ scr: screen("claude-switch-dialog") });
  let task = null;
  const cx = { spawn: (fn) => { task = fn(cx); }, notify() {}, sleep: async () => {} };
  s.c.deliver(s.msg, cx, true);
  await task;
  assert.deepEqual(sends(s.calls), [], "idle with a dialog: held");
  state.agents = [{ address: "t1", status: "working" }];
  const w = chatShowingT1({ scr: screen("claude-switch-dialog") });
  state.agents = [{ address: "t1", status: "working" }];
  w.c.deliver(w.msg, cx, true);
  await task;
  assert.deepEqual(sends(w.calls), [["send", "t1", "--", "hi"]]);
});

test("deliver: Codex: no screen read, sent with an agent in front; a shell in front still refused", async () => {
  const s = chatShowingT1({ fg: ["codex"], scr: "not quiet" });
  s.msg.kind = "codex";
  await s.run();
  assert.equal(s.calls.filter((a) => a[0] === "read").length, 0);
  assert.deepEqual(sends(s.calls), [["send", "t1", "--", "hi"]]);
  const z = chatShowingT1({ fg: ["zsh"] });
  z.msg.kind = "codex";
  await z.run();
  assert.deepEqual(sends(z.calls), []);
  assert.equal(z.c.queues.get("t1")[0].failed, z.c.tk.text.notAgent);
});
