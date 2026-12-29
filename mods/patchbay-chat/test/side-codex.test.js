import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { adapterFor } = await import("../agents/index.js");
const { BINDINGS } = await import("../binding.js");
const { SIDE_SENT, SIDE_ACTS } = await import("../chat/shared.js");

const PARENT = "019a0000-0000-7000-8000-000000000001";
const FORK = "019a0000-0000-7000-8000-000000000002";
const START = Date.parse("2026-11-16T10:00:00Z");
const codex = adapterFor("codex");
const rollout = (id) => `/s/2026/11/16/rollout-2026-11-16T10-00-00-${id}.jsonl`;

beforeEach(() => {
  Object.assign(state, { agents: [], terminals: [], shared: {}, focused: null, layout: null, sets: [], runs: [], hc: null, exec: null, props: null });
});

function forkRecords() {
  let off = 0;
  return readFileSync(new URL("./fixtures/codex-fork.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean).map((data) => {
    const r = { kind: "line", off, data };
    off += data.length + 1;
    return r;
  });
}

function sideChat(branch) {
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), side: true, kind: "codex", branch, branchTab: "tA", sideCut: null, sideFirst: null, addr: branch?.addr ?? null });
  return c;
}

const lineOf = (r) => JSON.parse(r.data);
const typedPrompt = (r) => lineOf(r).payload?.content?.[0]?.text;

test("a Codex fork's log is all the branch's own: before the first send nothing is cut", () => {
  const recs = forkRecords();
  const c = sideChat({ id: "r1", addr: "t51", conv: null, parent: PARENT, startedAt: START, resumed: false });
  assert.deepEqual(c.slate(recs), recs);
});

test("after the first send a Codex branch shows from its first prompt: the startup records go, the prompt and the answer stay", () => {
  const recs = forkRecords();
  state.shared = { [SIDE_SENT]: { r1: START + 4000 } };
  const c = sideChat({ id: "r1", addr: "t51", conv: null, parent: PARENT, startedAt: START, resumed: false });
  const shown = c.slate(recs);
  assert.equal(typedPrompt(shown[0]), "Why is the list empty?");
  assert.ok(shown.some((r) => lineOf(r).payload?.role === "assistant"));
  assert.equal(shown.some((r) => /environment_context/.test(r.data)), false);
});

test("a reopened Codex branch shows what was said in it before, cut at its record's cutAt", () => {
  const recs = forkRecords();
  const c = sideChat({ id: "r1", addr: "t51", conv: FORK, parent: PARENT, startedAt: START + 4000, resumed: true });
  assert.equal(typedPrompt(c.slate(recs)[0]), "Why is the list empty?");
});

test("Codex's prompt test: the person's typed message only, never the injected context or the event copy", () => {
  const recs = forkRecords().map(lineOf);
  assert.deepEqual(recs.map((l) => codex.isPrompt(l)), [false, false, false, false, true, false, false, false]);
  assert.equal(codex.side, true);
});

function codexHome() {
  const dir = mkdtempSync(join(tmpdir(), "pb-codex-fork-"));
  const db = join(dir, "state_5.sqlite");
  const rows = [];
  const add = (id, { from = PARENT, cwd = "/repo", at = START + 1000, line = at } = {}) => {
    const path = join(dir, `rollout-x-${id}.jsonl`);
    const meta = { id, cwd, timestamp: new Date(at).toISOString(), ...(from ? { forked_from_id: from } : {}) };
    writeFileSync(path, `${JSON.stringify({ timestamp: new Date(line).toISOString(), type: "session_meta", payload: meta })}\n`);
    rows.push([id, path, cwd, Math.floor(at / 1000), at]);
    return path;
  };
  const save = () => {
    const script = "import json,sqlite3,sys; d=sqlite3.connect(sys.argv[1]); "
      + "d.execute('CREATE TABLE IF NOT EXISTS threads (id, rollout_path, cwd, archived, created_at, created_at_ms)'); d.execute('DELETE FROM threads'); "
      + "d.executemany('INSERT INTO threads VALUES (?, ?, ?, 0, ?, ?)', json.loads(sys.argv[2])); d.commit()";
    const r = spawnSync("python3", ["-I", "-c", script, db, JSON.stringify(rows)], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  const runWith = (python) => async (cmd, args) =>
    ({ stdout: spawnSync(cmd === "python3" ? python : cmd, args, { encoding: "utf8", env: { ...process.env, CODEX_HOME: dir } }).stdout });
  return { dir, add, save, run: runWith("python3"), runWith };
}

test("forkOf: the conversation forked from the parent after the branch started, in its folder", async () => {
  const h = codexHome();
  try {
    h.add("019a-old", { at: START - 60000 });
    h.add("019a-same-second-before", { at: START - 300 });
    const mine = h.add("019a-mine", { at: START + 1500 });
    h.add("019a-later", { at: START + 9000 });
    h.add("019a-other-parent", { from: "019a-someone-else", at: START + 1000 });
    h.add("019a-other-folder", { cwd: "/elsewhere", at: START + 1000 });
    h.add("019a-not-a-fork", { from: null, at: START + 1000 });
    h.save();
    assert.equal(await codex.forkOf(PARENT, START, "/repo", h.run), mine);
    assert.equal(await codex.forkOf(PARENT, START + 10000, "/repo", h.run), "");
    assert.equal(await codex.forkOf("019a-nobody", START, "/repo", h.run), "");
    assert.equal(await codex.forkOf("' OR 1=1 --", START, "/repo", h.run), "");
  } finally { rmSync(h.dir, { recursive: true, force: true }); }
});

test("forkOf goes by the fork's creation time: an older fork whose first line was written after the start is not this branch's", async () => {
  const h = codexHome();
  try {
    h.add("019a-a", { at: START - 300, line: START + 500 });
    h.save();
    assert.equal(await codex.forkOf(PARENT, START, "/repo", h.run), "");
    const b = h.add("019a-b", { at: START + 200, line: START + 210 });
    h.save();
    assert.equal(await codex.forkOf(PARENT, START, "/repo", h.run), b);
  } finally { rmSync(h.dir, { recursive: true, force: true }); }
});

const OLD_PYTHON = "/usr/bin/python3";

test("forkOf works on the system Python of macOS, which cannot read a Z timestamp with fromisoformat", async (t) => {
  if (!existsSync(OLD_PYTHON)) { t.skip("no system Python here"); return; }
  const h = codexHome();
  try {
    const mine = h.add("019a-mine", { at: START + 1403 });
    h.add("019a-old", { at: START - 300, line: START + 500 });
    h.save();
    assert.equal(await codex.forkOf(PARENT, START, "/repo", h.runWith(OLD_PYTHON)), mine);
  } finally { rmSync(h.dir, { recursive: true, force: true }); }
});

test("forkOf: no database, or a run that fails, finds nothing", async () => {
  const h = codexHome();
  try {
    assert.equal(await codex.forkOf(PARENT, START, "/repo", h.run), "");
    assert.equal(await codex.forkOf(PARENT, START, "/repo", async () => null), "");
  } finally { rmSync(h.dir, { recursive: true, force: true }); }
});

const FORK_ARGV = ["codex", "-c", "patchbay_side=true", "fork", PARENT];

function sideLocate({ branch, found = "", py = () => "", argv = FORK_ARGV }) {
  const calls = [], opened = [];
  state.shared = { "patchbay.sessions": { boot: 10 } };
  state.hc = async (args) => (args[0] === "get"
    ? { code: 0, stdout: JSON.stringify({ state: "live", status: { app: "codex" }, foreground: { pid: 42, name: "codex", argv, cwd: "/repo" } }) }
    : { code: 0, stdout: "" });
  state.exec = async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "sh") return { stdout: args[2] === "chat" ? found : "" };
    if (cmd === "python3") return { stdout: py(args.slice(3)) };
    return { stdout: "" };
  };
  const c = sideChat(branch);
  const cx = { spawn: (f) => f(cx), notify() {}, sleep: async () => {} };
  Object.assign(c, { addr: "t51", dflts: {}, cmdsFor: null, opened: new Set(), results: new Map(), enterDraft() {}, placeForget() {},
    set: (p) => { c.phase = p; }, tail: { path: null, open: (p) => { opened.push(p); c.tail.path = p; return true; } } });
  return { c, calls, opened, run: () => c.locate(cx), pys: () => calls.filter(([cmd]) => cmd === "python3").map(([, a]) => a.slice(3)) };
}

const NEW = { id: "r1", addr: "t51", conv: null, parent: PARENT, startedAt: START, resumed: false };
const { FORK_SEARCH_PACE_MS } = await import("../chat/side-locate.js");

test("the search for a branch's fork is paced: one python start per branch every few seconds, not every look", async () => {
  const s = sideLocate({ branch: NEW });
  await s.run();
  await s.run();
  await s.run();
  assert.equal(s.pys().length, 1);
  assert.equal(s.c.phase, "ready");
  s.c.forkSearch.at -= FORK_SEARCH_PACE_MS;
  await s.run();
  assert.equal(s.pys().length, 2);
  s.c.branch = { ...NEW, id: "r2" };
  await s.run();
  assert.equal(s.pys().length, 3, "another branch is searched at once");
});

test("the side copy of a Codex fork with nothing found yet: never the picker, an empty chat ready for the first message", async () => {
  const s = sideLocate({ branch: NEW });
  await s.run();
  assert.equal(s.c.phase, "ready");
  assert.equal(s.c.conv.items.length, 0);
  assert.equal(s.c.choices, undefined, "the folder's conversations are never listed");
  assert.deepEqual(s.pys(), [[PARENT, String(START), "/repo"]]);
  assert.deepEqual(s.opened, []);
});

test("the side copy finds the fork's own conversation when its process holds none", async () => {
  const s = sideLocate({ branch: NEW, py: ([a]) => (a === PARENT ? `${rollout(FORK)}\n` : "") });
  await s.run();
  assert.deepEqual(s.opened, [rollout(FORK)]);
  assert.equal(state.shared[BINDINGS].t51.id, FORK);
  await s.run();
  assert.deepEqual(s.pys(), [[PARENT, String(START), "/repo"]], "once found, the open file is kept without searching again");
  assert.deepEqual(s.opened, [rollout(FORK), rollout(FORK)]);
});

test("the side copy never opens the parent's conversation, even when the fork's process holds its file", async () => {
  for (const py of [() => "", ([a]) => (a === PARENT ? `${rollout(PARENT)}\n` : "")]) {
    const s = sideLocate({ branch: NEW, found: `${rollout(PARENT)}\n`, py });
    await s.run();
    assert.deepEqual(s.opened, []);
    assert.equal(s.c.phase, "ready");
    assert.equal(state.shared[BINDINGS]?.t51, undefined);
  }
});

test("the side copy takes the fork's own file when its process holds it, without searching", async () => {
  const s = sideLocate({ branch: NEW, found: `${rollout(FORK)}\n` });
  await s.run();
  assert.deepEqual(s.opened, [rollout(FORK)]);
  assert.deepEqual(s.pys(), []);
});

test("a reopened Codex branch is looked up by its own id, never searched for", async () => {
  const s = sideLocate({ branch: { ...NEW, conv: FORK, resumed: true }, argv: ["codex", "-c", "patchbay_side=true", "resume", FORK],
    py: ([a]) => (a === FORK ? `${rollout(FORK)}\n` : "") });
  await s.run();
  assert.deepEqual(s.opened, [rollout(FORK)]);
  assert.deepEqual(s.pys(), [[FORK]]);
});

const acts = () => state.shared[SIDE_ACTS]?.acts ?? [];

test("the side copy tells the keys copy the conversation it found for a branch that did not know it, once", () => {
  const c = sideChat(NEW);
  Object.assign(c, { tail: { path: rollout(FORK) }, branchAt: null });
  state.shared = { "patchbay.side": { at: null, branches: {} } };
  const cx = { notify() {}, timer: { after() {} } };
  c.branchAt = null;
  c.watchBranch(cx);
  c.watchBranch(cx);
  assert.deepEqual(acts().map(({ act, tab, id, conv }) => ({ act, tab, id, conv })), [{ act: "conv", tab: "tA", id: "r1", conv: FORK }]);
});

test("a conv act that could not be appended (no tab known yet) is tried again on a later look", () => {
  const cx = { notify() {}, timer: { after() {} } };
  state.shared = { "patchbay.side": { at: null, branches: {} } };
  const c = sideChat(NEW);
  Object.assign(c, { tail: { path: rollout(FORK) }, branchAt: null, branchTab: null });
  c.watchBranch(cx);
  assert.deepEqual(acts(), []);
  c.branchTab = "tA";
  c.watchBranch(cx);
  c.watchBranch(cx);
  assert.deepEqual(acts().map(({ act, tab, conv }) => [act, tab, conv]), [["conv", "tA", FORK]]);
});

test("no conv act for a branch that knows its conv, a parent's file, or no file yet", () => {
  const cx = { notify() {}, timer: { after() {} } };
  for (const [branch, path] of [[{ ...NEW, conv: FORK }, rollout(FORK)], [NEW, rollout(PARENT)], [NEW, null]]) {
    state.shared = { "patchbay.side": { at: null, branches: {} } };
    const c = sideChat(branch);
    Object.assign(c, { tail: { path }, branchAt: null });
    c.watchBranch(cx);
    assert.deepEqual(acts(), []);
  }
});

test("the main copy of a Codex conversation offers a side branch", () => {
  state.layout = { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] },
    { id: "panel", hidden: true, children: [{ id: "panel-body", active: "files", children: [{ id: "files" }, { id: "side" }] }] }] };
  const c = Object.create(Chat.prototype);
  Object.assign(c, { side: false, kind: "codex", machine: null, tail: { path: rollout(PARENT) } });
  assert.equal(c.branchable(), true);
});
