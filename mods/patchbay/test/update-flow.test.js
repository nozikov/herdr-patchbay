import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { parseConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";
import { isAsleepRecord } from "../lib/asleep-store.js";
import { updateFailed, updateLeftOf } from "../lib/update-left.js";
import { UPDATE_EVERY_MS, UPDATE_QUIET_MS } from "../lib/update-rules.js";

const { default: Patchbay } = await import("../main.js");
const { CHAT_RESTARTS, CHAT_WROTE, HISTORY_START, REPORTS_SENDING, SLATES, UPDATE_LEAD } = await import("../roles/shared.js");

const { lookBeforeMenu, readVersions, updatesFor, versionsOf } = await import("../roles/update-versions.js");

const NOW = Date.UTC(2026, 11, 30, 10);
const LONG_AGO = NOW - UPDATE_QUIET_MS - 60000;
const ID = "0a1b2c3d-2222-4222-8333-444455556661";
const OLD_PID = 10, NEW_PID = 20;
const app = mkdtempSync(join(tmpdir(), "pb-update-"));
const drafts = join(app, "data/patchbay/chat-drafts");
const rule = "─".repeat(20);
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const CONFIG = { ...parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "p1", name: "Proj", folder: "/h/p1" }] }] }), "/h"), language: "en" };
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => { mock.timers.reset(); rmSync(app, { recursive: true, force: true }); });

let clock, view, session, desk;

const AGENT_ARGV = ["claude", "--model", "opus", "--dangerously-skip-permissions"];
const frontOf = { agent: () => ({ argv: desk.argv, pid: desk.pid }), shell: () => ({ argv: ["/bin/zsh", "-li"], pid: 5 }) };

function terminalNow() {
  return { address: "t1", state: desk.front === "gone" ? "ended" : "live", pid: 5, argv: ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...AGENT_ARGV],
    foreground: frontOf[desk.front]?.(), status: desk.front === "agent" ? { state: desk.state } : null, status_ms: desk.statusAt, labels: { "herdr.tab": "tab1" } };
}

function hcNow([verb, , ...rest]) {
  if (verb === "get") return ok(JSON.stringify(terminalNow()));
  if (verb === "keys") { desk.keys.push(rest.at(-1)); desk.litter = ""; }
  if (verb === "read" && desk.asks) return ok(QUESTION);
  if (verb === "read") return ok(desk.front === "agent" ? ["done", rule, `❯ ${desk.box}`, rule, "  ⏵⏵ bypass permissions on (shift+tab to cycle)"].join("\n") : `~/x\n❯${desk.litter}`);
  if (verb === "send") {
    desk.typed.push(rest.at(-1));
    if (desk.opens) Object.assign(desk, { front: "agent", pid: NEW_PID, argv: ["claude", "--resume", ID], state: "idle", statusAt: Date.now() + 1, ...desk.back });
  }
  return ok();
}

const QUESTION = ["Resume this conversation?", "", "❯ Resume", "  Start a new conversation", "", "enter to confirm"].join("\n");

const isEnd = (command, args) => command === "sh" && args[2] === "patchbay-end";

function execNow(command, args) {
  if (command === "ps") return ok(desk.processes);
  if (isEnd(command, args)) {
    desk.killed.push(args[3]);
    if (!desk.dies) return { ...ok(), code: 1 };
    desk.front = desk.dies;
    return ok();
  }
  if (command === "sh" && args[1].includes("package.json")) {
    const row = (pid, version) => [pid, "Wed Dec 30 01:00:00 2026", `/h/.local/share/claude/versions/${version}`, "/h/.local/bin/claude", "1", desk.installed].join("\t");
    return ok(row(desk.pid, desk.pid === OLD_PID ? "2.1.356" : desk.installed));
  }
  return ok();
}

beforeEach(() => {
  mock.timers.setTime(NOW);
  resetHost({ home: join(app, "home"), appHome: app, programs: [{ key: "claude", name: "Claude", agent: true, run: ["claude"] }] });
  rmSync(drafts, { recursive: true, force: true });
  mkdirSync(drafts, { recursive: true });
  clock = hostClock();
  desk = { front: "agent", pid: OLD_PID, argv: AGENT_ARGV, state: "idle", statusAt: LONG_AGO, box: "", typed: [], keys: [], litter: "", killed: [], dies: "shell", opens: true, processes: `${OLD_PID} 5 claude`, installed: "2.1.358" };
  session = { id: ID, agent: "claude", address: "t1", tab: "tab1", name: "C", state: "seen", coordinates: "fw", worldId: "fw", shown: false, lastAt: LONG_AGO, turnAt: LONG_AGO, cwd: "/h/p1", children: [], program: { key: "claude" } };
  Object.defineProperty(H, "terminals", { configurable: true, get: () => [terminalNow()], set() {} });
  H.hcResult = hcNow;
  H.exec = execNow;
  view = Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", loaded: true, pidsOk: true, config: CONFIG, dirty: false, saving: false, pids: {}, boot: NOW - 60000,
    store: { version: 1, records: { [ID]: { coordinates: "fw", seenAt: LONG_AGO } } }, cleanSlates: new Map(),
    logs: new Map([[ID, { read: true, path: `/h/.claude/projects/-h-p1/${ID}.jsonl`, facts: { tasks: [] } }]]),
    sessions: () => (desk.front === "agent" ? [session] : []), request() {}, publish() {}, readCx: clock.cx,
    flush: async () => { view.dirty = false; view.saved = structuredClone(view.store.records[ID]); },
    tick() { view.live = desk.front === "agent" ? [{ id: ID, address: "t1", pid: desk.pid, agent: "claude", cwd: "/h/p1" }] : []; },
  });
  view.tick();
});

const record = () => view.store.records[ID];
const titles = () => H.notified.map((n) => n.title);
const say = (key, params) => t("en", key, params);

async function runs(body, ms = 200000) {
  let over = false;
  clock.cx.spawn(async (cx) => { try { await body(cx); } finally { over = true; } });
  for (let gone = 0; gone < ms && !over; gone += 500) await clock.advance(500);
  await clock.settle();
  assert.deepEqual(clock.failures, []);
  assert.ok(over, "the run is over");
}
const pass = () => runs((cx) => view.updatePass(cx));
const now = () => runs((cx) => view.updateNow(ID, cx));

test("after an hour of quiet the coordinator moves by itself: the same conversation, model and rights, in the same terminal", async () => {
  await pass();
  assert.deepEqual(desk.killed, [String(OLD_PID)]);
  assert.equal(desk.typed.length, 1);
  assert.match(desk.typed[0], /^cd \/h\/p1 && claude /);
  for (const kept of [`--resume ${ID}`, "--dangerously-skip-permissions", "--model opus"]) assert.ok(desk.typed[0].includes(kept), kept);
  assert.deepEqual([H.runs, titles(), updateLeftOf(record()), record().updatedAt >= NOW], [[], [], null, true]);
});

test("no restart when the version is the same, unknown, or the switch is off", async () => {
  desk.installed = "2.1.356";
  await pass();
  desk.installed = "";
  await pass();
  desk.installed = "2.1.358";
  view.config = { ...CONFIG, coordinator: { ...CONFIG.coordinator, autoUpdate: false } };
  await pass();
  assert.deepEqual([desk.killed, titles()], [[], []]);
});

test("at most one restart a day", async () => {
  record().updatedAt = NOW - UPDATE_EVERY_MS + 60000;
  await pass();
  assert.deepEqual(desk.killed, []);
  record().updatedAt = NOW - UPDATE_EVERY_MS - 60000;
  await pass();
  assert.equal(desk.killed.length, 1);
});

const NOT_NOW = {
  "it works": () => { session.state = "working"; },
  "it asks": () => { session.state = "waiting"; },
  "a question is open": () => { view.logs.get(ID).facts.pendingAsk = true; },
  "a subagent works": () => { view.logs.get(ID).facts.tasks = [{ id: "a" }]; },
  "a command is left in the background": () => { session.commands = 1; },
  "a command runs under the process": () => { desk.processes += `\n99 ${OLD_PID} /bin/zsh -c source /h/shell-snapshots/s.sh && sleep 900`; },
  "the process is not in the list": () => { desk.processes = ""; },
  "it is blocked by the owner": () => { Object.assign(record(), { parkedAt: NOW, parkedReason: "wait" }); },
  "there is text in the box": () => { desk.box = "do not forget"; },
  "the box cannot be read": () => { H.hcResult = (args) => (args[0] === "read" ? ok("?") : hcNow(args)); },
  "there is a draft in the chat": () => writeFileSync(join(drafts, `${ID}.json`), "{}"),
  "the owner has just written": () => { H.shared[CHAT_WROTE] = { t1: NOW - 1000 }; },
  "a clean slate runs": () => { view.cleanSlates.set("t1", { id: ID, address: "t1", until: NOW + 60000 }); },
  "a report is being typed in": () => { H.shared[REPORTS_SENDING] = { t1: NOW - 1000 }; },
  "the chat restarts the agent for another model": () => { H.shared[CHAT_RESTARTS] = { addr: "t1", tab: "tab1", until: NOW + 1000000 }; },
  "its log is not read yet": () => { view.logs.set(ID, { read: false, facts: null }); },
  "another window of Herdr moves it": () => { H.shared[UPDATE_LEAD] = { run: { token: "other", at: NOW } }; },
  "the conversation is open twice": () => { view.live = [...view.live, { ...view.live[0], address: "t2" }]; },
};

for (const [when, happens] of Object.entries(NOT_NOW)) {
  test(`left alone, and an asked update says why, when ${when}`, async () => {
    happens();
    await pass();
    assert.deepEqual([desk.killed, desk.typed, titles(), isAsleepRecord(record())], [[], [], [], false]);
    await now();
    assert.deepEqual([desk.killed, desk.typed, H.notified.length, isAsleepRecord(record())], [[], [], 1, false]);
    assert.ok(H.notified[0].body);
  });
}

test("by itself it also waits for an hour of quiet and for the owner to look elsewhere; an asked update does not", async () => {
  session.lastAt = NOW - UPDATE_QUIET_MS + 60000;
  await pass();
  Object.assign(session, { lastAt: LONG_AGO, shown: true });
  await pass();
  assert.deepEqual(desk.killed, []);
  await now();
  assert.equal(desk.killed.length, 1);
});

test("an ordinary session is never restarted by itself, only when asked", async () => {
  session.coordinates = undefined;
  await pass();
  assert.deepEqual(desk.killed, []);
  await now();
  assert.equal(desk.killed.length, 1);
});

test("a pass looks at one session of an agent no coordinator runs, so a later replacement of its program is known", async () => {
  session.coordinates = undefined;
  await pass();
  assert.deepEqual(H.execs.filter(([command, args]) => command === "sh" && args[1].includes("package.json")).map(([, args]) => args.slice(4)), [[String(OLD_PID)]]);
});

test("while it moves, messages and reports are held and nothing opens the conversation a second time", async () => {
  let held = null;
  const swap = H.exec;
  H.exec = (command, args) => {
    if (isEnd(command, args)) {
      const [slate] = H.shared[SLATES];
      held = { phase: slate.phase, to: slate.to, restart: H.shared[CHAT_RESTARTS].addr, saved: isAsleepRecord(view.saved), slept: isAsleepRecord(record()) };
      view.parkResume(ID);
    }
    return swap(command, args);
  };
  await now();
  assert.deepEqual(held, { phase: "update", to: "2.1.358", restart: "t1", saved: true, slept: true });
  assert.equal(H.shared[HISTORY_START], undefined);
  assert.deepEqual([view.cleanSlates.size, H.shared[CHAT_RESTARTS].until], [0, 0]);
});

test("a clean line gets no clearing key", async () => {
  await now();
  assert.deepEqual([desk.keys.includes("ctrl+u"), desk.typed.length], [false, 1]);
});

test("a line littered while the program was closing is cleared before the start is typed", async () => {
  desk.litter = " M65;54;19M";
  await now();
  assert.deepEqual([desk.keys.includes("ctrl+u"), desk.typed.length], [true, 1]);
});

test("words typed at the last moment keep the old process, and the day is not spent", async () => {
  const flush = view.flush;
  view.flush = async () => { desk.box = "wait"; await flush(); };
  await pass();
  assert.deepEqual([desk.killed, isAsleepRecord(record()), record().updatedAt ?? 0], [[], false, 0]);
});

test("a draft begun while the box was being checked keeps the old process", async () => {
  let reads = 0;
  H.hcResult = (args) => { if (args[0] === "read" && ++reads === 2) desk.box = "my draft"; return hcNow(args); };
  await now();
  assert.deepEqual([desk.killed, desk.box], [[], "my draft"]);
});

test("a report that began to be typed after the check keeps the old process", async () => {
  const flush = view.flush;
  view.flush = async () => { H.shared[REPORTS_SENDING] = { t1: Date.now() }; await flush(); };
  await now();
  assert.deepEqual([desk.killed, isAsleepRecord(record())], [[], false]);
});

test("closed, but Herdr does not answer: it is told as not opened with one more try, not as still running", async () => {
  H.hcResult = (args) => { if (args[0] === "get" && desk.killed.length) throw new Error("stopped"); return hcNow(args); };
  await now();
  assert.deepEqual([updateFailed(record()), isAsleepRecord(record()), titles()], [false, true, []]);
  await clock.advance(70000);
  assert.deepEqual([updateFailed(record()), isAsleepRecord(record()), titles()], [true, true, [say("update.failed.coordinator", { world: "Eastley" })]]);
});

test("one more try while the agent is in front after all, or while Herdr does not answer, opens no second copy", async () => {
  desk.opens = false;
  await now();
  H.hcResult = () => { throw new Error("stopped"); };
  await runs((cx) => view.updateRetry(ID, cx));
  assert.deepEqual([H.shared[HISTORY_START], updateFailed(record()), desk.typed.length], [undefined, true, 1]);
  H.hcResult = hcNow;
  Object.assign(desk, { front: "agent", pid: NEW_PID });
  view.sessions = () => [];
  await runs((cx) => view.updateRetry(ID, cx));
  await clock.advance(30000);
  assert.deepEqual([H.shared[HISTORY_START], updateLeftOf(record()), desk.typed.length], [undefined, null, 1]);
});

test("an agent that does not close stays as it was and is not tried again today", async () => {
  desk.dies = null;
  await pass();
  await pass();
  assert.deepEqual([desk.killed.length, desk.typed, isAsleepRecord(record()), titles()], [1, [], false, []]);
});

test("it did not open: the conversation is kept, the notice names the coordinator and offers one more try, nothing repeats by itself", async () => {
  desk.opens = false;
  await pass();
  assert.deepEqual([isAsleepRecord(record()), updateFailed(record())], [true, true]);
  assert.deepEqual(titles(), [say("update.failed.coordinator", { world: "Eastley" })]);
  assert.equal(H.notified[0].action.name, "patchbay.update-retry");
  mock.timers.tick(2 * UPDATE_EVERY_MS);
  await pass();
  assert.equal(desk.typed.length, 1);
  desk.opens = true;
  await runs((cx) => view.updateRetry(null, cx));
  assert.deepEqual([desk.typed.length, desk.typed[1], updateLeftOf(record()), H.runs], [2, desk.typed[0], null, []]);
});

test("the terminal closed together with the agent: one more try opens the conversation the way a sleeping one opens", async () => {
  desk.dies = "gone";
  mkdirSync(join(app, "work"), { recursive: true });
  await pass();
  assert.equal(updateFailed(record()), true);
  await runs((cx) => view.updateRetry(ID, cx));
  assert.deepEqual([H.shared[HISTORY_START].id, H.shared[HISTORY_START].kind], [ID, "resume"]);
});

function cutShort(front) {
  desk.front = front;
  view.tick();
  Object.assign(record(), { asleepAt: NOW, asleepSnap: { agent: "claude", cwd: "/h/p1" }, updateLeft: { at: NOW, address: "t1", tab: "tab1", from: "1", to: "2.1.358", failed: false } });
}

test("a move cut short by a restart of Patchbay is told as not opened once the terminal shows it", async () => {
  cutShort("shell");
  view.updateTick(clock.cx);
  await clock.advance(6000);
  assert.deepEqual([updateFailed(record()), titles()], [false, []]);
  await clock.advance(20000);
  view.updateTick(clock.cx);
  assert.deepEqual([updateFailed(record()), titles().length], [true, 1]);
});

test("a move cut short after the agent came back is over without a word", async () => {
  cutShort("agent");
  view.updateTick(clock.cx);
  await clock.advance(9000);
  assert.deepEqual([updateLeftOf(record()), isAsleepRecord(record()), titles()], [null, false, []]);
});

for (const [as, back] of [["says so to Herdr", { asks: true, state: "blocked" }], ["looks at rest to Herdr", { asks: true, state: "idle" }]]) {
  test(`a question of the agent on the way back, when it ${as}, is neither a success nor a failure: words wait, the owner is told, the answer ends it`, async () => {
    desk.back = back;
    await now();
    assert.deepEqual(titles(), [say("update.asks.coordinator", { world: "Eastley" })]);
    assert.equal(H.notified[0].body, say("update.asks.body"));
    await clock.advance(600000);
    assert.deepEqual([titles().length, updateLeftOf(record()).asks, H.shared[SLATES].map((x) => [x.address, x.phase, x.asks, x.says])], [1, true, [["t1", "update", true, "Waits for your answer in the terminal. Messages go after it"]]]);
    Object.assign(desk, { asks: false, state: "idle" });
    await clock.advance(9000);
    assert.deepEqual([updateLeftOf(record()), isAsleepRecord(record()), H.shared[SLATES], titles().length], [null, false, [], 1]);
  });
}

test("the question left without an answer and the agent closed: it did not open", async () => {
  desk.back = { asks: true, state: "blocked" };
  await now();
  Object.assign(desk, { asks: false, front: "shell" });
  await clock.advance(30000);
  assert.deepEqual([updateFailed(record()), titles().at(-1)], [true, say("update.failed.coordinator", { world: "Eastley" })]);
});

test("another window that took the lead before the signal keeps the old process", async () => {
  const flush = view.flush;
  view.flush = async () => { H.shared[UPDATE_LEAD] = { run: { token: "other", at: Date.now() } }; await flush(); };
  await now();
  assert.deepEqual([desk.killed, titles()], [[], [say("update.no.another")]]);
});

test("a version it once moved to is not tried again by itself, even if it still runs another; a newer one and the owner's press are", async () => {
  await pass();
  const stays = () => { Object.assign(desk, { front: "agent", pid: OLD_PID, argv: AGENT_ARGV, killed: [] }); view.tick(); mock.timers.tick(2 * UPDATE_EVERY_MS); };
  stays();
  await pass();
  assert.deepEqual(desk.killed, []);
  desk.installed = "2.1.359";
  await pass();
  assert.equal(desk.killed.length, 1);
});

test("versions that could not be read this time stay as they were for the same process", async () => {
  desk.box = "wait";
  await pass();
  assert.equal(view.cliVersions.get(ID).installed, "2.1.358");
  H.exec = (command, args) => { if (args[1]?.includes?.("package.json")) throw new Error("took too long"); return execNow(command, args); };
  await pass();
  assert.equal(view.cliVersions.get(ID).installed, "2.1.358");
});

test("the computer slept in the middle: the move goes on instead of being told as not opened", async () => {
  const swap = H.exec;
  H.exec = (command, args) => {
    const done = swap(command, args);
    if (isEnd(command, args)) mock.timers.tick(5 * 3600000);
    return done;
  };
  await now();
  assert.deepEqual([desk.typed.length, updateLeftOf(record()), titles()], [1, null, []]);
});

test("the computer slept right after the start was typed: the shell seen once is not a failure", async () => {
  desk.opens = false;
  H.hcResult = (args) => {
    const done = hcNow(args);
    if (args[0] === "send") { mock.timers.tick(5 * 3600000); desk.lateAt = Date.now() + 2000; }
    if (desk.lateAt && Date.now() >= desk.lateAt) Object.assign(desk, { front: "agent", pid: NEW_PID, state: "idle", lateAt: 0 });
    return done;
  };
  await now();
  assert.deepEqual([updateLeftOf(record()), titles()], [null, []]);
});

test("a coordinator the owner leads is not moved by itself, only when asked", async () => {
  record().starredAt = NOW;
  await pass();
  assert.deepEqual(desk.killed, []);
  await now();
  assert.equal(desk.killed.length, 1);
});

test("after a reload in the middle of a question the watch waits out the mark of the view that is gone and goes on by itself", async () => {
  desk.back = { asks: true, state: "blocked" };
  desk.asks = true;
  cutShort("agent");
  record().updateLeft.asks = true;
  H.shared[UPDATE_LEAD] = { [ID]: { token: "gone", at: Date.now() } };
  view.updateTick(clock.cx);
  assert.equal(H.shared[SLATES].length, 1);
  Object.assign(desk, { asks: false, state: "idle" });
  await clock.advance(20000);
  assert.equal(updateLeftOf(record()).asks, true);
  await clock.advance(20000);
  assert.deepEqual([updateLeftOf(record()), H.shared[SLATES]], [null, []]);
});

test("another conversation in the terminal the session was to come back to: the old one sleeps and can be opened, it is not lost", async () => {
  cutShort("agent");
  view.tick = () => { view.live = [{ id: "0a1b2c3d-3333-4222-8333-444455556662", address: "t1", pid: NEW_PID, agent: "claude", cwd: "/h/p1" }]; };
  view.tick();
  view.updateTick(clock.cx);
  await clock.advance(30000);
  assert.deepEqual([isAsleepRecord(record()), updateLeftOf(record()), titles(), H.shared[SLATES]], [true, null, [], []]);
});

test("cut short before the signal: the old process goes on, and the version is still to be moved to", async () => {
  cutShort("agent");
  record().updateLeft.pid = OLD_PID;
  view.updateTick(clock.cx);
  await clock.advance(30000);
  assert.deepEqual([isAsleepRecord(record()), record().updatedTo, titles()], [false, undefined, []]);
  mock.timers.tick(2 * UPDATE_EVERY_MS);
  await pass();
  assert.deepEqual(desk.killed, [String(OLD_PID)]);
});

test("back and already at work counts as back", async () => {
  cutShort("agent");
  desk.state = "working";
  view.updateTick(clock.cx);
  await clock.advance(9000);
  assert.equal(updateLeftOf(record()), null);
});

test("two windows tell one failure once", async () => {
  cutShort("shell");
  const other = Object.assign(Object.create(Patchbay.prototype), { ...view, store: structuredClone(view.store), cleanSlates: new Map() });
  view.updateTick(clock.cx);
  other.updateTick(clock.cx);
  await clock.advance(120000);
  assert.deepEqual([updateFailed(record()), updateFailed(other.store.records[ID]), titles().length], [true, true, 1]);
});

test("on a slow computer the run is not watched as cut short while it goes on, and the question is told once", async () => {
  desk.back = { asks: true, state: "idle" };
  H.hcResult = (args) => { mock.timers.tick(3000); return hcNow(args); };
  let over = false;
  clock.cx.spawn(async (cx) => { await view.updateNow(ID, cx); over = true; });
  for (let i = 0; i < 400 && !over; i++) { await clock.advance(500); view.updateTick(clock.cx); }
  await clock.advance(20000);
  assert.deepEqual([over, titles(), desk.killed.length, desk.typed.length], [true, [say("update.asks.coordinator", { world: "Eastley" })], 1, 1]);
});

test("no clean slate is begun over a question on the way back", async () => {
  desk.back = { asks: true, state: "idle" };
  await now();
  const sent = desk.typed.length;
  view.cleanSlate(ID, clock.cx);
  await clock.advance(5000);
  assert.deepEqual([desk.typed.length, view.cleanSlates.size], [sent, 0]);
});

test("facts of a log that is still being read are not trusted: the button says so and ends nothing", async () => {
  view.logs.set(ID, { ...view.logs.get(ID), read: false });
  await now();
  assert.deepEqual([desk.killed, titles()], [[], [say("update.no.unread")]]);
});

test("a new conversation begun in answer to the question at once: nothing failed, reports go on, the old one sleeps", async () => {
  const tick = view.tick;
  view.tick = () => { tick(); if (desk.pid === NEW_PID) view.live = view.live.map((a) => ({ ...a, id: "0a1b2c3d-3333-4222-8333-444455556662" })); };
  H.hcResult = (args) => { view.tick(); return hcNow(args); };
  await now();
  assert.deepEqual([isAsleepRecord(record()), updateLeftOf(record()), titles(), H.shared[SLATES]], [true, null, [], []]);
});

test("one more try right after a reload, while the mark of the view that is gone still stands, says so and is not silent", async () => {
  cutShort("shell");
  record().updateLeft.failed = true;
  H.shared[UPDATE_LEAD] = { run: { token: "gone", at: Date.now() } };
  await runs((cx) => view.updateRetry(ID, cx));
  assert.deepEqual([titles(), desk.typed], [[say("update.no.another")], []]);
});

test("a slow start is not a question", async () => {
  desk.back = { asks: true, state: null };
  H.hcResult = (args) => {
    if (desk.asks && Date.now() - desk.statusAt > 25000) Object.assign(desk, { asks: false, state: "idle" });
    return hcNow(args);
  };
  await now();
  assert.deepEqual([desk.asks, titles(), updateLeftOf(record())], [false, [], null]);
});

test("a first look at the versions that was cut short is not remembered as an unknown version", async () => {
  H.exec = (command, args) => (command === "sh" && args[1].includes("package.json") ? new Promise((_, no) => { no(new Error("timeout")); }) : execNow(command, args));
  await readVersions(view, [session]);
  assert.equal(versionsOf(view, ID), null);
  H.exec = execNow;
  await lookBeforeMenu(view, session);
  assert.equal(versionsOf(view, ID).running, "2.1.356");
});

test("the line under the coordinator's chat comes with its session, in the owner's language, and only while versions differ", async () => {
  view.config = { ...view.config, language: "ru" };
  await readVersions(view, [session]);
  assert.deepEqual([...updatesFor(view, [session])], [[ID, { from: "2.1.356", to: "2.1.358", says: "Установлена 2.1.358, здесь 2.1.356", act: "Обновить сейчас" }]]);
  desk.installed = "2.1.356";
  await readVersions(view, [session]);
  assert.equal(updatesFor(view, [session]).size, 0);
});
