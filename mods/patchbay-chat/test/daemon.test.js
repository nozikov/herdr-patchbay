import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { state } from "./stubs/ui.mjs";
import { adapterFor } from "../agents/index.js";
import { newAnswer, withPick } from "../questions.js";
import { nextToSend } from "../queue.js";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { answering } = await import("../chat/shared.js");
const { wordsOf } = await import("../chat/daemon.js");
const { answerKey } = await import("../chat/answer.js");
const { pickOption } = await import("../ui/question-form.js");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const THREAD = "01a1de87-ff4a-7700-93e1-07827b579d34";
const LOG_PATH = `/Users/me/.codex/sessions/2026/11/15/rollout-2026-11-15T12-26-57-${THREAD}.jsonl`;
const HASH = "ab".repeat(32);
const PENDING = Object.freeze({ id: 0, item: "exec-41b07572", thread: THREAD, kind: "command", command: "/bin/zsh -lc 'curl -sI https://example.com | head -1'",
  cwd: "/Users/me/play", reason: "May I run this command?", hash: HASH, choices: ["accept", "cancel"] });
const dmn = adapterFor("codex").daemon;
const EXPLICITLY_ON = Object.freeze({ ...dmn, turns: true, approvals: true });
const GO = "{\"stage\":\"go\"}\n";
const line = (o) => `${GO}${JSON.stringify(o)}\n`;

test("the daemon is a capability of the agent that has one, both switches on after live verification; Claude has none", () => {
  assert.equal(adapterFor("claude").daemon, null);
  for (const k of ["file", "threadOf", "args", "parse", "ask"]) assert.ok(dmn[k], k);
  assert.equal(dmn.turns, true);
  assert.equal(dmn.approvals, true);
});

test("threadOf: the uuid in the rollout's name, nothing for any other name", () => {
  assert.equal(dmn.threadOf(LOG_PATH), THREAD);
  for (const p of [null, "", "/x/rollout-2026.jsonl", `/x/${THREAD}.jsonl`, `/x/rollout-1-${THREAD}.json`, `/x/rollout-1-${THREAD.toUpperCase()}x.jsonl`]) assert.equal(dmn.threadOf(p), null, p);
});

test("args: one action's arguments, the words as one base64 argument of at most 100 KiB (exec has no stdin, and an argument's limit is 128 KiB); anything off gives none", () => {
  assert.deepEqual(dmn.args("status", { thread: THREAD }), ["status", THREAD]);
  const t = dmn.args("turn", { thread: THREAD, text: "Привет" });
  assert.equal(Buffer.from(t[2], "base64").toString("utf8"), "Привет");
  assert.deepEqual(dmn.args("answer", { thread: THREAD, request: 0, item: "exec-1", choice: "cancel", hash: HASH }), ["answer", THREAD, "0", "exec-1", "cancel", HASH]);
  assert.equal(dmn.args("turn", { thread: THREAD, text: "x".repeat(80 * 1024) }), null);
  assert.equal(dmn.args("turn", { thread: THREAD, text: "x".repeat(75 * 1024) })[2].length, 100 * 1024);
  assert.equal(dmn.args("status", { thread: "../x" }), null);
  assert.equal(dmn.args("answer", { thread: THREAD, request: 0, item: "exec-1", choice: "acceptForSession", hash: HASH }), null);
  assert.equal(dmn.args("steer", { thread: THREAD }), null);
});

test("parse: the go line, then one JSON line; without the go line the helper never ran (nothing sent); a result that proves nothing is doubt, not nothing sent", () => {
  assert.deepEqual(dmn.parse(line({ ok: true, open: true, pending: PENDING }), 0), { ok: true, open: true, pending: PENDING, sent: null });
  assert.deepEqual(dmn.parse(line({ ok: true, open: false, pending: null }), 0), { ok: true, open: false, pending: null, sent: null });
  assert.deepEqual(dmn.parse(line({ ok: true, sent: true }), 0), { ok: true, open: false, pending: null, sent: true });
  assert.deepEqual(dmn.parse(line({ ok: false, why: "busy", sent: false }), 0), { ok: false, why: "busy", sent: false });
  const neverRan = { noOutput: ["", 0], stubPython3: ["", 1], sshFailed: ["", 255], tracebackBeforeTheGoLine: ["Traceback (most recent call last):\n  File x", 1],
    noPython3: ["", 127], resultWithoutTheGoLine: [JSON.stringify({ ok: true }), 0] };
  for (const [why, [out, code]] of Object.entries(neverRan)) {
    assert.deepEqual(dmn.parse(out, code), { ok: false, why: "norun", sent: false }, why);
  }
  const ranButTheResultProvesNothing = [[GO, 0], [`banner\n${GO}`, 0], [`${GO}[1]`, 0], [`${GO}{"ok":"yes"}`, 0], [line({ ok: true, sent: true }), 1], [line({ ok: true, sent: true }), null], [line({ ok: true, sent: true }), undefined]];
  for (const [out, code] of ranButTheResultProvesNothing) {
    const r = dmn.parse(out, code);
    assert.equal(r.ok, false, `${out}|${code}`);
    assert.equal(r.sent, null, `doubt, not "nothing sent": ${out}|${code}`);
  }
});

test("parse: a shell's banner before the go line is not \"never ran\": the result is the last JSON line with ok after it; lines before the go line never count, a stray line after the result does not hide it, a banner only never ran", () => {
  const banner = "Last login: Mon\nwelcome to the box\n";
  assert.deepEqual(dmn.parse(`${banner}${line({ ok: true, sent: true })}`, 0), { ok: true, open: false, pending: null, sent: true });
  assert.deepEqual(dmn.parse(`${banner}${line({ ok: false, why: "timeout", sent: true })}`, 0), { ok: false, why: "timeout", sent: true });
  assert.equal(dmn.parse(`{"ok":true,"sent":false}\n${GO}`, 0).sent, null);
  assert.deepEqual(dmn.parse(`${GO}${JSON.stringify({ ok: true, sent: true })}\nlogout\n`, 0), { ok: true, open: false, pending: null, sent: true });
  assert.deepEqual(dmn.parse(banner, 0), { ok: false, why: "norun", sent: false });
});

test("parse: a pending request is checked field by field; a choice beyond accept and cancel drops it", () => {
  const pend = (over) => dmn.parse(line({ ok: true, open: true, pending: { ...PENDING, ...over } }), 0).pending;
  assert.equal(pend({ choices: ["accept", "acceptForSession"] }), null);
  assert.equal(pend({ choices: [] }), null);
  assert.equal(pend({ command: "x".repeat(2001) }), null);
  assert.equal(pend({ reason: "r".repeat(301) }), null);
  assert.equal(pend({ cwd: 3 }), null);
  assert.equal(pend({ hash: "x" }), null);
  assert.equal(pend({ thread: "x" }), null);
  assert.equal(pend({ kind: "patch" }), null);
  assert.deepEqual(pend({ choices: ["cancel"] }).choices, ["cancel"]);
  assert.equal(pend({ reason: "" }).reason, "");
});

test("fromRequest: one question, the command and its folder in a mono block, the reason under it, accept then cancel; its id from the item and the hash (the JSON-RPC id repeats: 0 again for the next)", () => {
  const words = { accept: "Yes", cancel: "No", header: "via" };
  const ask = dmn.ask(PENDING, words);
  assert.equal(ask.kind, "ask");
  assert.equal(ask.questions.length, 1);
  const q = ask.questions[0];
  assert.deepEqual([q.text, q.header, q.multi, q.code, q.detail], [PENDING.command, "via", false, [PENDING.command, PENDING.cwd], [PENDING.reason]]);
  assert.deepEqual(q.options.map((o) => [o.label, o.choice]), [["Yes", "accept"], ["No", "cancel"]]);
  assert.deepEqual(ask.daemon, { thread: THREAD, request: 0, item: PENDING.item, hash: HASH, choices: ["accept", "cancel"] });
  assert.ok(ask.id.includes(PENDING.item), "the id follows the item, not the JSON-RPC id that repeats");
  const next = dmn.ask({ ...PENDING, item: "exec-2", hash: "f".repeat(64) }, words);
  assert.equal(next.daemon.request, ask.daemon.request);
  assert.notEqual(next.id, ask.id);
  assert.deepEqual(dmn.ask({ ...PENDING, reason: "" }, words).questions[0].detail, []);
  assert.deepEqual(dmn.ask({ ...PENDING, choices: ["cancel"] }, words).questions[0].options.map((o) => o.label), ["No"]);
  assert.equal(dmn.ask({ ...PENDING, choices: ["acceptForSession"] }, words), null);
  assert.equal(dmn.ask({ ...PENDING, choices: [] }, words), null);
});

test("wordsOf: an approval's two choices are Allow and Deny, in the published words", () => {
  const T = uiOf(null).text;
  assert.deepEqual(wordsOf(T), { accept: "Allow", cancel: "Deny", header: T.viaDaemon });
  assert.deepEqual(wordsOf({ ...T, allow: "Разрешить", deny: "Отклонить" }), { accept: "Разрешить", cancel: "Отклонить", header: T.viaDaemon });
});

function codexChat(execAnswers, over = {}) {
  const calls = [];
  state.exec = async (cmd, args, opts) => { calls.push({ cmd, args, opts }); return typeof execAnswers === "function" ? execAnswers(args, opts) : execAnswers; };
  state.agents = [{ address: "t1", status: "idle" }];
  const hcCalls = [];
  state.hc = async (args) => {
    hcCalls.push(args);
    if (args[0] === "get") return { code: 0, stdout: JSON.stringify({ state: "live", foreground: { argv: ["codex"] } }) };
    return { code: 0, stdout: "› Ask Codex to do anything\n" };
  };
  const c = Object.create(Chat.prototype);
  let value = "";
  const box = { value: () => value, set_value(v) { value = v; }, set_rows() {}, focus() {} };
  Object.assign(c, { tk: uiOf(null), addr: "t1", machine: `m${Math.random()}`, kind: "codex", phase: "ready", tail: { path: LOG_PATH }, queues: new Map(),
    sentAt: new Map(), note: null, ans: null, conv: { items: [] }, box, files: [], daemonOf: () => EXPLICITLY_ON, ...over });
  c.daemonScript = async () => "SCRIPT";
  return { c, calls, hcCalls };
}
const msgOf = (over = {}) => ({ id: "m1", addr: "t1", machine: null, kind: "codex", text: "hi", files: [], ...over });
const ok = (o) => ({ code: 0, stdout: line(o), stderr: "" });
const cx = () => { const out = { spawned: [] }; out.notify = () => {}; out.spawn = (fn) => { out.spawned.push(fn(out)); }; out.sleep = async () => {}; out.stop_propagation = () => {}; return out; };
const settle = async (x) => { await Promise.all(x.spawned); };

test("both switches explicitly off: no helper process ever starts, Codex is typed into as before", async () => {
  const s = codexChat(ok({ ok: true, open: true, pending: PENDING }), { daemonOf: () => ({ ...dmn, turns: false, approvals: false }) });
  s.c.status = () => "blocked";
  assert.equal(await s.c.daemonSend(msgOf()), null);
  const x = cx();
  s.c.answerTick(x); await settle(x);
  s.c.dAt = 0; s.c.answerTick(x); await settle(x);
  s.c.status = () => "idle";
  s.c.deliver(msgOf(), x); await settle(x);
  assert.equal(s.calls.length, 0);
  assert.deepEqual(s.hcCalls.filter((a) => a[0] === "send"), [["send", "t1", "--", "hi"]]);
  assert.equal(s.c.dask ?? null, null);
});

test("daemonSend: a turn through the helper, one process, python3 -I -c with the words as base64", async () => {
  const { c, calls } = codexChat(ok({ ok: true, sent: true }));
  assert.deepEqual(await c.daemonSend(msgOf()), { code: 0 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, "python3");
  assert.deepEqual(calls[0].args.slice(0, 5), ["-I", "-c", "SCRIPT", "turn", THREAD]);
  assert.equal(Buffer.from(calls[0].args[5], "base64").toString(), "hi");
  assert.equal(calls[0].opts.on, c.machine);
  assert.ok(calls[0].opts.timeout > 5000);
});

test("daemonSend: not handled (typed as today) for a slash command, a shell line, files, turns off, another agent, not open", async () => {
  const cases = [
    [msgOf({ text: "/model" })], [msgOf({ text: "!ls" })], [msgOf({ files: [{ name: "a.png" }] })],
    [msgOf({ kind: "claude" }), { kind: "claude", daemonOf: Chat.prototype.daemonOf }], [msgOf(), { daemonOf: () => ({ ...EXPLICITLY_ON, turns: false }) }],
    [msgOf({ addr: "t2" })], [msgOf(), { side: true }], [msgOf(), { tail: { path: "/x/y.jsonl" } }],
  ];
  for (const [m, over] of cases) {
    const { c, calls } = codexChat(ok({ ok: true, sent: true }), over);
    assert.equal(await c.daemonSend(m), null, JSON.stringify(m));
    assert.equal(calls.length, 0, "the helper is not even started");
  }
  for (const r of [ok({ ok: false, why: "closed", sent: false }), ok({ ok: false, why: "busy", sent: false })]) {
    const { c } = codexChat(r);
    assert.equal(await c.daemonSend(msgOf()), null);
  }
});

test("a helper that never ran (no python3, a stub, ssh failing): typed as today, and not started again on that machine", async () => {
  for (const r of [{ code: 127, stdout: "", stderr: "" }, { code: 1, stdout: "", stderr: "xcode-select: note" }, { code: 255, stdout: "", stderr: "" }]) {
    const { c, calls } = codexChat(r);
    assert.equal(await c.daemonSend(msgOf()), null);
    assert.equal(await c.daemonSend(msgOf()), null);
    assert.equal(calls.length, 1, "remembered for the session");
    const other = codexChat(ok({ ok: true, sent: true }));
    assert.deepEqual(await other.c.daemonSend(msgOf()), { code: 0 }, "another machine still goes");
  }
});

test("daemonSend: a banner before the go line and a sent turn: never typed again (done, or a doubt row), never sent:false", async () => {
  const banner = "motd: be nice\n";
  let s = codexChat({ code: 0, stdout: `${banner}${line({ ok: true, sent: true })}` });
  assert.deepEqual(await s.c.daemonSend(msgOf()), { code: 0 });
  s = codexChat({ code: 0, stdout: `${banner}${line({ ok: false, why: "timeout", sent: true })}` });
  assert.deepEqual(await s.c.daemonSend(msgOf()), { refused: s.c.tk.text.viaDaemon, doubt: true });
  s = codexChat({ code: 0, stdout: `${banner}${GO}` });
  assert.deepEqual(await s.c.daemonSend(msgOf()), { refused: s.c.tk.text.viaDaemon, doubt: true }, "go but no result: a doubt");
  s = codexChat({ code: 0, stdout: banner });
  assert.equal(await s.c.daemonSend(msgOf()), null, "a banner only: never ran, typed as today");
});

test("a helper that never ran is tried again on that machine after 10 minutes", async () => {
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const { c, calls } = codexChat({ code: 127, stdout: "", stderr: "" });
    await c.daemonSend(msgOf());
    now += 9 * 60 * 1000;
    await c.daemonSend(msgOf());
    assert.equal(calls.length, 1, "within 10 minutes: not started");
    now += 2 * 60 * 1000;
    await c.daemonSend(msgOf());
    assert.equal(calls.length, 2, "after 10 minutes: tried again");
  } finally { Date.now = real; }
});

test("daemonSend: sent but not confirmed, an output that proves nothing, or exec failing after it ran: a doubt row, never typed again", async () => {
  const rejected = () => { throw new Error("timed out"); };
  for (const r of [ok({ ok: false, why: "timeout", sent: true }), { code: 0, stdout: GO, stderr: "" }, { code: -9, stdout: GO, stderr: "" }, { code: null, stdout: line({ ok: true, sent: true }) }, rejected]) {
    const { c } = codexChat(r);
    assert.deepEqual(await c.daemonSend(msgOf()), { refused: c.tk.text.viaDaemon, doubt: true });
  }
});

test("deliver: sent:false falls back to typing; a doubt is a row without Retry that the queue never sends", async () => {
  let s = codexChat(ok({ ok: false, why: "busy", sent: false }));
  let x = cx();
  s.c.deliver(msgOf(), x); await settle(x);
  assert.deepEqual(s.hcCalls.filter((a) => a[0] === "send"), [["send", "t1", "--", "hi"]]);
  assert.deepEqual(s.c.queues.get("t1"), []);
  s = codexChat(ok({ ok: false, why: "timeout", sent: true }));
  x = cx();
  s.c.deliver(msgOf(), x); await settle(x);
  assert.deepEqual(s.hcCalls.filter((a) => a[0] === "send"), []);
  const q = s.c.queues.get("t1");
  assert.equal(q.length, 1);
  assert.equal(q[0].failed, s.c.tk.text.viaDaemon);
  assert.equal(q[0].doubt, true);
  assert.equal(s.calls.length, 1);
  s.c.retry(q[0]);
  assert.equal(s.c.queues.get("t1")[0].doubt, true, "Retry does not take a doubt");
  assert.equal(nextToSend(s.c.queues.get("t1"), { status: "idle", ready: true, sentAt: 0, now: Date.now() }), null);
  s = codexChat(ok({ ok: true, sent: true }));
  x = cx();
  s.c.deliver(msgOf(), x); await settle(x);
  assert.deepEqual(s.hcCalls, []);
  assert.deepEqual(s.c.queues.get("t1"), []);
});

test("daemonTick: only with approvals on, only while blocked, at most every 5 s, never while an act runs or in the side copy", async () => {
  const { c, calls } = codexChat(ok({ ok: true, open: true, pending: PENDING }));
  let st = "working";
  c.status = () => st;
  const x = cx();
  c.answerTick(x); await settle(x);
  assert.equal(calls.length, 0, "not blocked: no process");
  st = "blocked";
  c.answerTick(x); await settle(x);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args.slice(3), ["status", THREAD]);
  assert.equal(c.ans.id, c.dask.id);
  assert.equal(c.dask.questions[0].text, PENDING.command);
  c.dAt = Date.now() - 3000;
  c.answerTick(x); await settle(x);
  assert.equal(calls.length, 1, "within 5 s: no second process");
  c.dAt = Date.now() - 5001;
  c.answerTick(x); await settle(x);
  assert.equal(calls.length, 2);
  c.dAt = 0; c.ansBusy = true;
  c.answerTick(x); await settle(x);
  assert.equal(calls.length, 2, "an act runs: no process");
  c.ansBusy = false;
  st = "idle";
  c.answerTick(x); await settle(x);
  assert.equal(c.dask, null);
  assert.equal(c.ans, null);
  for (const over of [{ side: true }, { daemonOf: () => ({ ...EXPLICITLY_ON, approvals: false }) }]) {
    const o = codexChat(ok({ ok: true, open: true, pending: PENDING }), over);
    o.c.status = () => "blocked";
    o.c.answerTick(x); await settle(x);
    assert.equal(o.calls.length, 0);
  }
});

async function formOpenAfterOneStatus(answer) {
  const s = codexChat(answer);
  s.c.status = () => "blocked";
  const x = cx();
  s.c.answerTick(x); await settle(x);
  return { ...s, x };
}
const answers = (calls) => calls.filter((k) => k.args[3] === "answer");
const key = (k) => ({ key: k, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } });

test("approving takes two clicks: a click on an option only chooses it, Submit answers; no digit or Enter shortcut", async () => {
  const { c, calls, hcCalls, x } = await formOpenAfterOneStatus((args) => (args[3] === "status" ? ok({ ok: true, open: true, pending: PENDING }) : ok({ ok: true, sent: true })));
  const id = c.dask.id;
  for (const k of ["1", "enter"]) {
    assert.equal(answerKey(c, { list: [] }, key(k), x), false, `${k} is the composer's`);
  }
  assert.deepEqual(c.ans.picks, [[]]);
  pickOption(c, c.dask, 0, x); await settle(x);
  assert.deepEqual(c.ans.picks, [[0]]);
  c.answerAct({ type: "pick", index: 0 }, x); await settle(x);
  assert.equal(answers(calls).length, 0, "a pick never answers");
  c.answerAct({ type: "submit" }, x); await settle(x);
  assert.deepEqual(calls.map((k) => k.args[3]), ["status", "status", "answer"]);
  assert.deepEqual(calls[2].args.slice(3), ["answer", THREAD, "0", PENDING.item, "accept", HASH]);
  assert.deepEqual(hcCalls, [], "no keys, no read");
  assert.equal(c.ans, null);
  assert.equal(c.ansOff, id, "the form does not come back for it");
  assert.equal(c.dask, null);
  assert.equal(answering.has("t1"), false);
  assert.equal(c.ansBusy, false);
});

test("the daemon's ask: no choice, a changed request or a refused answer sends nothing more and gives the terminal", async () => {
  let n = 0;
  let s = await formOpenAfterOneStatus((args) => (args[3] === "status" ? ok({ ok: true, open: true, pending: n++ ? { ...PENDING, hash: "cd".repeat(32) } : PENDING }) : ok({ ok: true, sent: true })));
  s.c.answerAct({ type: "submit" }, s.x); await settle(s.x);
  assert.equal(answers(s.calls).length, 0, "nothing chosen: no answer");
  s.c.ans = withPick(s.c.ans ?? newAnswer(s.c.dask), 0, 1);
  s.c.answerAct({ type: "submit" }, s.x); await settle(s.x);
  assert.equal(answers(s.calls).length, 0, "the request changed between the form and the click");
  assert.equal(s.c.ansNote.text, s.c.tk.text.answerLost);
  s = await formOpenAfterOneStatus((args) => (args[3] === "status" ? ok({ ok: true, open: true, pending: PENDING }) : ok({ ok: false, why: "changed", sent: false })));
  s.c.ans = withPick(s.c.ans, 0, 1);
  s.c.answerAct({ type: "submit" }, s.x); await settle(s.x);
  assert.deepEqual(s.calls.at(-1).args.slice(7), ["cancel", HASH]);
  assert.equal(s.c.ansNote.text, s.c.tk.text.answerLost);
  assert.deepEqual(s.hcCalls, []);
});

test("daemon-selftest.py: every test_ function it defines runs, the helper's exchange replayed against a fake socket (no real daemon), leaving no __pycache__ beside the helper", (t) => {
  if (spawnSync("sh", ["-c", "command -v python3"]).status !== 0) { t.skip("python3 is missing: the helper's self-test is not run"); return; }
  const pycache = here("../agents/codex/__pycache__");
  assert.equal(existsSync(pycache), false, "a stale __pycache__ is already beside the helper");
  const home = mkdtempSync(join(tmpdir(), "pb-daemon-"));
  try {
    const r = spawnSync("python3", ["-I", here("./daemon-selftest.py"), here("../agents/codex/daemon.py"), here("./fixtures/codex-daemon")],
      { encoding: "utf8", env: { ...process.env, HOME: home, CODEX_HOME: join(home, "codex") } });
    assert.equal(r.status, 0, r.stderr);
    const defined = readFileSync(here("./daemon-selftest.py"), "utf8").match(/^def test_/gm).length;
    assert.equal(r.stdout.trim(), `ok ${defined}`, "the self-test did not run every test_ function it defines");
    assert.equal(existsSync(pycache), false, "the self-test left a __pycache__ beside the helper");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("the helper's process may run 15 s, well past the helper's own deadline, so the helper always prints its line", async () => {
  const { c, calls } = codexChat(ok({ ok: true, sent: true }));
  await c.daemonSend(msgOf());
  const deadlineS = Number(/^DEADLINE_S\b[^=\n]*=\s*([\d.]+)/m.exec(readFileSync(here("../agents/codex/daemon.py"), "utf8"))[1]);
  assert.equal(calls[0].opts.timeout, 15000);
  assert.ok(calls[0].opts.timeout >= 2 * deadlineS * 1000, `${deadlineS} s`);
});

test("daemonScript: the helper's text is read once from the installed mod; unreadable, nothing goes through it", async () => {
  const home = mkdtempSync(join(tmpdir(), "pb-daemon-home-"));
  state.appHome = home;
  try {
    const { c, calls } = codexChat(ok({ ok: true, sent: true }), { daemonOf: () => ({ ...EXPLICITLY_ON, file: "agents/codex/test-helper.py" }) });
    delete c.daemonScript;
    assert.equal(await c.daemonSend(msgOf()), null, "no helper file: typed as today");
    assert.equal(calls.length, 0);
    mkdirSync(join(home, "mods/patchbay-chat/agents/codex"), { recursive: true });
    writeFileSync(join(home, "mods/patchbay-chat/agents/codex/test-helper.py"), "FIRST");
    assert.deepEqual(await c.daemonSend(msgOf()), { code: 0 });
    writeFileSync(join(home, "mods/patchbay-chat/agents/codex/test-helper.py"), "SECOND");
    await c.daemonSend(msgOf());
    assert.deepEqual(calls.map((k) => k.args[2]), ["FIRST", "FIRST"]);
  } finally { state.appHome = null; rmSync(home, { recursive: true, force: true }); }
});

test("daemonTick: a status that throws is dropped, and the next tick looks again", async () => {
  let asked = 0;
  const ask = (...a) => { if (!asked++) throw new Error("odd request"); return EXPLICITLY_ON.ask(...a); };
  const { c, calls } = codexChat(ok({ ok: true, open: true, pending: PENDING }), { daemonOf: () => ({ ...EXPLICITLY_ON, ask }) });
  c.status = () => "blocked";
  const x = cx();
  c.answerTick(x); await settle(x);
  assert.equal(c.dReading, false);
  assert.equal(c.dask ?? null, null);
  c.dAt = 0;
  c.answerTick(x); await settle(x);
  assert.equal(calls.length, 2);
  assert.equal(c.dask.questions[0].text, PENDING.command);
});

test("daemonTick: no status while any copy presses an answer into that terminal", async () => {
  const { c, calls } = codexChat(ok({ ok: true, open: true, pending: PENDING }));
  c.status = () => "blocked";
  answering.add("t1");
  try {
    const x = cx();
    c.answerTick(x); await settle(x);
    assert.equal(calls.length, 0);
  } finally { answering.delete("t1"); }
});

test("the daemon's ask: an own answer is never a choice, so Submit sends nothing and gives the terminal", async () => {
  const s = await formOpenAfterOneStatus((args) => (args[3] === "status" ? ok({ ok: true, open: true, pending: PENDING }) : ok({ ok: true, sent: true })));
  s.c.ans = { ...withPick(s.c.ans, 0, 0), own: [true], other: ["run it twice"] };
  s.c.answerAct({ type: "submit" }, s.x); await settle(s.x);
  assert.equal(answers(s.calls).length, 0);
  assert.equal(s.c.ansNote.text, s.c.tk.text.needsYou);
});
