import { recordOf } from "./claude-log.js";
import { textOf } from "./claude-tools.js";
import { humanText as codexPrompt, assistantText as codexReply } from "./codex-log.js";
import { knownId, codexIdOf } from "./session-id.js";

const CLAUDE_LOG_NAME = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const PERSON_START = String.raw`([^<]|<command-|<hc [^>]*/>|<pasted_content)`;
const CLAUDE_TALK = String.raw`"isSidechain":false,.*`;
const CLAUDE_PERSON = String.raw`"role":"user","content":("|\[\{"type":"text","text":")`;
const CLAUDE_REPLY = String.raw`"role":"assistant","content":\[\{"type":"text"`;
const CLAUDE_TEXT_MESSAGE = `${CLAUDE_TALK}(${CLAUDE_PERSON}${PERSON_START}|${CLAUDE_REPLY})`;
const CLAUDE_PERSON_MESSAGE = `${CLAUDE_TALK}${CLAUDE_PERSON}${PERSON_START}`;
const CODEX_START = String.raw`([^<#]|<command-|<hc [^>]*/>|<pasted_content)`;
const CODEX_TEXT_MESSAGE = String.raw`"role":"(user|assistant)","content":\[\{"type":"(input|output)_text","text":"` + CODEX_START;
const CODEX_PERSON_MESSAGE = String.raw`"role":"user","content":\[\{"type":"input_text","text":"` + CODEX_START;
const PI_LOG_NAME = /_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const PI_TEXT_MESSAGE = String.raw`"message":\{"role":"(user|assistant)"`;
const PI_PERSON_MESSAGE = String.raw`"message":\{"role":"user","content":("|\[\{"type":"text","text":")` + PERSON_START;
const ANTIGRAVITY_LOG_PATH = /\/brain\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/\.system_generated\/logs\/transcript_full\.jsonl$/;
const ANTIGRAVITY_WORDS = String.raw`(,"[a-z_]+":("[^"\\]*"|[0-9]+))*,"content":"[^"]`;
const ANTIGRAVITY_TEXT_MESSAGE = `"type":"(USER_INPUT|PLANNER_RESPONSE)"${ANTIGRAVITY_WORDS}`;
const ANTIGRAVITY_PERSON_MESSAGE = `"type":"USER_INPUT"${ANTIGRAVITY_WORDS}`;
const TYPED_WORDS = /^<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/;

const filled = (v) => (typeof v === "string" && v ? v : null);
const atOf = (timestamp) => { const at = Date.parse(timestamp); return Number.isFinite(at) ? at : null; };
const turn = (who, rec, text) => (text ? { who, at: atOf(rec.timestamp), text } : null);
const baseName = (path) => (typeof path === "string" ? path.split("/").pop() : "");
const emptyHead = () => ({ cwd: null, branch: null, title: null, sidechain: false });

const COMMAND_PART = /<command-(message|name|args)>([\s\S]*?)<\/command-\1>/g;
const COMMAND_START = "<command-";
const HC_NOTE_LINE = /^<hc\b[^>]*\/>[^\S\n]*(\n|$)/;
const PASTE_TAG = /<\/?pasted_content\b[^>]*>/g;
const HARNESS_TAG = /^<[A-Za-z][\w-]*(\s|>|\/>)/;
const JSON_START = /^[[{]/;

function commandText(text) {
  const parts = Object.fromEntries([...text.matchAll(COMMAND_PART)].map((m) => [m[1], m[2].trim()]));
  if (!parts.name) return null;
  const name = parts.name.startsWith("/") ? parts.name : `/${parts.name}`;
  return `${name} ${parts.args ?? ""}`.trim();
}

function isJsonBlob(text) {
  if (!JSON_START.test(text)) return false;
  try { JSON.parse(text); return true; } catch { return false; }
}

export function personText(raw) {
  const text = String(raw ?? "").trim().replace(HC_NOTE_LINE, "").replace(PASTE_TAG, "").trim();
  if (!text || isJsonBlob(text)) return null;
  if (text.startsWith(COMMAND_START)) return commandText(text);
  return HARNESS_TAG.test(text) ? null : text;
}

const isHistoryTurnRecord = (rec) => (rec.type === "user" || rec.type === "assistant")
  && rec.isSidechain !== true && rec.isMeta !== true && rec.isCompactSummary !== true;

function claudePersonText(rec) {
  const content = rec.message?.content;
  if (Array.isArray(content) && content.some((b) => b?.type === "tool_result")) return null;
  return personText(textOf(content));
}

function claudeTurn(line) {
  const rec = recordOf(line);
  if (!rec || !isHistoryTurnRecord(rec)) return null;
  if (rec.type === "assistant") return turn("agent", rec, textOf(rec.message?.content).trim());
  return turn("you", rec, claudePersonText(rec));
}

const LAUNCH_HOOKS = new Set(["SessionStart:startup", "SessionStart:resume"]);
const isLaunch = (rec) => rec.type === "attachment" && rec.attachment?.hookEvent === "SessionStart" && LAUNCH_HOOKS.has(rec.attachment.hookName);
const recordPlace = (rec) => ({ cwd: filled(rec.cwd), branch: filled(rec.gitBranch) });
const isTalk = (rec) => rec.type === "user" || rec.type === "assistant";

function claudeFirstPlace(head, rec, first) {
  if (first) head.sidechain = rec.isSidechain === true;
  if (rec.isSidechain !== true && !head.cwd && filled(rec.cwd)) Object.assign(head, recordPlace(rec));
}

function claudeHead(lines) {
  const head = { ...emptyHead(), launch: null };
  let named = null;
  let placed = false;
  for (const line of lines) {
    const rec = recordOf(line);
    if (rec?.type === "custom-title") named = filled(rec.customTitle) ?? named;
    else if (rec?.type === "ai-title") head.title = filled(rec.aiTitle) ?? head.title;
    else if (rec && isLaunch(rec) && filled(rec.cwd)) head.launch = recordPlace(rec);
    else if (rec && isTalk(rec)) {
      claudeFirstPlace(head, rec, !placed);
      placed = true;
    }
  }
  return { ...head, title: named ?? head.title };
}

const placeFrom = (p) => ({ cwd: p?.cwd ?? null, branch: p?.branch ?? null });
const claudePlaceOf = ({ start, end, opening }) => placeFrom([end.launch, start.launch, start, opening, end].find((p) => p?.cwd));
const codexPlaceOf = ({ start, end }) => ({ cwd: end.cwd ?? start.cwd, branch: end.branch ?? start.branch });

function codexTurn(line) {
  const rec = recordOf(line);
  const p = rec?.type === "response_item" ? rec.payload : null;
  if (p?.type !== "message") return null;
  if (p.role === "user") return turn("you", rec, personText(codexPrompt(p)));
  if (p.role === "assistant") return turn("agent", rec, codexReply(p));
  return null;
}

const spawnedBySubagent = (p) => Boolean(p?.source?.subagent) || p?.thread_source === "subagent";

function codexPlace(head, rec) {
  const p = rec.payload;
  if (rec.type === "session_meta") {
    head.cwd = filled(p?.cwd) ?? head.cwd;
    head.branch = filled(p?.git?.branch) ?? head.branch;
    head.sidechain = head.sidechain || spawnedBySubagent(p);
  } else if (rec.type === "turn_context") {
    head.cwd = filled(p?.cwd) ?? head.cwd;
  }
}

function codexHead(lines) {
  const head = emptyHead();
  for (const line of lines) {
    const rec = recordOf(line);
    if (rec) codexPlace(head, rec);
  }
  return head;
}

function piTurn(line) {
  const rec = recordOf(line);
  const m = rec?.type === "message" ? rec.message : null;
  if (m?.role === "user") return turn("you", rec, personText(textOf(m.content)));
  if (m?.role === "assistant") return turn("agent", rec, textOf(m.content).trim());
  return null;
}

function piHead(lines) {
  const head = emptyHead();
  for (const line of lines) {
    const rec = recordOf(line);
    if (rec?.type === "session") head.cwd = filled(rec.cwd) ?? head.cwd;
  }
  return head;
}

function antigravityTurn(line) {
  const rec = recordOf(line);
  const content = String(rec?.content ?? "");
  const at = { timestamp: rec?.created_at };
  if (rec?.type === "USER_INPUT") return turn("you", at, personText(TYPED_WORDS.exec(content)?.[1] ?? content));
  return rec?.type === "PLANNER_RESPONSE" ? turn("agent", at, content.trim()) : null;
}

export const HISTORY_AGENTS = Object.freeze({
  claude: Object.freeze({
    key: "claude",
    name: "Claude",
    roots: ({ claudeDir }) => [claudeDir],
    findArgs: (root) => [root, "-maxdepth", "2", "-type", "f", "-name", "*.jsonl"],
    idOf: (path) => knownId(CLAUDE_LOG_NAME.exec(baseName(path))?.[1] ?? null),
    turnOf: claudeTurn,
    headOf: claudeHead,
    placeOf: claudePlaceOf,
    resumeArgv: (run, flags, id) => [...run, ...flags, "--resume", id],
    countPattern: CLAUDE_TEXT_MESSAGE,
    personPattern: CLAUDE_PERSON_MESSAGE,
  }),
  codex: Object.freeze({
    key: "codex",
    name: "Codex",
    roots: ({ codexDir }) => [codexDir],
    findArgs: (root) => [root, "-type", "f", "-name", "rollout-*.jsonl"],
    idOf: (path) => (typeof path === "string" ? codexIdOf(path) : null),
    turnOf: codexTurn,
    headOf: codexHead,
    placeOf: codexPlaceOf,
    resumeArgv: (run, flags, id) => [...run, "resume", ...flags, id],
    countPattern: CODEX_TEXT_MESSAGE,
    personPattern: CODEX_PERSON_MESSAGE,
  }),
  pi: Object.freeze({
    key: "pi",
    name: "Pi",
    roots: ({ piDir }) => [piDir],
    findArgs: (root) => [root, "-type", "f", "-name", "*.jsonl"],
    idOf: (path) => knownId(PI_LOG_NAME.exec(baseName(path))?.[1] ?? null),
    turnOf: piTurn,
    headOf: piHead,
    placeOf: codexPlaceOf,
    resumeArgv: (run, flags, id) => [...run, ...flags, "--session", id],
    countPattern: PI_TEXT_MESSAGE,
    personPattern: PI_PERSON_MESSAGE,
  }),
  opencode: Object.freeze({
    key: "opencode",
    name: "OpenCode",
    resumeArgv: (run, flags, id) => [...run, ...flags, "--session", id],
  }),
  antigravity: Object.freeze({
    key: "antigravity",
    name: "Antigravity",
    idOf: (path) => (typeof path === "string" ? knownId(ANTIGRAVITY_LOG_PATH.exec(path)?.[1] ?? null) : null),
    turnOf: antigravityTurn,
    headOf: emptyHead,
    placeOf: codexPlaceOf,
    resumeArgv: (run, flags, id) => [...run, ...flags, "--conversation", id],
    countPattern: ANTIGRAVITY_TEXT_MESSAGE,
    personPattern: ANTIGRAVITY_PERSON_MESSAGE,
  }),
});

export const LOG_AGENTS = Object.freeze(Object.values(HISTORY_AGENTS).filter((a) => a.countPattern));
export const FILE_AGENTS = Object.freeze(Object.values(HISTORY_AGENTS).filter((a) => a.findArgs));

export const historyAgentOf = (key) => (typeof key === "string" && Object.hasOwn(HISTORY_AGENTS, key) ? HISTORY_AGENTS[key] : null);

export function resumeOf(ask) {
  const agent = historyAgentOf(ask?.agent), id = knownId(ask?.id);
  return agent && id ? { agent: agent.key, id } : null;
}

const holds = (root, path) => typeof root === "string" && root !== "" && path.startsWith(`${root.replace(/\/+$/, "")}/`);

export function agentOfPath(path, dirs) {
  if (typeof path !== "string") return null;
  return FILE_AGENTS.find((a) => a.roots(dirs).some((root) => holds(root, path)))?.key ?? null;
}
