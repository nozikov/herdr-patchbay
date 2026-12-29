import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, appendFileSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { STEP_MS } = await import("../roles/log-reads.js");

const NOW = Date.UTC(2026, 10, 15, 12);
const GAP = 3000, CAP = 524288;
mock.timers.enable({ apis: ["Date"], now: NOW });
const dir = mkdtempSync(join(tmpdir(), "pb-logs-"));
after(() => { mock.timers.reset(); rmSync(dir, { recursive: true }); });
const lines = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8").trimEnd().split("\n");
const CLAUDE = lines("claude-basic.jsonl"), CODEX = lines("codex-basic.jsonl");
const cx = { sleep: async () => {}, notify() {} };

const runTheRealStatHeadAndTail = async (command, args) => {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8", maxBuffer: 2 ** 24 }), stderr: "" }; }
  catch (e) { return { code: e.status ?? 1, stdout: "", stderr: String(e.stderr ?? "") }; }
};

beforeEach(() => {
  resetHost();
  H.exec = runTheRealStatHeadAndTail;
});

function sidebarWithOneLiveSession(id, agent, foundLogPath) {
  const p = Object.assign(Object.create(Patchbay.prototype), { live: [{ id, agent }], logs: new Map(), due: new Map(), last: new Map(), reading: new Map(),
    counts: { requests: 0, refreshes: 0, watchBatches: 0, watchHits: 0 }, loaded: true, boot: NOW, perf: [] });
  if (foundLogPath !== undefined) p.logs.set(id, { agent, path: foundLogPath, since: NOW, lookedAt: 0, offset: null, parser: null, meta: null, facts: null, created: null, read: false });
  return p;
}
const size = (path) => statSync(path).size;
const readExecs = () => H.execs.filter(([c, a]) => c === "sh" && a[1].startsWith("tail -c"));
const tailExecs = () => H.execs.filter(([c]) => c === "tail");
const statExecs = () => H.execs.filter(([c]) => c === "stat");
const headExecs = () => H.execs.filter(([c, a]) => c === "sh" && a[1].startsWith("head -c"));

test("refresh: an already located OpenCode cache is synchronized before every read", async () => {
  const id = "ses_refresh1", path = join(dir, `${id}.jsonl`);
  const records = lines("opencode/basic.jsonl");
  writeFileSync(path, `${records.slice(0, 2).join("\n")}\n`);
  const p = sidebarWithOneLiveSession(id, "opencode", path);
  let synced = 0;
  H.exec = async (cmd, args) => {
    if (cmd !== "python3") return runTheRealStatHeadAndTail(cmd, args);
    synced++;
    if (synced === 2) appendFileSync(path, `${records.slice(2).join("\n")}\n`);
    return { code: 0, stdout: path, stderr: "" };
  };
  await p.refresh(cx, id);
  assert.equal(await p.refresh(cx, id), true);
  assert.equal(p.logs.get(id).facts.lastAssistantText, "The ISBN table is BOOK_EDITIONS.");
  assert.equal(synced, 2);
});

test("refresh: a first read parses the tail, marks it read, keeps the offset; a second reads only what was appended", async () => {
  const path = join(dir, "s1.jsonl");
  writeFileSync(path, `${CLAUDE.slice(0, 5).join("\n")}\n`);
  const p = sidebarWithOneLiveSession("s1", "claude", path);
  assert.equal(await p.refresh(cx, "s1"), true, "the facts are new");
  const log = p.logs.get("s1");
  assert.equal(log.read, true);
  assert.equal(log.offset, size(path));
  assert.ok(log.facts);
  const parser = log.parser;
  assert.ok(parser);
  assert.deepEqual(readExecs().map(([, a]) => [a[3], a[4]]), [["1", String(size(path))]], "the whole small file, from its start");
  const first = size(path);
  appendFileSync(path, `${CLAUDE.slice(5).join("\n")}\n`);
  assert.equal(await p.refresh(cx, "s1"), true);
  assert.equal(log.parser, parser, "the same parser goes on");
  assert.equal(log.offset, size(path));
  assert.deepEqual(tailExecs().at(-1)[1], ["-c", `+${first}`, path], "only the appended bytes, after the line end the last read stopped at");
  assert.equal(await p.refresh(cx, "s1"), false, "nothing appended: no change");
  assert.deepEqual([readExecs().length, statExecs().length, tailExecs().length], [1, 1, 2], "a look at a known log is one process, whether it grew or not");
});

test("refresh: a log cut shorter, or replaced by another text of the same length, is read afresh, as its end is no longer the line end the last read stopped at", async () => {
  const path = join(dir, "s-cut.jsonl");
  const whole = `${CLAUDE.join("\n")}\n`;
  writeFileSync(path, whole);
  const p = sidebarWithOneLiveSession("s1", "claude", path);
  await p.refresh(cx, "s1");
  const log = p.logs.get("s1");
  const parser = log.parser;
  writeFileSync(path, `${CLAUDE.slice(0, 5).join("\n")}\n`);
  await p.refresh(cx, "s1");
  assert.notEqual(log.parser, parser, "a new parser: the shorter file is read from its start");
  assert.equal(log.offset, size(path));
  const again = log.parser;
  writeFileSync(path, `${"x".repeat(log.offset + 10)}\n`);
  await p.refresh(cx, "s1");
  assert.notEqual(log.parser, again, "longer, yet no line end where the last read stopped");
});

test("refresh: a first read that found no whole line stops in the middle of one, so the next look measures the file as before, and the one after a whole line is one process again", async () => {
  const path = join(dir, "s-half.jsonl");
  writeFileSync(path, CLAUDE[0].slice(0, 40));
  const p = sidebarWithOneLiveSession("s1", "claude", path);
  await p.refresh(cx, "s1");
  const log = p.logs.get("s1");
  assert.deepEqual([log.offset, log.atLineEnd], [40, false]);
  appendFileSync(path, `${CLAUDE[0].slice(40)}\n`);
  await p.refresh(cx, "s1");
  assert.deepEqual([log.offset, log.atLineEnd, tailExecs().length], [size(path), true, 0]);
  appendFileSync(path, `${CLAUDE[1]}\n`);
  await p.refresh(cx, "s1");
  assert.deepEqual([log.offset, tailExecs().length, statExecs().length], [size(path), 1, 2]);
});

const pictureLine = (type, letters) => `${JSON.stringify({ type, timestamp: "2026-11-15T11:59:00Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "shot",
  content: [{ type: "image", source: { type: "base64", data: "iVBORw0K".repeat(letters / 8) } }] }] } })}\n`;

function readUpToTheSecondLine(name) {
  const id = "aaaa1111-0000-4000-8000-000000000001", path = join(dir, `${name}.jsonl`);
  writeFileSync(path, `${CLAUDE.slice(0, 2).join("\n")}\n`);
  return { id, path, p: sidebarWithOneLiveSession(id, "claude", path) };
}

test("refresh: megabytes of pictures appended at once are read on from where the last read stopped, as the log's end alone may be the inside of one picture and say nothing of the session", async () => {
  const { id, path, p } = readUpToTheSecondLine("pictures");
  await p.refresh(cx, id);
  const parser = p.logs.get(id).parser;
  appendFileSync(path, `${CLAUDE.slice(2).join("\n")}\n${pictureLine("user", 1.2e6)}${pictureLine("user", 1.2e6)}${pictureLine("api-request-blob", 1.2e6)}`);
  H.execs = [];
  assert.equal(await p.refresh(cx, id), true);
  assert.equal(p.logs.get(id).parser, parser);
  assert.equal(p.logs.get(id).offset, size(path));
  assert.equal(p.logs.get(id).facts.lastAt, Date.parse("2026-11-15T11:59:00Z"));
  assert.deepEqual([tailExecs().length, statExecs().length, readExecs().length], [1, 0, 0]);
});

test("refresh: a picture half written at the last look is read on when it is whole", async () => {
  const { id, path, p } = readUpToTheSecondLine("half-picture"), line = pictureLine("user", 1.2e6);
  await p.refresh(cx, id);
  const parser = p.logs.get(id).parser;
  appendFileSync(path, line.slice(0, 1e6));
  await p.refresh(cx, id);
  appendFileSync(path, line.slice(1e6));
  await p.refresh(cx, id);
  assert.equal(p.logs.get(id).parser, parser);
  assert.equal(p.logs.get(id).offset, size(path));
});

test("refresh: a read says when its process has answered and its own work began, so a stuck one tells which of the two it was", async () => {
  const { id, path, p } = readUpToTheSecondLine("steps"), steps = [];
  await p.refresh(cx, id);
  appendFileSync(path, "{}\n");
  await p.refresh(cx, id, (step) => steps.push(step));
  assert.deepEqual(steps, ["finding the log", "reading what the log grew by", "counting 4 letters the log grew by", "parsing"]);
});

test("refresh: a log that vanished is forgotten, to be looked for again", async () => {
  const path = join(dir, "s-gone.jsonl");
  writeFileSync(path, `${CLAUDE.join("\n")}\n`);
  const p = sidebarWithOneLiveSession("s1", "claude", path);
  await p.refresh(cx, "s1");
  rmSync(path);
  assert.equal(await p.refresh(cx, "s1"), false);
  assert.deepEqual([p.logs.get("s1").path, p.logs.get("s1").offset], [null, null]);
});

test("refresh: a codex log read from the middle pushes its first line once, since the tail has no session_meta and the first line has it", async () => {
  const path = join(dir, "rollout-x.jsonl");
  const body = `${CODEX.slice(1).join("\n")}\n`;
  writeFileSync(path, `${CODEX[0]}\n`);
  while (size(path) <= CAP + 4096) appendFileSync(path, body);
  const id = JSON.parse(CODEX[0]).payload.id;
  const p = sidebarWithOneLiveSession(id, "codex", path);
  await p.refresh(cx, id);
  const log = p.logs.get(id);
  assert.equal(headExecs().length, 1, "the first line is read for the tail");
  assert.equal(log.meta, CODEX[0]);
  assert.equal(log.offset, size(path));
  appendFileSync(path, body);
  await p.refresh(cx, id);
  await p.refresh(cx, id);
  assert.equal(headExecs().length, 1, "and not again");
  assert.equal(log.meta, CODEX[0]);
  assert.equal(log.offset, size(path));
  const before = size(path);
  while (size(path) <= before + CAP + 4096) appendFileSync(path, body);
  await p.refresh(cx, id);
  assert.equal(log.offset, size(path), "a log grown by more than CAP since the last read is read again from the middle to its end");
  assert.equal(headExecs().length, 1, "the first line is kept for the log, not read for every fresh read");
});

test("refresh: a vanished file resets path, offset, parser and meta, and returns false", async () => {
  const path = join(dir, "gone.jsonl");
  writeFileSync(path, `${CLAUDE.join("\n")}\n`);
  const p = sidebarWithOneLiveSession("s1", "claude", path);
  await p.refresh(cx, "s1");
  const log = p.logs.get("s1");
  assert.ok(log.parser && log.offset > 0);
  log.meta = "kept?";
  rmSync(path);
  assert.equal(await p.refresh(cx, "s1"), false);
  assert.equal(log.path, null);
  assert.equal(log.offset, null);
  assert.equal(log.parser, null);
  assert.equal(log.meta, null);
});

test("refresh: a bare id returns a falsy value and reads nothing", async () => {
  const id = "t-t6m-16397";
  const p = sidebarWithOneLiveSession(id, "opencode");
  const r = await p.refresh(cx, id);
  assert.ok(!r);
  assert.equal(H.execs.length, 0);
  assert.equal(p.logs.size, 0);
  assert.equal(await sidebarWithOneLiveSession("s9", "claude").refresh(cx, "other"), false, "a session that is not live");
});

test("changed: the watched root refreshes all; a path under the log's folder refreshes that one; an unknown log found by the watch takes the path", () => {
  const ROOT = "/logs";
  const two = () => {
    const p = sidebarWithOneLiveSession("s1", "claude", `${ROOT}/p/s1.jsonl`);
    p.live.push({ id: "s2", agent: "claude" });
    p.logs.set("s2", { agent: "claude", path: null });
    p.logs.set("s3", { agent: "claude", path: `${ROOT}/q/s3.jsonl` });
    p.live.push({ id: "s3", agent: "claude" });
    return p;
  };
  let p = two();
  p.changed(ROOT, [ROOT]);
  assert.deepEqual([...p.due.keys()].sort(), ["s1", "s2", "s3"], "the root: all");
  p = two();
  p.changed(ROOT, [`${ROOT}/p`]);
  assert.deepEqual([...p.due.keys()], ["s1"], "a folder: the log under it");
  p = two();
  p.changed(ROOT, [`${ROOT}/p/s1.jsonl`]);
  assert.deepEqual([...p.due.keys()], ["s1"], "the log itself");
  assert.equal(p.counts.watchHits, 1);
  p = two();
  p.changed(ROOT, [`${ROOT}/elsewhere/other.jsonl`]);
  assert.equal(p.due.size, 0);
  p = two();
  p.changed(ROOT, [`${ROOT}/x/s2.jsonl`]);
  assert.deepEqual([...p.due.keys()], ["s2"]);
  assert.equal(p.logs.get("s2").path, `${ROOT}/x/s2.jsonl`, "found by the watch, no find needed");
  p = two();
  p.loaded = false;
  p.changed(ROOT, [ROOT]);
  assert.equal(p.due.size, 0, "nothing before the first load");
});

test("request: a bare id is never scheduled; others not before last + REFRESH_GAP_MS", () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  p.request("t-t6m-16397");
  assert.equal(p.due.size, 0);
  assert.equal(p.counts.requests, 0);
  p.request("s1");
  assert.equal(p.due.get("s1"), NOW, "never refreshed: now");
  p.due.clear();
  p.last.set("s1", NOW - 1000);
  p.request("s1");
  assert.equal(p.due.get("s1"), NOW - 1000 + GAP, "last + GAP");
  p.request("s1");
  assert.equal(p.due.get("s1"), NOW - 1000 + GAP, "already scheduled: unchanged");
  p.due.clear();
  p.last.set("s1", NOW - 5000);
  p.request("s1");
  assert.equal(p.due.get("s1"), NOW, "long ago: now");
});

test("refresh: a log findLog cannot find yet still counts as read, so Open on launch does not wait for it", async () => {
  const p = sidebarWithOneLiveSession("s5", "claude");
  assert.equal(await p.refresh(cx, "s5"), false);
  const log = p.logs.get("s5");
  assert.equal(log.path, null);
  assert.equal(log.read, true);
});

test("refresh: parsing yields to Herdr (cx.sleep(0)) each time a slice has run longer than SLICE_MS", async () => {
  const path = join(dir, "slices.jsonl");
  writeFileSync(path, "");
  const p = sidebarWithOneLiveSession("s6", "claude", path);
  const log = p.logs.get("s6");
  appendFileSync(path, `${CLAUDE.slice(0, 6).join("\n")}\n`);
  const pushed = [];
  Object.assign(log, { offset: 0, parser: { push: (line) => { pushed.push(line); mock.timers.tick(10); }, facts: () => null } });
  const slept = [];
  try {
    await p.refresh({ sleep: async (ms) => { slept.push(ms); }, notify() {} }, "s6");
  } finally { mock.timers.setTime(NOW); }
  assert.equal(pushed.length, 6);
  assert.deepEqual(slept, [0, 0]);
});

test("openCreated: a document the shown session created opens in the Files panel (Files selected, the panel shown, then FILES_OPEN); a layout without the panel opens nothing", () => {
  const facts = { createdFiles: [{ path: "/tmp/x/new.md", at: NOW }] };
  const p = sidebarWithOneLiveSession("s1", "claude");
  let asked = 0;
  p.snapshot = () => { asked++; return [{ id: "s1", shown: true }]; };
  p.openCreated("s1", { created: null }, false, {});
  assert.equal(asked, 0, "whether it is shown is asked only with a file to open");
  H.tree = null;
  p.openCreated("s1", { created: null }, false, facts);
  assert.deepEqual(H.events, []);
  H.tree = { id: "root", children: [{ id: "panel-body", children: [{ id: "chat" }, { id: "files" }] }] };
  p.openCreated("s1", { created: null }, false, facts);
  assert.deepEqual(H.events, [["run", "layout.select"], ["run", "layout.show"], ["shared", "patchbay.files.open"], ["run", "patchbay-files.take-open"]]);
  assert.deepEqual(H.runs[0][1], { stack: "panel-body", child: "files" });
  assert.equal(H.shared["patchbay.files.open"].path, "/tmp/x/new.md");
});

const runsAtOnce = { sleep: async () => {}, notify() {}, spawn(f) { Promise.resolve().then(() => f(this)); } };
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
const quietWrites = { needPids: false, dirty: false, keepRecords: async () => {}, flush: async () => {}, publish() {} };

test("readDue: one due refresh, then the records kept, a store write that failed earlier tried again, and a change published", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  const done = [];
  Object.assign(p, { needPids: false, dirty: true,
    refresh: async () => { done.push("refresh"); return true; }, keepRecords: async () => { done.push("records"); },
    flush: async () => { done.push("flush"); p.dirty = false; }, publish: () => { done.push("publish"); } });
  p.due.set("s1", NOW);
  p.readDue({ ...runsAtOnce, notify: () => done.push("notify") });
  await settle();
  assert.deepEqual(done, ["refresh", "records", "flush", "publish", "notify"]);
  assert.equal(p.due.size, 0);
  assert.equal(p.reading.size, 0);
  assert.equal(p.last.get("s1"), NOW);
});

test("readDue: a refresh, keeping the records, saving or publishing that throws is counted and kept, and the other logs are read, since one error used to stop every session's log until the mod was reloaded", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  const done = [];
  let records = 0;
  Object.assign(p, { needPids: false, dirty: false,
    refresh: async (_cx, id) => { done.push(id); if (id === "s3") throw new Error("read broke"); return true; },
    keepRecords: async () => { if (records++ === 0) throw new Error("records broke"); },
    flush: async () => {}, publish: () => { throw new Error("publish broke"); } });
  for (const id of ["s1", "s2", "s3"]) p.due.set(id, NOW);
  p.readDue(runsAtOnce);
  await settle();
  assert.deepEqual(done.sort(), ["s1", "s2", "s3"]);
  assert.equal(p.due.size, 0);
  assert.deepEqual([...new Set(p.loopErrors.map((e) => e.message))].sort(), ["publish broke", "read broke", "records broke"]);
});

test("a requested read is started by one timer set for the moment it is due, not by a 250 ms poll; an earlier request moves it, a later one leaves it", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  const set = [];
  const started = [];
  Object.assign(p, quietWrites, { refresh: async (_cx, id) => { started.push(id); return false; } });
  p.readCx = { ...runsAtOnce, timer: { after: (ms, fn) => set.push([ms, fn]) } };
  p.last.set("s1", Date.now() - 1000);
  p.request("s1");
  assert.deepEqual(set.map(([ms]) => ms), [2000], "three seconds after its last read");
  p.request("s2");
  assert.deepEqual(set.map(([ms]) => ms), [2000, 0], "a log never read is read at once");
  set[1][1](p.readCx);
  await settle();
  assert.deepEqual(started, ["s2"]);
  assert.equal(set.length, 2, "with s1 already planned nothing more is set");
});

test("readDue: three logs at a time, the next as soon as one is done, and never one log twice at once", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  const open = new Map();
  Object.assign(p, quietWrites, { refresh: (_cx, id) => new Promise((done) => open.set(id, () => { open.delete(id); done(false); })) });
  for (const id of ["s1", "s2", "s3", "s4"]) p.due.set(id, NOW);
  p.readDue(runsAtOnce);
  await settle();
  assert.deepEqual([...open.keys()], ["s1", "s2", "s3"]);
  p.due.set("s1", NOW);
  open.get("s2")();
  await settle();
  assert.deepEqual([...open.keys()].sort(), ["s1", "s3", "s4"], "s4 takes the free place; s1 is being read already");
  assert.ok(p.due.has("s1"), "its second read waits");
});

test("readDue: a read that hangs past STEP_MS is written down, its late answer changes nothing, and the next read of that log starts fresh with what was known kept", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude", "/x/s1.jsonl");
  Object.assign(p.logs.get("s1"), { offset: 5, parser: {}, facts: { turnState: "running" } });
  let answer;
  Object.assign(p, quietWrites, { refresh: () => new Promise((r) => { answer = r; }) });
  p.due.set("s1", NOW);
  p.readDue(runsAtOnce);
  await settle();
  try {
    mock.timers.setTime(NOW + STEP_MS - 1);
    p.readDue(runsAtOnce);
    assert.equal(p.reading.size, 1);
    mock.timers.setTime(NOW + STEP_MS);
    p.readDue(runsAtOnce);
  } finally { mock.timers.setTime(NOW); }
  assert.equal(p.reading.size, 0);
  assert.equal(p.loopErrors[0].where, "stuck");
  const { offset, parser, path, facts } = p.logs.get("s1");
  assert.deepEqual({ offset, parser, path, facts }, { offset: null, parser: null, path: "/x/s1.jsonl", facts: { turnState: "running" } });
  const lease = { at: NOW };
  p.reading.set("s1", lease);
  answer(false);
  await settle();
  assert.equal(p.reading.get("s1"), lease, "the newer read keeps its place");
});

test("readDue: a read that fails halfway is read again from the start, or the lines already parsed would be parsed twice", async () => {
  const path = join(dir, "halfway.jsonl");
  writeFileSync(path, `${CLAUDE.join("\n")}\n`);
  const p = sidebarWithOneLiveSession("s1", "claude", path);
  Object.assign(p, quietWrites);
  await p.refresh(cx, "s1");
  const turns = p.logs.get("s1").facts.turns;
  appendFileSync(path, `${CLAUDE.join("\n")}\n`);
  const push = p.logs.get("s1").parser.push;
  let pushed = 0;
  p.logs.get("s1").parser.push = (l) => { if (pushed++ === 4) throw new Error("no more tasks"); push(l); };
  p.due.set("s1", NOW);
  p.readDue(runsAtOnce);
  await settle();
  assert.equal(p.loopErrors[0].message, "no more tasks");
  await p.refresh(cx, "s1");
  assert.equal(p.logs.get("s1").facts.turns, 2 * turns);
});

test("readDue: a read Herdr has no room to start stays due and is tried again after a pause, written down once for the pause", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  const done = [];
  Object.assign(p, quietWrites, { refresh: async (_cx, id) => { done.push(id); return false; } });
  const noRoom = { ...runsAtOnce, spawn() { throw new Error("no room"); } };
  for (const id of ["s1", "s2"]) p.due.set(id, NOW);
  p.readDue(noRoom);
  p.readDue(noRoom);
  assert.deepEqual(p.loopErrors.map((e) => [e.where, e.message]), [["spawn", "no room"]]);
  assert.deepEqual([...p.due.keys()], ["s1", "s2"]);
  assert.equal(p.reading.size, 0);
  try {
    mock.timers.setTime(NOW + GAP);
    p.readDue(runsAtOnce);
    await settle();
  } finally { mock.timers.setTime(NOW); }
  assert.deepEqual(done, ["s1", "s2"]);
});

test("readDue: the pids asked for are read beside the logs, so pids that never answer hold up no log, and reading them never waits for a log", async () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  const done = [];
  Object.assign(p, quietWrites, { needPids: true, refresh: async (_cx, id) => { done.push(id); return false; }, tick: () => done.push("tick") });
  p.due.set("s1", NOW);
  p.readDue(runsAtOnce);
  await settle();
  assert.deepEqual(done.sort(), ["s1", "tick"]);
  assert.equal(p.needPids, false);
  assert.equal(p.pidsOk, true);
});

test("readDue: nothing is read before the sidebar has loaded", () => {
  const p = sidebarWithOneLiveSession("s1", "claude");
  p.loaded = false;
  p.due.set("s1", NOW);
  p.readDue(runsAtOnce);
  assert.equal(p.reading.size, 0);
});
