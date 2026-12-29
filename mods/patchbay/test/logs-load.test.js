import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock, HOST_TASK_LIMIT } from "./stubs/host-clock.mjs";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 24, 4, 37);
const SECOND = 1000, MINUTE = 60 * SECOND, SAFETY = 30 * SECOND;
const SESSIONS = 30;
const CWD = "/h/p1";
mock.timers.enable({ apis: ["Date"], now: NOW });
const root = mkdtempSync(join(tmpdir(), "pb-load-"));
after(() => { mock.timers.reset(); rmSync(root, { recursive: true }); });

const idOf = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const pathOf = (id) => `${root}/.claude/projects/-h-p1/${id}.jsonl`;
const iso = () => new Date(Date.now()).toISOString();
const line = (id, rec) => `${JSON.stringify({ timestamp: iso(), cwd: CWD, sessionId: id, ...rec })}\n`;
const working = (id) => line(id, { type: "assistant", message: { role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id: "u1", name: "Read", input: {} }] } });
const ended = (id) => line(id, { type: "assistant", message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] } });

const files = new Map();
const watchers = new Map();

const changedPaths = new Set();

function write(id, text) {
  files.set(pathOf(id), (files.get(pathOf(id)) ?? "") + text);
  if (!watchers.has(`${root}/.claude/projects`)) return;
  if (!changedPaths.size) setImmediate(oneBatchToTheWatchers);
  changedPaths.add(pathOf(id));
}

function oneBatchToTheWatchers() {
  const batch = [...changedPaths];
  changedPaths.clear();
  const waiting = watchers.get(`${root}/.claude/projects`) ?? [];
  watchers.delete(`${root}/.claude/projects`);
  for (const resolve of waiting) resolve(batch);
}

function watchOfTheHost(dir) {
  return new Promise((resolve) => watchers.set(dir, [...(watchers.get(dir) ?? []), resolve]));
}

const ok = (stdout) => ({ code: 0, stdout, stderr: "" });
function logCommands(command, args) {
  if (command === "find") return ok([...files.keys()].filter((p) => p.endsWith(args.at(-1))).join("\n"));
  if (command === "stat") return files.has(args.at(-1)) ? ok(`${files.get(args.at(-1)).length}\n`) : { code: 1, stdout: "", stderr: "" };
  if (command === "tail") return files.has(args.at(-1)) ? ok(files.get(args.at(-1)).slice(Number(args[1]) - 1)) : { code: 1, stdout: "", stderr: "" };
  if (command === "sh") return ok(files.get(args.at(-1)).slice(Number(args[3]) - 1, Number(args[3]) - 1 + Number(args[4])));
  return { code: 1, stdout: "", stderr: "" };
}

beforeEach(() => {
  mock.timers.setTime(NOW);
  files.clear();
  watchers.clear();
  changedPaths.clear();
  mkdirSync(join(root, "data/patchbay"), { recursive: true });
  writeFileSync(join(root, "data/patchbay/config.json"), JSON.stringify({ language: "en", worlds: [{ id: "w", name: "W", hue: 10, projects: [{ id: "p1", name: "P", folder: CWD }] }] }));
  resetHost({ home: root, appHome: root, spaces: [{ id: "sp1", name: "P", active: true, tabs: [] }] });
  H.exec = async (command, args) => logCommands(command, args);
  H.watchFolder = watchOfTheHost;
  H.terminals = Array.from({ length: SESSIONS }, (_, n) => ({ address: `t${n}`, state: "live", parent: null, program: { key: "claude", name: "claude", agent: true },
    foreground: { argv: ["claude"], pid: 100 + n, cwd: CWD }, cwd: CWD, reported: false, status: null, status_ms: NOW - MINUTE,
    labels: { "herdr.space": "sp1", "revive.session": idOf(n) } }));
});

async function startedSidebar() {
  const clock = hostClock();
  const p = Object.create(Patchbay.prototype);
  p.role = "sidebar";
  Object.assign(p, { flush: async () => { p.dirty = false; }, publish() {}, loadKnown: async () => { p.knownKeys = new Set(["claude"]); } });
  p.initSidebar(clock.cx);
  while (!p.loaded) await clock.settle();
  return { p, clock };
}

const stateOf = (p, n) => p.sessions().find((s) => s.id === idOf(n))?.state;
const statesOf = (p) => [...new Set(p.sessions().map((s) => s.state))];
const everyone = (text) => { for (let n = 0; n < SESSIONS; n++) write(idOf(n), text(idOf(n))); };

function everyTwoSeconds(act) {
  let last = Date.now();
  return () => { if (Date.now() - last >= 2 * SECOND) { last = Date.now(); act(); } };
}

test("thirty quiet Claudes all writing for ten minutes, as after a restart that resumes every session: the reads never use up Herdr's 1024 outstanding tasks, and each session is still read within seconds", async () => {
  everyone(working);
  const { p, clock } = await startedSidebar();
  await clock.advance(10 * MINUTE, everyTwoSeconds(() => everyone(working)));
  assert.deepEqual(clock.failures.map((e) => e.message), []);
  assert.ok(clock.peak() < HOST_TASK_LIMIT / 8, `${clock.peak()} outstanding at once`);
  assert.deepEqual(statesOf(p), ["working"]);
  everyone(ended);
  await clock.advance(8 * SECOND);
  assert.deepEqual(statesOf(p), ["done"]);
});

test("Herdr out of outstanding tasks for a minute, whoever used them: the logs are read again once there is room, with nothing reloaded", async () => {
  everyone(working);
  const { p, clock } = await startedSidebar();
  await clock.advance(10 * SECOND);
  assert.deepEqual(statesOf(p), ["working"]);
  const free = clock.takeEverythingLeft();
  everyone(ended);
  await clock.advance(MINUTE);
  free();
  await clock.advance(SAFETY + 5 * SECOND);
  assert.deepEqual(statesOf(p), ["done"]);
});

test("a read that never answers holds up no other log, is written down after STEP_MS, and its own log is read again", async () => {
  everyone(working);
  const { p, clock } = await startedSidebar();
  await clock.advance(10 * SECOND);
  H.exec = (command, args) => (args.at(-1) === pathOf(idOf(3)) && ["tail", "stat"].includes(command) ? new Promise(() => {}) : Promise.resolve(logCommands(command, args)));
  everyone(ended);
  await clock.advance(10 * SECOND);
  assert.equal(stateOf(p, 0), "done");
  await clock.advance(2 * MINUTE);
  assert.equal(stateOf(p, 3), "working", "what was known stays while its log cannot be read");
  assert.equal(p.loopErrors[0].where, "stuck");
  H.exec = async (command, args) => logCommands(command, args);
  await clock.advance(3 * MINUTE);
  assert.deepEqual(statesOf(p), ["done"]);
});

test("a folder watch that rejects is started again by the safety pass, and meanwhile the safety pass alone keeps the logs read", async () => {
  everyone(working);
  H.watchFolder = async () => { throw new Error("too many folders"); };
  const { p, clock } = await startedSidebar();
  await clock.advance(5 * SECOND);
  everyone(ended);
  await clock.advance(SAFETY + 5 * SECOND);
  assert.deepEqual(statesOf(p), ["done"]);
  H.watchFolder = watchOfTheHost;
  await clock.advance(SAFETY + SECOND);
  everyone(working);
  await clock.advance(5 * SECOND);
  assert.deepEqual(statesOf(p), ["working"], "the watch is back: seconds, not the safety pass");
});

test("thirty Claudes whose turns ended, their folder watched: ten minutes cost two looks at each log, one process a look; one still in its turn is looked at every SAFETY", async () => {
  everyone(ended);
  write(idOf(7), working(idOf(7)));
  const { p, clock } = await startedSidebar();
  await clock.advance(10 * SECOND);
  assert.equal(stateOf(p, 7), "working");
  const looks = [];
  H.exec = async (command, args) => { looks.push([command, args.at(-1)]); return logCommands(command, args); };
  await clock.advance(10 * MINUTE);
  const of = (n) => looks.filter(([, path]) => path === pathOf(idOf(n))).map(([command]) => command);
  assert.deepEqual(of(0), ["tail", "tail"]);
  assert.ok(of(7).length >= 10 * MINUTE / SAFETY - 1 && of(7).every((command) => command === "tail"), `${of(7).length} looks at the working one`);
  assert.ok(looks.length <= 2 * (SESSIONS - 1) + 10 * MINUTE / SAFETY + 1, `${looks.length} processes in ten minutes`);
});
