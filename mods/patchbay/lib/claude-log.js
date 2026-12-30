import { currentActivity, steady } from "./activity.js";
import { stampTime } from "./log-time.js";
import { blocks, textOf, endsWithThinking, askQuestion, toolSummary, toolActivity, createdPaths, humanText, CREATED_KEEP } from "./claude-tools.js";
import { noteOwner, ownChatFact } from "./owner-words.js";
import { launchBook } from "./claude-tasks.js";
import { nothingRun, runningAfter } from "./claude-running.js";

function newState() {
  return {
    records: 0, cwd: "", branch: null, title: null,
    firstAt: 0, lastAt: 0, lastUserAt: 0, ownerAt: 0, lastAssistantAt: 0, turns: 0,
    lastAssistantText: "",
    messageId: null,
    messageText: [],
    ask: new Map(),
    tools: new Map(),
    createdFiles: [],
    open: new Map(),
    lastKind: "other",
    turnState: null,
    context: null,
    inputs: 0,
    running: nothingRun(),
  };
}

const FROM_BACKGROUND = "task-notification";
const INTERRUPTED = /^\s*\[Request interrupted by user/;
const isTurnEnd = (rec) => rec.type === "system" && rec.subtype === "turn_duration" && rec.isSidechain !== true;

function turnAfterReply(s, rec) {
  const stop = rec.message?.stop_reason ?? null;
  if (stop === null) return s.turnState;
  return stop === "tool_use" ? "running" : "ended";
}

function turnAfterInput(s, rec, human) {
  const content = rec.message?.content;
  if (INTERRUPTED.test(textOf(content))) return "ended";
  const continues = human || rec.origin?.kind === FROM_BACKGROUND || blocks(content).some((b) => b && b.type === "tool_result");
  return continues ? "running" : s.turnState;
}

const turnAfter = (s, rec, human) => (rec.type === "assistant" ? turnAfterReply(s, rec) : turnAfterInput(s, rec, human));

export function recordOf(line) {
  if (!line.trim()) return null;
  let rec;
  try { rec = JSON.parse(line); } catch { return null; }
  return rec && typeof rec === "object" ? rec : null;
}

function noticed(rec, book) {
  if (rec.type === "queue-operation") {
    if (rec.operation === "enqueue") book.notice(rec.content);
  } else if (rec.type === "attachment") {
    const a = rec.attachment;
    if (a?.type === "queued_command" && a.commandMode === FROM_BACKGROUND) book.notice(typeof a.prompt === "string" ? a.prompt : textOf(a.prompt));
  } else if (rec.type === "user" && rec.isSidechain !== true) {
    const said = textOf(rec.message?.content);
    if (rec.origin?.kind === FROM_BACKGROUND || /^\s*<task-notification>/.test(said)) book.notice(said);
  }
}

function handledAsNoticeOrTitle(rec, book, s) {
  noticed(rec, book);
  if (rec.type === "queue-operation" || rec.type === "attachment") return true;
  if (rec.type === "ai-title") {
    if (typeof rec.aiTitle === "string" && rec.aiTitle) s.title = rec.aiTitle;
    return true;
  }
  return false;
}

const isCompaction = (rec) => rec.type === "system" && rec.subtype === "compact_boundary";
const isTypedMidTurn = (rec) => rec.type === "attachment" && rec.attachment?.type === "queued_command" && rec.attachment.commandMode === "prompt";
const holdsResults = (rec) => blocks(rec.message?.content).some((b) => b?.type === "tool_result");
const isInput = (rec, human) => rec.type === "user" && (human || (rec.origin?.kind === "human" && !holdsResults(rec)));

const byPerson = (origin) => origin?.kind === undefined || origin.kind === "human";

function noteTyped(s, rec, at) {
  if (rec.type === "user" && byPerson(rec.origin) && !holdsResults(rec)) noteOwner(s, textOf(rec.message?.content), at);
}

function typedMidTurn(s, rec) {
  s.inputs++;
  const { prompt, origin } = rec.attachment;
  if (byPerson(origin) && rec.isSidechain !== true) noteOwner(s, typeof prompt === "string" ? prompt : textOf(prompt), Date.parse(rec.timestamp));
}

function contextOf(rec) {
  const u = rec.message?.usage ?? {};
  const used = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0);
  return Number.isFinite(used) && used > 0 ? used : null;
}

const isTurnRecord = (rec) => (rec.type === "user" || rec.type === "assistant")
  && rec.isSidechain !== true && rec.isMeta !== true && rec.isCompactSummary !== true && rec.promptSource !== "sdk";

function stamp(s, rec) {
  s.records++;
  if (typeof rec.cwd === "string" && rec.cwd) s.cwd = rec.cwd;
  if (typeof rec.gitBranch === "string" && rec.gitBranch) s.branch = rec.gitBranch;
  return stampTime(s, rec.timestamp);
}

function opened(s, bs, at, book) {
  s.lastKind = endsWithThinking(bs) ? "thinking" : "other";
  for (const b of bs) {
    if (!b || b.type !== "tool_use") continue;
    book.launch(b, at);
    const a = toolActivity(b);
    if (a) s.open.set(b.id, a);
  }
}

function doing(s, rec, at, human, book) {
  const content = rec.message?.content;
  if (rec.type === "assistant") {
    opened(s, blocks(content), at, book);
  } else if (human) {
    s.lastKind = "user";
    s.open = new Map();
  } else {
    s.lastKind = "other";
    for (const b of blocks(content)) if (b && b.type === "tool_result") s.open.delete(b.tool_use_id);
  }
}

function received(s, rec, at, book) {
  book.launched(rec);
  const made = createdPaths(rec);
  if (made.length) {
    s.createdFiles = [...s.createdFiles, ...made.map((path) => ({ path, at: Number.isFinite(at) ? at : 0 }))].slice(-CREATED_KEEP);
  }
}

const messageIdOf = (rec) => (typeof rec.message?.id === "string" && rec.message.id ? rec.message.id : null);

function replied(s, rec, at) {
  const content = rec.message?.content;
  const id = messageIdOf(rec);
  if (!id || id !== s.messageId) { s.messageText = []; s.ask = new Map(); s.tools = new Map(); }
  s.messageId = id;
  s.context = contextOf(rec) ?? s.context;
  const text = textOf(content).trim();
  if (text) s.messageText.push(text);
  for (const b of blocks(content)) {
    if (!b || b.type !== "tool_use") continue;
    if (b.name === "AskUserQuestion") s.ask.set(b.id, askQuestion(b));
    else s.tools.set(b.id, toolSummary(b));
  }
  const turnEndedWithText = rec.message?.stop_reason === "end_turn" && s.messageText.length;
  if (turnEndedWithText) {
    s.lastAssistantText = s.messageText.join("\n");
    s.lastAssistantAt = Number.isFinite(at) ? at : 0;
  }
}

function asked(s, at) {
  s.turns++;
  if (Number.isFinite(at)) s.lastUserAt = at;
  s.ask = new Map();
  s.tools = new Map();
}

function answered(s, rec) {
  for (const b of blocks(rec.message?.content)) {
    if (b && b.type === "tool_result") { s.ask.delete(b.tool_use_id); s.tools.delete(b.tool_use_id); }
  }
}

const lastNonEmpty = (map) => { let v = null; for (const x of map.values()) if (x) v = x; return v; };
const newestOrNull = (map) => { let v = null; for (const x of map.values()) v = x; return v || null; };

function factsOf(s, sessionId, partial, settle, book) {
  if (!s.turns && !(partial && (s.records || s.title))) return null;
  return { id: sessionId, agent: "claude", cwd: s.cwd, branch: s.branch, title: s.title, firstAt: s.firstAt, lastAt: s.lastAt,
    lastAssistantText: s.lastAssistantText, lastAssistantAt: s.lastAssistantAt, lastUserAt: s.lastUserAt, ownerAt: s.ownerAt, ...ownChatFact(s), pendingAsk: s.ask.size > 0, turns: s.turns, turnState: s.turnState,
    askText: lastNonEmpty(s.ask), pendingTool: newestOrNull(s.tools), createdFiles: s.createdFiles, activity: currentActivity(s.open, s.lastKind, settle), tasks: book.tasks(),
    context: s.context, inputs: s.inputs, running: s.running };
}

export function claudeParser(sessionId, { partial = false } = {}) {
  const s = newState();
  const settle = steady();
  const book = launchBook();

  function push(line) {
    const rec = recordOf(line);
    if (!rec) return;
    s.running = runningAfter(s.running, rec);
    if (isTypedMidTurn(rec)) typedMidTurn(s, rec);
    if (handledAsNoticeOrTitle(rec, book, s)) return;
    if (isTurnEnd(rec)) s.turnState = "ended";
    if (isCompaction(rec)) s.context = null;
    if (!isTurnRecord(rec)) return;
    const at = stamp(s, rec);
    const human = rec.type !== "assistant" && humanText(rec) !== null;
    if (isInput(rec, human)) s.inputs++;
    noteTyped(s, rec, at);
    s.turnState = turnAfter(s, rec, human);
    doing(s, rec, at, human, book);
    if (rec.type === "user") received(s, rec, at, book);
    if (rec.type === "assistant") replied(s, rec, at);
    else if (human) asked(s, at);
    else if (s.ask.size || s.tools.size) answered(s, rec);
  }

  return { push, facts: () => factsOf(s, sessionId, partial, settle, book) };
}

export function parseClaudeLog(text, sessionId, options) {
  const p = claudeParser(sessionId, options);
  for (const line of String(text).split("\n")) p.push(line);
  return p.facts();
}
