import { ID, FOLDER, START, CONFIG, SHELL_PID, FINISHED_LOG, CUT_LOG, AGENT_ALIVE, ONLY_SHELL, world, running, shellOnly, closedIn, resetWorld, sidebar, pass, askedProcesses, stoppedRows } from "./stopped-kit.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H } from "./stubs/ui.mjs";
import { LEFT_FOR_MS, REVIVE_WAIT_MS } from "../lib/stopped.js";
import { resumeRequestOf } from "../lib/parked.js";
import { resumePlan } from "../lib/history.js";
import { parseStore, serializeStore } from "../lib/store.js";

mock.method(Date, "now", () => world.now);
after(() => mock.restoreAll());
beforeEach(resetWorld);

const OTHER = "0a1b2c3d-2222-4222-8333-444455556662";
const PROGRAMS = [{ key: "claude", run: ["claude"], installed: true }];

async function killed(view, log = FINISHED_LOG, terms = [running()]) {
  H.terminals = terms;
  await pass(view);
  Object.assign(world, { processes: ONLY_SHELL, log });
  H.terminals = terms.map((term) => shellOnly(term));
  await pass(view, 1000);
}

test("a killed agent's session stays as a sleeping one that stopped, with its name, task, parent, pin and place", async () => {
  const v = sidebar();
  await killed(v);
  assert.deepEqual(stoppedRows(v), [], "one look is not enough");
  await pass(v, LEFT_FOR_MS);
  const [s] = stoppedRows(v);
  assert.deepEqual([s.id, s.name, s.task, s.projectId, s.startedBy, s.startedFrom, s.pinnedAt, s.branch, s.state], [ID, "Отчёт", "AB-7", "p1", "w1", "parent", 3, "dev/x", "idle"]);
  assert.deepEqual([s.asleep, s.program.icon], [{ at: START + 1000, stopped: true, cut: false }, "icons/claude.svg"]);
  assert.deepEqual(H.runs, [], "nothing is typed into the terminal and it is not closed");
});

test("the mark outlives a restart of Patchbay, and opening the session continues the same conversation with its flags", async () => {
  const v = sidebar();
  await killed(v, closedIn(FINISHED_LOG, "bypassPermissions"));
  await pass(v, LEFT_FOR_MS);
  const kept = parseStore(serializeStore(v.store), null).records[ID];
  const req = resumeRequestOf(ID, kept);
  assert.deepEqual([req.id, req.cwd, req.name, req.task, req.parkedFrom], [ID, FOLDER, "Отчёт", "AB-7", ID]);
  assert.deepEqual(resumePlan(req, CONFIG, PROGRAMS).agentArgv, ["claude", "--dangerously-skip-permissions", "--model", "haiku", "--resume", ID]);
});

async function flagsOfKilled(log, writtenAt) {
  const v = sidebar();
  world.writtenAt = writtenAt;
  await killed(v, log);
  await pass(v, LEFT_FOR_MS);
  return resumeRequestOf(ID, parseStore(serializeStore(v.store), null).records[ID]).flags;
}

test("the last mode counts, not the one of the launch, and only when the log was closed at the moment of the stop", async () => {
  const FULL = "--dangerously-skip-permissions", MODEL = ["--model", "haiku"];
  assert.deepEqual(await flagsOfKilled(closedIn(FINISHED_LOG, "plan"), START + 500), ["--permission-mode", "plan", ...MODEL]);
  assert.deepEqual(await flagsOfKilled(closedIn(FINISHED_LOG, "bypassPermissions"), START + 500), [FULL, ...MODEL]);
  assert.deepEqual(await flagsOfKilled(closedIn(FINISHED_LOG, "bypassPermissions"), START - 86400000), ["--permission-mode", "manual", ...MODEL], "a living session's log may end like a closed one for days");
  assert.deepEqual(await flagsOfKilled(FINISHED_LOG, START + 500), ["--permission-mode", "manual", ...MODEL]);
});

test("a session stopped before the mode was looked for wakes in the manual one", async () => {
  const v = sidebar();
  await killed(v, closedIn(FINISHED_LOG, "bypassPermissions"));
  await pass(v, LEFT_FOR_MS);
  const record = v.store.records[ID], old = { ...record, asleepSnap: { ...record.asleepSnap, stopped: { cut: false } } };
  assert.deepEqual(resumeRequestOf(ID, old).flags, ["--permission-mode", "manual", "--model", "haiku"]);
});

test("an agent cut in the middle of its work asks for the owner until the session is opened", async () => {
  const v = sidebar();
  await killed(v, CUT_LOG);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual([stoppedRows(v)[0].state, stoppedRows(v)[0].asleep.cut], ["waiting", true]);
  H.terminals = [running("t9")];
  world.processes = AGENT_ALIVE;
  await pass(v, 1000);
  assert.deepEqual([v.listed().map((s) => [s.id, s.address, Boolean(s.asleep)]), v.store.records[ID].unreadAt], [[[ID, "t9", false]], 0]);
});

test("an agent that was working a moment before it went is cut short even when its log says the turn ended", async () => {
  const v = sidebar();
  await killed(v, FINISHED_LOG, [running("t1", ID, { status: "working" })]);
  await pass(v, LEFT_FOR_MS);
  assert.equal(stoppedRows(v)[0].asleep.cut, true);
});

test("a suspended agent (ctrl+z) shows a shell but its process is there: no mark, and no process list every second", async () => {
  const v = sidebar();
  await killed(v);
  world.processes = AGENT_ALIVE;
  for (let n = 0; n < 60; n++) await pass(v, 1000);
  assert.deepEqual([stoppedRows(v), askedProcesses()], [[], 1]);
  H.terminals = [running()];
  await pass(v, 1000);
  assert.deepEqual(v.listed().map((s) => Boolean(s.asleep)), [false]);
});

test("a process list that failed proves nothing", async () => {
  const v = sidebar();
  await killed(v);
  world.processes = "";
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v), []);
});

test("the owner's own command in that terminal hides nothing: the agent is gone all the same", async () => {
  const v = sidebar();
  await killed(v);
  H.terminals = [shellOnly(running(), { program: { key: "vim", name: "vim" }, foreground: { pid: 300, argv: ["vim"], cwd: "/tmp" } })];
  world.processes = `${ONLY_SHELL}\n300 ${SHELL_PID} vim notes`;
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v).map((s) => [s.id, s.cwd]), [[ID, FOLDER]]);
});

test("an agent raised by hand in the same terminal is one live session again", async () => {
  const v = sidebar();
  await killed(v);
  await pass(v, LEFT_FOR_MS);
  H.terminals = [running()];
  world.processes = AGENT_ALIVE;
  await pass(v, 1000);
  assert.deepEqual(v.listed().map((s) => [s.id, s.address, Boolean(s.asleep)]), [[ID, "t1", false]]);
});

test("an agent back within seconds (a restart by hand) is never marked", async () => {
  const v = sidebar();
  await killed(v);
  H.terminals = [running()];
  await pass(v, 3000);
  await pass(v, LEFT_FOR_MS * 2);
  assert.deepEqual([stoppedRows(v), askedProcesses()], [[], 0]);
});

test("the chat's own restart for another model is not a stop while it is held", async () => {
  const v = sidebar();
  await killed(v);
  H.shared["patchbay.chat.restarting"] = { addr: "t1", tab: "tab-t1", until: world.now + 40000 };
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v), []);
  await pass(v, 40000);
  assert.equal(stoppedRows(v).length, 1, "a restart that failed is a stop");
});

test("a session Patchbay itself is closing or putting to sleep is not marked", async () => {
  const v = sidebar();
  v.closing = new Set([ID]);
  await killed(v);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v), []);
});

test("a tab the owner closed takes its session with it, as before", async () => {
  const v = sidebar();
  H.terminals = [running()];
  await pass(v);
  H.terminals = [];
  await pass(v, 1000);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual([v.listed(), H.hcs, askedProcesses()], [[], [], 0]);
});

test("/clear and another conversation in the same terminal leave the old one alone; a kill marks only the last", async () => {
  const v = sidebar();
  H.terminals = [running()];
  await pass(v);
  v.store = { ...v.store, records: { ...v.store.records, [OTHER]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, agent: "claude" } } };
  await killed(v, FINISHED_LOG, [running("t1", OTHER)]);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v).map((s) => s.id), [OTHER]);
});

test("the owner's /exit erases Revive's labels: the place kept in the record still finds the session", async () => {
  const v = sidebar();
  await killed(v);
  H.terminals = [shellOnly(running("t1", null))];
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v).map((s) => s.id), [ID]);
});

test("the record may have been made without its agent: the place notes which agent sits there", async () => {
  const v = sidebar({ [ID]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0 } });
  await killed(v);
  H.terminals = [shellOnly(running("t1", null))];
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v).map((s) => [s.id, s.agent]), [[ID, "claude"]]);
});

test("an agent that died while Patchbay was not running is found at its start, with the time Herdr keeps", async () => {
  const v = sidebar();
  const diedAt = START - 3600000;
  Object.assign(world, { processes: ONLY_SHELL, core: { state: "live", status_ms: diedAt + 7200000 } });
  H.terminals = [shellOnly(running())];
  await pass(v);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v).map((s) => [s.id, s.asleep.at]), [[ID, diedAt + 7200000]]);
});

test("after a reboot the shell is another one and Revive is about to resume: it is given its time first", async () => {
  const v = sidebar();
  world.processes = "900 1 /bin/zsh -l";
  H.terminals = [shellOnly(running("t1", ID, { pid: 900 }))];
  await pass(v);
  await pass(v, REVIVE_WAIT_MS - 1000);
  assert.deepEqual([stoppedRows(v), askedProcesses()], [[], 0]);
  await pass(v, 1000);
  assert.equal(stoppedRows(v).length, 1, "nobody resumed it");
});

test("a terminal that has lost its conversation to another one does not bring it back when that other is closed", async () => {
  const v = sidebar();
  await killed(v);
  await pass(v, LEFT_FOR_MS);
  const old = shellOnly(running());
  H.terminals = [old, running("t2", ID, { created_ms: 9 })];
  await pass(v, 1000);
  H.terminals = [old];
  await pass(v, 1000);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(v.listed(), []);
});

test("a closed (archived) session, a session on another machine and a branch beside are left alone", async () => {
  const archived = sidebar({ [ID]: { position: "tab", archived: true, archivedAt: START, seenAt: 0, dismissedAt: 0, agent: "claude" } });
  const cases = [[archived, shellOnly(running())], [sidebar(), shellOnly(running("mini/t1"))], [sidebar(), shellOnly(running("t1", ID, { parent: "t0" }))]];
  for (const [v, term] of cases) {
    H.terminals = [term, { ...term, address: "t0", parent: null, labels: {} }];
    world.processes = ONLY_SHELL;
    await pass(v);
    await pass(v, LEFT_FOR_MS);
    assert.deepEqual(stoppedRows(v), []);
  }
});

test("many at once cost one process list", async () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `0a1b2c3d-2222-4222-8333-44445555777${n}`);
  const v = sidebar({});
  await killed(v, CUT_LOG, ids.map((id, i) => running(`t${i + 1}`, id)));
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual([stoppedRows(v).length, askedProcesses()], [8, 1]);
});

test("a conversation with nothing said has no log and nothing to continue: it goes as before", async () => {
  const v = sidebar();
  await killed(v, null);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v), []);
});

test("an agent that was the terminal's only program takes the terminal along: its exit tells a death from a closing", async () => {
  for (const [core, count] of [[{ state: "finished", reason: "exited", exit_code: 143 }, 1], [{ state: "finished", reason: "killed", exit_code: 1 }, 0], [{ state: "finished", reason: "exited", exit_code: 0 }, 0], [null, 0]]) {
    resetWorld();
    const v = sidebar();
    H.terminals = [running("t1", ID, { keep: false })];
    await pass(v);
    world.core = core;
    H.terminals = [];
    await pass(v, 1000);
    await pass(v, LEFT_FOR_MS);
    await pass(v, LEFT_FOR_MS);
    assert.deepEqual([stoppedRows(v).length, H.hcs.length], [count, 1], JSON.stringify(core));
  }
});

test("a woken Codex whose first process gives way to another, still without its conversation id, is not shown stopped beside", async () => {
  const v = sidebar({ [ID]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, agent: "codex", seat: "t1@5", asleepAt: START, asleepSnap: { agent: "codex", cwd: FOLDER, name: "Отчёт", stopped: { cut: false } } } });
  v.knownKeys = new Set(["codex"]);
  const codex = (pid, argv) => running("t2", null, { created_ms: 9, program: { key: "codex", name: "Codex", agent: true }, foreground: { pid, argv, cwd: FOLDER } });
  const old = shellOnly(running("t1", ID));
  world.processes = ONLY_SHELL;
  H.terminals = [old, codex(300, ["/bin/zsh", "-lic", "codex"])];
  await pass(v);
  v.store = { ...v.store, records: { ...v.store.records, "t-t2-300": { ...v.store.records["t-t2-300"], parkedFrom: ID } } };
  H.terminals = [old, codex(301, ["codex", "resume", ID])];
  await pass(v, 1000);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(v.listed().map((s) => s.id), ["t-t2-301"]);
  v.pids = { 301: ID };
  await pass(v, 1000);
  assert.deepEqual(v.listed().map((s) => [s.id, s.address, Boolean(s.asleep)]), [[ID, "t2", false]]);
});

test("opened elsewhere, the conversation leaves the old terminal's memory once, so a reboot does not raise a second copy there", async () => {
  const v = sidebar();
  await killed(v);
  await pass(v, LEFT_FOR_MS);
  H.hcs.length = 0;
  H.terminals = [shellOnly(running()), running("t2", ID, { created_ms: 9 })];
  world.processes = AGENT_ALIVE;
  await pass(v, 1000);
  await pass(v, 1000);
  assert.deepEqual(H.hcs, [["label", "t1", "revive.session="]]);
});

test("two open copies of one conversation and an agent raised in place keep their labels", async () => {
  const v = sidebar();
  H.terminals = [running(), running("t2", ID, { created_ms: 9 })];
  await pass(v);
  await pass(v, 1000);
  assert.deepEqual(H.hcs, []);
});

test("the launch flags are kept with the place: after a reboot the terminal itself no longer tells them", async () => {
  const v = sidebar();
  H.terminals = [running("t1", null)];
  v.pids = { 200: ID };
  await pass(v);
  v.lastRuns = null;
  Object.assign(world, { processes: "900 1 /bin/zsh -l", log: closedIn(FINISHED_LOG, "bypassPermissions"), core: { status_ms: START + 60000 }, writtenAt: START + 60000 });
  H.terminals = [shellOnly(running("t1", null, { pid: 900, argv: ["/bin/zsh", "-l"] }))];
  v.store = parseStore(serializeStore(v.store), null);
  await pass(v, 1000);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(resumeRequestOf(ID, v.store.records[ID]).flags, ["--dangerously-skip-permissions", "--model", "haiku"]);
});

test("a coordinator that stopped stays its world's coordinator, and its world opens it instead of starting another", async () => {
  const cwd = "/h/.herdr/coordinators/w1";
  const v = sidebar({ [ID]: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, agent: "claude", coordinates: "w1" } });
  await killed(v);
  await pass(v, LEFT_FOR_MS);
  const [s] = stoppedRows(v);
  assert.deepEqual([s.coordinates, s.worldId, s.projectId, s.program.coordinator], ["w1", "w1", null, true], cwd);
  const opened = [];
  v.open = (target) => opened.push(target.id);
  v.coordinator("w1", {});
  assert.deepEqual(opened, [ID]);
});

test("a conversation left by a clean slate did not stop: the agent runs on in its terminal under a new one, and the record moves there", async () => {
  const v = sidebar();
  H.terminals = [running("t1", ID)];
  await pass(v);
  H.terminals = [running("t1", OTHER)];
  for (const ms of [1000, LEFT_FOR_MS, REVIVE_WAIT_MS]) await pass(v, ms);
  assert.deepEqual([stoppedRows(v), Object.keys(v.store.records), v.listed().map((s) => [s.id, s.name])], [[], [OTHER], [[OTHER, "Отчёт"]]]);
  H.terminals = [shellOnly(running("t1", OTHER))];
  world.processes = ONLY_SHELL;
  await pass(v, 1000);
  await pass(v, LEFT_FOR_MS);
  assert.deepEqual(stoppedRows(v).map((s) => s.id), [OTHER]);
});

async function flagsOfBlockedAndClosed(mode) {
  const v = sidebar({ [ID]: { position: "tab", archived: false, seenAt: 1, dismissedAt: 0, agent: "claude", name: "Topic", talk: true, parkedAt: START, parkedReason: "Later" } });
  const flags = ["--dangerously-skip-permissions", "--model", "haiku", "--allowedTools", "Bash(patchbay-ask *)", "Bash(patchbay-report *)"];
  H.terminals = [running("t1", ID, { foreground: { pid: 200, argv: ["claude", ...flags], cwd: FOLDER } })];
  await pass(v);
  v.sessions = () => [{ id: ID, agent: "claude", name: "Topic", cwd: FOLDER, state: "idle", projectId: "p1" }];
  v.logs.set(ID, { read: true, facts: { running: { mode } } });
  await v.keepRecords();
  H.terminals = [];
  const record = parseStore(serializeStore(v.store), null).records[ID];
  return resumePlan(resumeRequestOf(ID, record), CONFIG, PROGRAMS).agentArgv;
}

test("a blocked session whose tab was closed comes back with its model and allowed commands; its mode is kept only when it is narrower than manual", async () => {
  const REST = ["--model", "haiku", "--allowedTools", "Bash(patchbay-ask *)", "Bash(patchbay-report *)", "--resume", ID];
  assert.deepEqual(await flagsOfBlockedAndClosed("bypassPermissions"), ["claude", "--permission-mode", "manual", ...REST], "narrowed with shift+tab, the log of a living session does not tell");
  assert.deepEqual(await flagsOfBlockedAndClosed("plan"), ["claude", "--permission-mode", "plan", ...REST]);
  assert.deepEqual(await flagsOfBlockedAndClosed(undefined), ["claude", "--permission-mode", "manual", ...REST]);
});
