import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { commandsLeft } from "../lib/commands-left.js";
import { claudeParser } from "../lib/claude-log.js";
import { liveAgents, liveSessions } from "../lib/live.js";
import { parseConfig } from "../lib/config.js";
import { sessionRows } from "../lib/jump.js";
import { sessionCards } from "../lib/parked.js";
import { rowLine } from "../lib/status-tree.js";
import { noteFinished, workingIds } from "../lib/finished.js";
import { dueToSleep } from "../lib/sleep-rules.js";
import { autoCleanRefusal, CLEAN_SLATE_AT } from "../lib/clean-slate-auto.js";
import { t } from "../lib/i18n.js";

const RECORDS = readFileSync(new URL("./fixtures/background/claude-command-left.jsonl", import.meta.url), "utf8").trim().split("\n");
const COMMAND_MOVED = 3, TURN_OVER = 5, WOKEN = 7, OVER_AGAIN = 9;
const ID = "c0000000-0000-4000-8000-000000000001";
const LEFT = "1 shell still running";
const CFG = parseConfig(JSON.stringify({ version: 1, language: "ru", worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "backend", folder: "/w/backend" }] }] }), "/h");
const EMPTY = { version: 1, records: {} };

function factsAfter(count) {
  const p = claudeParser(ID);
  for (const line of RECORDS.slice(0, count)) p.push(line);
  return p.facts();
}

function sessionAt(count, { msg = LEFT, status = "working", store = EMPTY, facts = factsAfter(count) } = {}) {
  const term = { address: "t1", state: "live", parent: null, status, report: { app: "claude-code", state: status, msg }, program: { key: "claude", agent: true },
    foreground: { argv: ["claude"], pid: 7, cwd: "/w/backend" }, labels: { "revive.session": ID, "herdr.tab": "tb1", "herdr.space": "sp1" } };
  const live = liveAgents([term], { agents: [{ address: "t1", status }], spaces: [{ id: "sp1", name: "backend", tabs: [{ id: "tb1", name: "x" }] }], pids: {} });
  return { live, session: liveSessions(live, { [ID]: facts }, store, { config: CFG, exists: () => true, now: Date.now() })[0] };
}

test("Claude's word counts only when it names nothing but commands; an agent, a step or a text of its own is not a rest", () => {
  assert.equal(commandsLeft(LEFT), 1);
  assert.equal(commandsLeft("12 shells still running"), 12);
  assert.equal(commandsLeft("1 shell, 2 monitors still running"), 3);
  for (const other of ["1 agent still running", "1 shell, 1 agent still running", "Running ls -la", "the 1 shell still running is slow", "", null, undefined, 5]) assert.equal(commandsLeft(other), 0, String(other));
});

test("a turn that is over with only a command left is finished and unread, though Herdr still says working", () => {
  const { session } = sessionAt(TURN_OVER);
  assert.equal(session.state, "done");
  assert.equal(session.commands, 1);
  assert.equal(session.rests, true);
});

test("once read it is free", () => {
  const { session } = sessionAt(TURN_OVER, { store: { version: 1, records: { [ID]: { position: "tab", seenAt: Date.parse("2026-12-25T09:40:00Z"), dismissedAt: 0 } } } });
  assert.equal(session.state, "idle");
  assert.equal(session.commands, 1);
});

test("either witness alone is not enough: a running turn, another word from Claude or no word at all keep it working", () => {
  for (const { session } of [sessionAt(COMMAND_MOVED), sessionAt(TURN_OVER, { msg: "Running tests" }), sessionAt(TURN_OVER, { msg: null }), sessionAt(TURN_OVER, { msg: "1 agent still running" })]) {
    assert.equal(session.state, "working");
    assert.equal(session.rests, undefined);
    assert.equal(session.commands, undefined);
  }
});

test("a command that ends wakes the agent: it works again, even while another command's word still stands, and then finishes anew", () => {
  assert.equal(sessionAt(WOKEN).session.state, "working");
  assert.equal(sessionAt(OVER_AGAIN).session.state, "done");
});

test("a helper still at work keeps the session working", () => {
  const facts = { ...factsAfter(TURN_OVER), tasks: [{ id: "a1", name: "Review" }] };
  const { session } = sessionAt(TURN_OVER, { facts });
  assert.equal(session.state, "working");
  assert.equal(session.rests, undefined);
});

test("a permission request still waits for the owner", () => {
  assert.equal(sessionAt(TURN_OVER, { status: "blocked" }).session.state, "waiting");
});

test("the finish is noted as any other", () => {
  const before = sessionAt(COMMAND_MOVED).session, after = sessionAt(TURN_OVER).session;
  const store = noteFinished({ version: 1, records: { [ID]: { position: "tab" } } }, [after], workingIds([before]), 777);
  assert.equal(store.records[ID].finishedAt, 777);
});

test("its line says what is left before the agent's last words", () => {
  const say = (k, p) => t("ru", k, p);
  const { session } = sessionAt(TURN_OVER);
  assert.equal(rowLine(session, say).line, `${t("ru", "chat.left.one", { n: 1 })}${t("ru", "sep")}The report is written.`);
  assert.equal(rowLine({ ...session, commands: 3 }, say).line.startsWith(t("ru", "chat.left.few", { n: 3 })), true);
  assert.equal(rowLine({ ...session, state: "idle", outcome: null }, say).line, t("ru", "chat.left.one", { n: 1 }));
});

test("the chat, the pane and the reports are told it rests; an ordinary session carries no such field", () => {
  const { live, session } = sessionAt(TURN_OVER);
  assert.equal(sessionRows([session], live, CFG)[0].rests, true);
  assert.equal(sessionCards([session], CFG)[0].rests, true);
  const busy = sessionAt(COMMAND_MOVED);
  assert.equal("rests" in sessionRows([busy.session], busy.live, CFG)[0], false);
  assert.equal("rests" in sessionCards([busy.session], CFG)[0], false);
});

test("a session with a live command never sleeps by itself and its coordinator starts no clean slate by itself", () => {
  const now = Date.now();
  const s = { id: ID, agent: "claude", address: "t1", state: "idle", lastAt: 1, startedFrom: null };
  const due = (x) => dueToSleep([x], EMPTY, { after: "h4", read: () => true, now }).length;
  assert.equal(due(s), 1);
  assert.equal(due({ ...s, commands: 1 }), 0);
  const lead = { ...s, coordinates: "fw", program: { key: "claude", coordinator: true } };
  const refusal = (x) => autoCleanRefusal({ on: true, session: x, facts: { context: CLEAN_SLATE_AT + 1, tasks: [] }, record: { seenAt: 5 }, now });
  assert.equal(refusal(lead), null);
  assert.equal(refusal({ ...lead, commands: 1 }), "helpers");
});
