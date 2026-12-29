import { act, toolAct, onFile, cmdLine, steady } from "./activity.js";
import { stampTime } from "./log-time.js";
import { textOf, blocks, endsWithThinking } from "./claude-tools.js";
import { recordOf } from "./claude-log.js";
import { baseFacts } from "./facts.js";
import { noteOwner } from "./owner-words.js";

const ENDED = new Set(["stop", "length", "error", "aborted", "deferred"]);

const activityOf = (b) => {
  const a = b.arguments && typeof b.arguments === "object" ? b.arguments : {};
  const name = String(b.name ?? "");
  const path = a.file_path ?? a.path ?? a.filePath;
  if (name === "bash" || name === "shell") return act("run", { cmd: cmdLine(a.command) });
  if (name === "read") return onFile("read", path);
  if (name === "write") return onFile("write", path);
  if (name === "edit" || name === "apply_patch") return onFile("edit", path);
  return toolAct(name);
};

function newState(sessionId) {
  return { id: sessionId ?? null, records: 0, cwd: "", title: null, firstAt: 0, lastAt: 0, lastUserAt: 0, ownerAt: 0,
    lastAssistantAt: 0, turns: 0, lastAssistantText: "", turnState: null, open: new Map(), lastKind: "other" };
}

function header(s, rec) {
  if (typeof rec.id === "string" && rec.id) s.id = rec.id;
  if (typeof rec.cwd === "string" && rec.cwd) s.cwd = rec.cwd;
}

function stopAfter(m, hasTool) {
  if (typeof m.stopReason === "string") return ENDED.has(m.stopReason) ? "ended" : "running";
  return hasTool ? "running" : "ended";
}

function readUser(s, m, at) {
  const said = textOf(m.content);
  if (!said.trim()) return;
  noteOwner(s, said, at);
  s.turns++;
  if (Number.isFinite(at)) s.lastUserAt = at;
  s.turnState = "running";
  s.lastKind = "user";
  s.open = new Map();
}

function readAssistant(s, m, at) {
  const bs = blocks(m.content);
  s.lastKind = endsWithThinking(bs) ? "thinking" : "other";
  const said = textOf(m.content).trim();
  if (said) {
    s.lastAssistantText = said;
    s.lastAssistantAt = Number.isFinite(at) ? at : 0;
  }
  s.turnState = stopAfter(m, bs.some((b) => b?.type === "toolCall"));
  for (const b of bs) if (b?.type === "toolCall") s.open.set(b.id, activityOf(b));
}

function message(s, rec, at) {
  const m = rec.message ?? {};
  if (m.role === "user") readUser(s, m, at);
  else if (m.role === "assistant") readAssistant(s, m, at);
  else if (m.role === "toolResult") { s.lastKind = "other"; s.open.delete(m.toolCallId); }
}

function push(s, line) {
  const rec = recordOf(line);
  if (!rec) return;
  if (rec.type === "session") { header(s, rec); return; }
  if (rec.type === "session_info") {
    if (typeof rec.name === "string" && rec.name) s.title = rec.name;
    return;
  }
  if (s.id === null) return;
  const at = stampTime(s, rec.timestamp);
  if (rec.type === "message") { s.records++; message(s, rec, at); }
}

function factsOf(s, partial, settle, agent) {
  if (s.id === null) return null;
  if (!s.turns && !(partial && (s.records || s.title))) return null;
  return baseFacts(s, agent, settle);
}

export function piParser(sessionId, { partial = false, agent = "pi" } = {}) {
  const s = newState(sessionId);
  const settle = steady();
  function takeLine(line) { push(s, line); }
  return { push: takeLine, facts: () => factsOf(s, partial, settle, agent) };
}

export function parsePiLog(text, sessionId, options) {
  const p = piParser(sessionId, options);
  for (const line of String(text).split("\n")) p.push(line);
  return p.facts();
}
