import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { finishedUnread } from "../lib/unread.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 20, 9);
const MIN = 60000;
mock.timers.enable({ apis: ["Date"], now: NOW });
const dir = mkdtempSync(join(tmpdir(), "pb-e2e-"));
after(() => { mock.timers.reset(); rmSync(dir, { recursive: true }); });
const CWD = "/h/p1";
const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "w1", name: "W", hue: 10, projects: [{ id: "p1", name: "Proj", folder: CWD }] }] }), "/h");
const cx = { notify() {}, spawn: (f) => f(), sleep: () => new Promise(() => {}) };
const iso = (at) => new Date(at).toISOString();
const later = (ms) => mock.timers.tick(ms);

const runTheRealStatHeadAndTail = async (command, args) => {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8" }), stderr: "" }; }
  catch (e) { return { code: e.status ?? 1, stdout: "", stderr: String(e.stderr ?? "") }; }
};

beforeEach(() => {
  resetHost({ home: "/h" });
  H.exec = runTheRealStatHeadAndTail;
  H.spaces = [{ id: "sp1", name: "Proj", active: true, tabs: [{ id: "tb-other", active: true }, { id: "tb1", active: false }] }];
});

const AGENTS = {
  claude: {
    file: (id) => `${id}.jsonl`,
    asked: (id, at, text) => ({ type: "user", timestamp: iso(at), cwd: CWD, sessionId: id, message: { role: "user", content: text } }),
    working: (id, at) => ({ type: "assistant", timestamp: iso(at), cwd: CWD, sessionId: id, message: { role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: `u${at}`, name: "Read", input: {} }] } }),
    replied: (id, at, text) => ({ type: "assistant", timestamp: iso(at), cwd: CWD, sessionId: id, message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] } }),
    ended: (id, at) => ({ type: "system", subtype: "turn_duration", timestamp: iso(at), sessionId: id }),
    head: () => [],
  },
  codex: {
    file: (id) => `rollout-2026-11-20T09-00-00-${id}.jsonl`,
    head: (id, at) => [{ timestamp: iso(at), type: "session_meta", payload: { id, session_id: id, timestamp: iso(at), cwd: CWD } }],
    asked: (_id, at, text) => ({ timestamp: iso(at), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } }),
    working: (_id, at) => ({ timestamp: iso(at), type: "event_msg", payload: { type: "task_started", turn_id: "t1" } }),
    replied: (_id, at, text) => ({ timestamp: iso(at), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text }] } }),
    ended: (_id, at) => ({ timestamp: iso(at), type: "event_msg", payload: { type: "task_complete", turn_id: "t1" } }),
  },
};

const ids = { claude: "11111111-1111-4111-8111-111111111111", codex: "22222222-2222-4222-8222-222222222222" };
const write = (path, records) => appendFileSync(path, records.map((r) => `${JSON.stringify(r)}\n`).join(""));

function terminal(kind, { id = null, word = null, reported = true, pid = 7 } = {}) {
  return { address: "t1", state: "live", parent: null, program: { key: kind, name: kind, agent: true },
    foreground: { argv: [kind], pid, cwd: CWD }, cwd: CWD, reported, status: word,
    labels: { "herdr.space": "sp1", "herdr.tab": "tb1", ...(id ? { "revive.session": id } : {}) } };
}

function sidebar() {
  const p = Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records: {} }, knownKeys: new Set(["claude", "codex", "pi", "opencode"]),
    logs: new Map(), due: new Map(), last: new Map(), statuses: new Map(), pids: {}, pidsTried: new Set(), perf: [],
    counts: { ticks: 0, statusChanges: 0, watchBatches: 0, watchHits: 0, requests: 0, refreshes: 0, failures: 0 },
    boot: NOW - MIN, dirty: false, saving: false, launchDone: false, prunedAt: NOW, pidsOk: false, reading: new Map() });
  p.flush = async () => { p.dirty = false; };
  p.publish = () => {};
  return p;
}

async function pass(p, path, id) {
  p.tick();
  if (path && id) {
    const log = p.logs.get(id) ?? { agent: p.live.find((a) => a.id === id).agent, path, since: NOW, lookedAt: NOW, offset: null, parser: null, meta: null, facts: null, created: null, read: false };
    p.logs.set(id, log);
    await p.refresh(cx, id);
  }
  await p.keepRecords();
  const sessions = p.sessions();
  const own = id ?? p.live.find((a) => a.address === "t1")?.id;
  const rows = p.status(sessions).groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.id })));
  return { s: sessions.find((x) => x.id === own), row: rows.find((r) => r.sessionId === own) };
}

const OTHER = { address: "t2", state: "live", parent: null, program: { key: "pi", name: "pi", agent: true },
  foreground: { argv: ["pi"], pid: 99, cwd: CWD }, cwd: CWD, reported: true, status: "idle", labels: { "herdr.space": "sp1", "herdr.tab": "tb-other" } };

function showTab(p, tab) {
  H.spaces = [{ id: "sp1", name: "Proj", active: true, tabs: [{ id: "tb-other", active: tab === "tb-other" }, { id: "tb1", active: tab === "tb1" }] }];
  p.tick();
  p.markShown(cx);
}

function openAndLeave(p) {
  H.terminals = [...H.terminals.filter((t) => t.address !== "t2"), OTHER];
  showTab(p, "tb1");
  later(MIN);
  showTab(p, "tb-other");
}

for (const kind of ["claude", "codex"]) {
  test(`${kind}, end to end from a real log: a new reply moves the Status row's age, a finished turn is done with the blue dot even after Herdr marks it seen, and leaving the session in Patchbay reads it`, async () => {
    const A = AGENTS[kind], id = ids[kind], path = join(dir, A.file(id));
    writeFileSync(path, "");
    write(path, [...A.head(id, NOW - 3 * MIN), A.asked(id, NOW - 2 * MIN, "first")]);
    const p = sidebar();
    H.terminals = [terminal(kind, { id, word: "working" })];
    H.agents = [{ address: "t1", status: "working" }];
    write(path, [A.working(id, NOW - MIN)]);
    let { s, row } = await pass(p, path, id);
    assert.equal(s.state, "working");
    assert.equal(row.group, "working");

    later(5 * MIN);
    const repliedAt = Date.now();
    write(path, [A.replied(id, repliedAt, "Готово."), A.ended(id, repliedAt + 1000)]);
    H.terminals = [terminal(kind, { id, word: "done" })];
    H.agents = [{ address: "t1", status: "done" }];
    ({ s, row } = await pass(p, path, id));
    assert.equal(s.state, "done");
    assert.equal(row.group, "done");
    assert.ok(row.since >= repliedAt, "the age is the new reply's, not an old one");
    assert.equal(finishedUnread(s), true);

    later(MIN);
    H.agents = [{ address: "t1", status: "idle" }];
    ({ s } = await pass(p, path, id));
    assert.equal(finishedUnread(s), true, "Herdr counting the pane seen does not read the session");

    openAndLeave(p);
    ({ s } = await pass(p, path, id));
    assert.equal(finishedUnread(s), false);
    assert.equal(s.state, "idle");
  });
}

test("a Claude that never reported a status to Herdr, end to end from its log alone: its running turn is working, its ended turn is done with the dot", async () => {
  const A = AGENTS.claude, id = "33333333-3333-4333-8333-333333333333", path = join(dir, A.file(id));
  writeFileSync(path, "");
  const p = sidebar();
  H.terminals = [{ ...terminal("claude", { id, reported: false }), status_ms: NOW - 10 * MIN }];
  H.agents = [];
  write(path, [A.asked(id, NOW, "go"), A.working(id, NOW + 1000)]);
  later(2000);
  let { s } = await pass(p, path, id);
  assert.equal(s.state, "working");
  later(MIN);
  write(path, [A.replied(id, Date.now(), "Готово.")]);
  ({ s } = await pass(p, path, id));
  assert.equal(s.state, "done");
  assert.equal(finishedUnread(s), true);
});

for (const kind of ["pi", "opencode"]) {
  test(`${kind}, which Patchbay reads no log of, end to end from Herdr's word alone: working, then done with the dot, still done after Herdr marks it seen, read once left in Patchbay`, async () => {
    const p = sidebar();
    H.terminals = [terminal(kind, { word: "working", pid: 41 })];
    H.agents = [{ address: "t1", status: "working" }];
    let { s } = await pass(p);
    assert.equal(s.state, "working");
    later(MIN);
    H.agents = [{ address: "t1", status: "done" }];
    ({ s } = await pass(p));
    assert.equal(s.state, "done");
    assert.equal(finishedUnread(s), true);
    later(MIN);
    H.agents = [{ address: "t1", status: "idle" }];
    ({ s } = await pass(p));
    assert.equal(finishedUnread(s), true, "Herdr counting the pane seen does not read the session");
    openAndLeave(p);
    ({ s } = await pass(p));
    assert.equal(finishedUnread(s), false);
  });
}
