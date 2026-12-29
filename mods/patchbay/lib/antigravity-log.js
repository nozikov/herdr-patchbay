import { toolAct, act, onFile, cmdLine, steady } from "./activity.js";
import { stampTime } from "./log-time.js";
import { recordOf } from "./claude-log.js";
import { baseFacts } from "./facts.js";
import { noteOwner } from "./owner-words.js";

const TYPED_WORDS = /^\s*<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/;
const ASKED_IN_PLAN_MODE = /^\s*(?:<USER_REQUEST>\n?)?\/plan\b/;
const QUOTED = /^"[\s\S]*"$/;

function plain(value) {
  if (typeof value !== "string" || !QUOTED.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

const ACTIVITY_OF_TOOL = new Map([
  ["run_command", (args) => act("run", { cmd: cmdLine(plain(args.CommandLine)) })],
  ["read_file", (args) => onFile("read", plain(args.Path))],
  ["write_file", (args) => onFile("write", plain(args.Path))],
  ["edit_file", (args) => onFile("edit", plain(args.Path))],
]);

function activityOf(call) {
  const name = String(call?.name ?? "");
  return ACTIVITY_OF_TOOL.get(name)?.(call.args ?? {}) ?? toolAct(name);
}

const newState = (id) => ({ id, records: 0, cwd: "", firstAt: 0, lastAt: 0, lastUserAt: 0, ownerAt: 0, lastAssistantAt: 0, turns: 0,
  lastAssistantText: "", turnState: null, open: new Map(), lastKind: "other", mode: null });

function readPerson(s, rec, at) {
  noteOwner(s, TYPED_WORDS.exec(rec.content)?.[1] ?? rec.content, at);
  s.mode = ASKED_IN_PLAN_MODE.test(rec.content) ? "plan" : null;
  s.turns++;
  if (Number.isFinite(at)) s.lastUserAt = at;
  s.turnState = "running";
  s.lastKind = "user";
  s.open = new Map();
}

function readReply(s, rec, at) {
  const said = typeof rec.content === "string" ? rec.content.trim() : "";
  const calls = Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
  if (said) {
    s.lastAssistantText = said;
    s.lastAssistantAt = Number.isFinite(at) ? at : 0;
  }
  s.lastKind = "other";
  s.turnState = calls.length ? "running" : "ended";
  s.open = new Map(calls.map((call, i) => [rec.step_index + 1 + i, activityOf(call)]));
}

const READERS = new Map([
  ["USER_INPUT", readPerson],
  ["PLANNER_RESPONSE", readReply],
  ["GENERIC", (s, rec) => { s.open.delete(rec.step_index); }],
]);

function push(s, line) {
  const rec = recordOf(line);
  const read = READERS.get(rec?.type);
  if (!read) return;
  s.records++;
  read(s, rec, stampTime(s, rec.created_at));
}

export function antigravityParser(sessionId) {
  const s = newState(sessionId);
  const settle = steady();
  function takeLine(line) { push(s, line); }
  return { push: takeLine, facts: () => (s.records ? baseFacts(s, "antigravity", settle, { running: { mode: s.mode } }) : null) };
}
