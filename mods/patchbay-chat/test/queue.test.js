import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, nextToSend, compose, takeRequest, sessionOfPath, refusal, SETTLE, sendArgs, onResult, goneCheck, GONE, enterOk, ENTER_GAP, fileLines, clean, gate, HOLD_MAX } from "../queue.js";
import { LATE } from "../restart.js";

const T0 = 1_800_000_000_000;

test("Enter: empty text and no files sends nothing; files alone are a message", () => {
  assert.equal(decide({ text: "", files: [], status: "idle", ready: true }), "none");
  assert.equal(decide({ text: "  \n ", files: [], status: "idle", ready: true }), "none");
  assert.equal(decide({ text: "", files: [{ path: "/a.png" }], status: "idle", ready: true }), "now");
});

test("Enter: while the agent works the message is queued; when it is free it goes now; not in agents() (no agent there), nothing goes and nothing waits", () => {
  assert.equal(decide({ text: "hi", files: [], status: "working", ready: true }), "queue");
  assert.equal(decide({ text: "hi", files: [], status: "idle", ready: true }), "now");
  assert.equal(decide({ text: "hi", files: [], status: "done", ready: true }), "now");
  assert.equal(decide({ text: "hi", files: [], status: null, ready: true }), "none");
  assert.equal(decide({ text: "hi", files: [], status: undefined, ready: true }), "none");
});

test("Enter: blocked (it needs the person in its terminal) sends nothing and queues nothing", () => {
  assert.equal(decide({ text: "hi", files: [], status: "blocked", ready: true }), "hold");
});

test("Enter: no conversation open yet: nothing", () => {
  assert.equal(decide({ text: "hi", files: [], status: "idle", ready: false }), "none");
});

test("the queue: a message held while working goes once the agent is free, oldest first", () => {
  const q = [{ id: "a", text: "one" }, { id: "b", text: "two" }];
  assert.equal(nextToSend(q, { status: "working", ready: true, sentAt: 0, now: T0 }), null);
  assert.equal(nextToSend(q, { status: "idle", ready: true, sentAt: 0, now: T0 }), q[0]);
  assert.equal(nextToSend(q, { status: "done", ready: true, sentAt: 0, now: T0 }), q[0]);
  assert.equal(nextToSend([], { status: "idle", ready: true, sentAt: 0, now: T0 }), null);
});

test("the queue: blocked never drains", () => {
  const q = [{ id: "a", text: "one" }];
  assert.equal(nextToSend(q, { status: "blocked", ready: true, sentAt: 0, now: T0 }), null);
});

test("the queue: right after a send it waits for the agent to start (no two at once)", () => {
  const q = [{ id: "a", text: "one" }];
  assert.equal(nextToSend(q, { status: "idle", ready: true, sentAt: T0, now: T0 + 500 }), null);
  assert.equal(nextToSend(q, { status: "idle", ready: true, sentAt: T0, now: T0 + SETTLE + 1 }), q[0]);
  assert.equal(nextToSend(q, { status: "idle", ready: false, sentAt: 0, now: T0 }), null);
});

test("what is typed reaches the agent as typed, files as paths after it", () => {
  assert.equal(compose("reply ok", []), "reply ok");
  assert.equal(compose("look\nat this", ["/x/a.png", "/x/b.txt"]), "look\nat this\n\n/x/a.png\n\n/x/b.txt");
  assert.equal(compose("", ["/x/a.png"]), "/x/a.png");
});

test("a send request: fresh (LATE at most), for this chat's agent, once; one for another agent is left for the copy that shows it", () => {
  const req = { addr: "t7", text: "reply ok", at: T0 };
  assert.deepEqual(takeRequest(req, 0, "t7", T0 + 100), { seen: T0, act: true });
  assert.deepEqual(takeRequest(req, T0, "t7", T0 + 100), { seen: T0, act: false }, "a replay of the same key, already seen, went again");
  assert.deepEqual(takeRequest(req, 0, "t7", T0 + LATE + 1), { seen: T0, act: false }, "a request older than LATE when this copy sees it was not dropped and marked seen");
  assert.deepEqual(takeRequest(req, 0, "t8", T0 + 100), { seen: 0, act: false }, "another agent's request was sent, or marked seen so the right copy could not");
  assert.deepEqual(takeRequest({ ...req, taken: true }, 0, "t7", T0 + 100), { seen: T0, act: false }, "a request taken by another copy went again");
  assert.deepEqual(takeRequest({ ...req, text: "  " }, 0, "t7", T0 + 100), { seen: T0, act: false }, "a request with empty words went");
  assert.deepEqual(takeRequest(null, 5, "t7", T0), { seen: 5, act: false });
  assert.deepEqual(takeRequest({ addr: "t7", text: "x" }, 5, "t7", T0), { seen: 5, act: false });
});

test("the session id from the log's path: Claude's file name, Codex's rollout id", () => {
  assert.equal(sessionOfPath("/Users/a/.claude/projects/-x/f98d7d06-1111-2222-3333-444455556666.jsonl"), "f98d7d06-1111-2222-3333-444455556666");
  assert.equal(sessionOfPath("/Users/a/.codex/sessions/2026/11/10/rollout-2026-11-10T12-00-00-01a1c595-aaaa-bbbb-cccc-ddddeeeeffff.jsonl"), "01a1c595-aaaa-bbbb-cccc-ddddeeeeffff");
  assert.equal(sessionOfPath(null), null);
  assert.equal(sessionOfPath(""), null);
});

test("hc's refusal: blocked is told apart from other failures", () => {
  assert.equal(refusal({ code: 1, stderr: JSON.stringify({ error: { kind: "blocked", message: "it is asking" } }) }).kind, "blocked");
  assert.equal(refusal({ code: 1, stderr: '... "kind":"blocked" ...' }).kind, "blocked");
  const other = refusal({ code: 1, stderr: "no terminal t9" });
  assert.equal(other.kind, null);
  assert.equal(other.message, "no terminal t9");
  assert.equal(refusal({ code: 1 }).message, "");
});

test("hc send: the words after --, so a leading dash is text, not an option", () => {
  assert.deepEqual(sendArgs("t7", "- item"), ["send", "t7", "--", "- item"]);
  assert.deepEqual(sendArgs("t7", "-h"), ["send", "t7", "--", "-h"]);
  assert.deepEqual(sendArgs("m1/t7", "reply ok"), ["send", "m1/t7", "--", "reply ok"]);
});

test("a send's result: ok leaves the queue, blocked goes first again, a failure stays as a failed row", () => {
  const a = { id: "a", text: "one", files: [{ path: "/x.png" }] }, b = { id: "b", text: "two", files: [] };
  const ok = { code: 0, stdout: "{}" };
  const blocked = { code: 1, stderr: JSON.stringify({ error: { kind: "blocked", message: "asking" } }) };
  const bad = { code: 1, stderr: "no terminal t9" };
  assert.deepEqual(onResult([a, b], a, ok), [b]);
  assert.deepEqual(onResult([b], a, ok), [b]);
  assert.deepEqual(onResult([b], a, blocked), [a, b]);
  const failed = onResult([b], a, bad);
  assert.equal(failed.length, 2);
  assert.equal(failed[0].id, "a");
  assert.equal(failed[0].failed, "no terminal t9");
  assert.deepEqual(failed[0].files, a.files);
  assert.equal(onResult([], a, { code: 1 })[0].failed, "?");
  assert.equal(nextToSend(failed, { status: "idle", ready: true, sentAt: 0, now: T0 }), b, "a failed row went by itself, or the next waiting one did not");
  assert.equal(nextToSend([{ ...b, sending: true }], { status: "idle", ready: true, sentAt: 0, now: T0 }), null, "a row on its way went again");
  assert.equal(nextToSend([{ ...failed[0], failed: null }], { status: "idle", ready: true, sentAt: 0, now: T0 }).id, "a", "a retried row (failed cleared) did not go again");
});

test("an agent missing from agents(): its queue is kept until it has been gone for GONE, as agents() can come back empty for a moment", () => {
  assert.deepEqual(goneCheck(null, true, T0), { goneAt: null, drop: false });
  assert.deepEqual(goneCheck(null, false, T0), { goneAt: T0, drop: false });
  assert.deepEqual(goneCheck(T0, false, T0 + GONE), { goneAt: T0, drop: false });
  assert.deepEqual(goneCheck(T0, false, T0 + GONE + 1), { goneAt: T0, drop: true });
  assert.deepEqual(goneCheck(T0, true, T0 + 5000), { goneAt: null, drop: false }, "an agent back after a momentary empty list was not forgotten as gone");
  assert.equal(GONE, 10000);
});

test("Enter: the submit and the key both fire; only the first within ENTER_GAP counts", () => {
  assert.equal(enterOk(0, T0), true);
  assert.equal(enterOk(T0, T0 + ENTER_GAP - 1), false);
  assert.equal(enterOk(T0, T0 + ENTER_GAP), true);
});

test("file:// lines: decoded ones become files; everything else stays as typed", () => {
  const v = "look:\nfile:///a/b%20c.png\n  file:///bad%E0%A4%A\nfile:///x.txt\n- keep me";
  const r = fileLines(v);
  assert.deepEqual(r.paths, ["/a/b c.png", "/x.txt"]);
  assert.equal(r.rest, "look:\n  file:///bad%E0%A4%A\n- keep me");
  assert.deepEqual(fileLines("no files here"), { paths: [], rest: "no files here" });
});

test("the words keep leading spaces; only trailing new lines go", () => {
  assert.equal(clean("  indented\n\n"), "  indented");
  assert.equal(clean("- item  \n"), "- item  ");
  assert.equal(clean("a\n\nb"), "a\n\nb");
});

test("sendBusy: anything waiting or on its way for the agent, or a send within SETTLE", async () => {
  const { sendBusy } = await import("../queue.js");
  assert.equal(sendBusy([], 0, 100000), false);
  assert.equal(sendBusy(null, 0, 100000), false);
  assert.equal(sendBusy([{ id: "m1" }], 0, 100000), true);
  assert.equal(sendBusy([{ id: "m1", sending: true }], 0, 100000), true);
  assert.equal(sendBusy([], 100000 - SETTLE + 1, 100000), true);
  assert.equal(sendBusy([], 100000 - SETTLE, 100000), false);
  assert.equal(sendBusy([{ id: "m1", failed: "no" }], 0, 100000), false, "a failed row, waiting for Retry or Remove, counted as on its way");
  assert.equal(sendBusy([{ id: "m1", failed: "no" }, { id: "m2" }], 0, 100000), true);
});

import { readFileSync } from "node:fs";
const screenOf = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const claude = ["claude", "--model", "opus"];

test("gate: an agent in front with its box empty: send", () => {
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: screenOf("claude-empty") }), "send");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: screenOf("claude-placeholder") }), "send");
});

test("gate: no agent in front (a shell, nothing known, not in agents()): refuse, never typed", () => {
  const quiet = screenOf("claude-empty");
  assert.equal(gate({ live: true, fgArgv: ["-zsh"], kind: "claude", screen: quiet }), "refuse");
  assert.equal(gate({ live: true, fgArgv: ["/bin/bash"], kind: "claude", screen: quiet }), "refuse");
  assert.equal(gate({ live: true, fgArgv: null, kind: "claude", screen: quiet }), "refuse");
  assert.equal(gate({ live: true, fgArgv: [], kind: "claude", screen: quiet }), "refuse");
  assert.equal(gate({ live: false, fgArgv: claude, kind: "claude", screen: quiet }), "refuse");
  assert.equal(gate({ live: true, fgArgv: ["zsh"], kind: "claude", screen: quiet, steer: true }), "refuse", "a shell in front was typed into when steering");
});

test("gate: a dialog is open or the screen is unread: hold (not when steering a working agent); words in the box go, as after a turn they are nearly always the agent's own suggestion, which the typed words replace", () => {
  for (const s of ["claude-draft", "claude-draft-2lines"]) {
    assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: screenOf(s) }), "send", s);
  }
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: screenOf("claude-switch-dialog") }), "hold");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: null }), "hold", "screen unread");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: screenOf("claude-switch-dialog"), steer: true }), "send");
});

test("a send's result: held goes first again, not failed; refused stays as a failed row with the reason", () => {
  const a = { id: "a", text: "one", files: [], sending: true }, b = { id: "b", text: "two", files: [] };
  assert.deepEqual(onResult([b, a], a, { held: true, at: 5 }), [{ id: "a", text: "one", files: [], heldSince: 5 }, b]);
  const r = onResult([b, a], a, { refused: "No agent" });
  assert.deepEqual(r, [{ id: "a", text: "one", files: [], failed: "No agent" }, b]);
});

test("gate: the screen hold is Claude's only; Codex, whose box is unverified (a misread would hold every message), keeps just the agents()/shell guard", () => {
  assert.equal(gate({ live: true, fgArgv: ["codex"], kind: "codex", screen: "anything at all" }), "send");
  assert.equal(gate({ live: true, fgArgv: ["codex"], kind: "codex", screen: null }), "send");
  assert.equal(gate({ live: true, fgArgv: ["zsh"], kind: "codex", screen: null }), "refuse");
  assert.equal(gate({ live: false, fgArgv: ["codex"], kind: "codex", screen: null }), "refuse");
});

test("a held message: since when kept; held HOLD_MAX or longer, a failed row with Retry, so nothing waits forever", () => {
  const a = { id: "a", text: "one", files: [], sending: true };
  const [h] = onResult([a], a, { held: true, at: 1000, why: "busy" });
  assert.equal(h.heldSince, 1000);
  assert.equal(h.failed, undefined);
  const [h2] = onResult([h], { ...h, sending: true }, { held: true, at: 1000 + HOLD_MAX - 1, why: "busy" });
  assert.equal(h2.heldSince, 1000);
  assert.equal(h2.failed, undefined);
  const [f] = onResult([h2], { ...h2, sending: true }, { held: true, at: 1000 + HOLD_MAX, why: "busy" });
  assert.equal(f.failed, "busy");
  assert.equal(f.heldSince, undefined, "Retry starts a new minute");
  assert.equal(HOLD_MAX, 60000);
});

test("the busy word background goes at once, like a free agent; working and blocked behave as before", () => {
  assert.equal(decide({ text: "hi", files: [], status: "background", ready: true }), "now");
  assert.equal(decide({ text: "hi", files: [], status: "free", ready: true }), "now");
  assert.equal(decide({ text: "hi", files: [], status: "working", ready: true }), "queue");
  assert.equal(decide({ text: "hi", files: [], status: "blocked", ready: true }), "hold");
  assert.equal(decide({ text: "hi", files: [], status: null, ready: true }), "none");
  const q = [{ id: "a", text: "x", files: [] }];
  assert.equal(nextToSend(q, { status: "background", ready: true, sentAt: 0, now: T0 }), q[0]);
  assert.equal(nextToSend(q, { status: "working", ready: true, sentAt: 0, now: T0 }), null);
  assert.equal(nextToSend(q, { status: "blocked", ready: true, sentAt: 0, now: T0 }), null);
});

test("a stopped message (Stop took it back) is never sent by itself and does not keep a restart waiting", async () => {
  const { sendBusy } = await import("../queue.js");
  const m = { id: "s", text: "fix it", files: [], stopped: true }, b = { id: "b", text: "later", files: [] };
  assert.equal(nextToSend([m], { status: "idle", ready: true, sentAt: 0, now: T0 }), null);
  assert.equal(nextToSend([m, b], { status: "idle", ready: true, sentAt: 0, now: T0 }), b);
  assert.equal(sendBusy([m], 0, T0), false);
  assert.equal(sendBusy([m, b], 0, T0), true);
});

test("onResult: a refusal in doubt is a failed row marked doubt, which the queue never sends by itself", () => {
  const a = { id: "a", text: "x", files: [], sending: true };
  const out = onResult([a], a, { refused: "maybe", doubt: true });
  assert.deepEqual(out, [{ id: "a", text: "x", files: [], failed: "maybe", doubt: true }]);
  assert.equal(nextToSend(out, { status: "idle", ready: true, sentAt: 0, now: 1e9 }), null);
  assert.deepEqual(onResult([a], a, { refused: "no agent" }), [{ id: "a", text: "x", files: [], failed: "no agent" }]);
});

test("gate after a Stop (marked): held until the agent's box shows empty, Send now too, as words there may be the stopped message come back and a send would type after them; no readable box: as before", () => {
  const empty = screenOf("claude-empty"), back = screenOf("claude-interrupted"), draft = screenOf("claude-draft");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: back, marked: true }), "hold");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: draft, marked: true }), "hold");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: null, marked: true }), "hold");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: back, marked: true, steer: true }), "hold");
  assert.equal(gate({ live: true, fgArgv: claude, kind: "claude", screen: empty, marked: true }), "send");
  assert.equal(gate({ live: true, fgArgv: ["zsh"], kind: "claude", screen: empty, marked: true }), "refuse");
  assert.equal(gate({ live: true, fgArgv: ["codex"], kind: "codex", screen: null, marked: true }), "send");
});
