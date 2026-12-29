import { act, toolAct, onFile, cmdLine, oneLine as clip, steady } from "./activity.js";
import { stampTime } from "./log-time.js";
import { baseFacts } from "./facts.js";
import { noteOwner } from "./owner-words.js";

const INJECTED = /^\s*(# AGENTS\.md instructions|<(environment_context|user_instructions|user_shell_command|turn_aborted|subagent_notification|skill|INSTRUCTIONS)\b)/;

const IMPORTED_TOOL_ECHO = /^\s*\[external_agent_tool_(call|result)\b/;

const items = (content) => (Array.isArray(content) ? content : []);

export function humanText(p) {
  const content = items(p.content);
  const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
  const tagged = Array.isArray(kinds) && kinds.length === content.length;
  return content.map((it, i) => {
    if (!it || it.type !== "input_text" || typeof it.text !== "string") return "";
    if (tagged) return kinds[i] === "user.text" ? it.text.trim() : "";
    return INJECTED.test(it.text) ? "" : it.text.trim();
  }).filter(Boolean).join("\n\n");
}

export function assistantText(p) {
  return items(p.content).filter((it) => it && it.type === "output_text" && typeof it.text === "string" && !IMPORTED_TOOL_ECHO.test(it.text))
    .map((it) => it.text.trim()).filter(Boolean).join("\n\n");
}

const CALLS = new Set(["function_call", "custom_tool_call", "local_shell_call"]);
const OUTPUTS = new Set(["function_call_output", "custom_tool_call_output", "local_shell_call_output"]);
const ONLY_WAIT = new Set(["wait", "sleep"]);

const parseArgs = (v) => {
  if (typeof v !== "string") return v && typeof v === "object" ? v : {};
  try { const o = JSON.parse(v); return o && typeof o === "object" ? o : { input: v }; } catch { return { input: v }; }
};

const SHELL_WRAPPER = /^(bash|sh|zsh) -l?c /;
const CODE_MODE_COMMAND = /exec_command\(\{\s*cmd:\s*(["'`])((?:(?!\1)[^\\]|\\.)*)\1(?=\s*[,}])/gs;
const HELPER_DESC_CODE_POINTS = 50;

function shellRun(a) {
  const cmd = Array.isArray(a.command) ? a.command.join(" ") : a.cmd ?? a.command ?? "";
  return act("run", { cmd: cmdLine(String(cmd).replace(SHELL_WRAPPER, "")) });
}

function codeRun(a) {
  const cmds = [...String(a.input ?? "").matchAll(CODE_MODE_COMMAND)].map((m) => m[2].replace(/\\(["'`])/g, "$1"));
  return cmds.length ? act("run", { cmd: cmdLine(cmds[cmds.length - 1]) }) : act("working");
}

const PATCH_FILE = /\*\*\* (?:Update|Add|Delete) File: (.+)/;
const patchEdit = (a) => onFile("edit", PATCH_FILE.exec(String(a.input ?? ""))?.[1]);

function helperRun(a) {
  const desc = clip(a.task ?? a.message ?? a.prompt ?? "", HELPER_DESC_CODE_POINTS);
  return desc ? act("helper", { desc }) : act("helperAny");
}

const webAny = () => act("webAny");

const ACTIVITY_OF_CALL = new Map([
  ["shell", shellRun], ["exec_command", shellRun], ["local_shell", shellRun], ["container.exec", shellRun],
  ["exec", codeRun],
  ["apply_patch", patchEdit],
  ["web_search", webAny], ["web.run", webAny],
  ["update_plan", () => act("plan")],
  ["spawn_agent", helperRun], ["wait_agent", () => act("helperAny")],
]);

const callName = (p) => (p.type === "local_shell_call" ? "local_shell" : String(p.name ?? ""));
const callArgs = (p) => (p.type === "local_shell_call" ? { command: p.action?.command } : parseArgs(p.arguments ?? p.input));

function callActivity(p) {
  const name = callName(p);
  if (!name) return act("working");
  const build = ACTIVITY_OF_CALL.get(name);
  return build ? build(callArgs(p)) : toolAct(name);
}

const newState = () => ({
  id: null, cwd: "", firstAt: 0, lastAt: 0, lastUserAt: 0, ownerAt: 0, lastAssistantAt: 0, turns: 0, lastAssistantText: "",
  turnState: null, turnId: null, open: new Map(), lastKind: "other",
});

function firstSessionMeta(s, p) {
  if (s.id !== null || !p || typeof p.id !== "string" || !p.id) return;
  s.id = p.id;
  if (typeof p.cwd === "string") s.cwd = p.cwd;
}

const endsTurn = (s, p) => (p.type === "task_complete" || p.type === "turn_aborted") && (!p.turn_id || !s.turnId || p.turn_id === s.turnId);

function event(s, p) {
  if (p.type === "task_started") {
    s.turnId = p.turn_id ?? null;
    s.turnState = "running";
    s.open.clear();
    s.lastKind = "thinking";
  } else if (endsTurn(s, p)) {
    s.turnState = "ended";
    s.open.clear();
    s.lastKind = "other";
  }
}

function message(s, p, at) {
  if (p.role === "user") {
    const said = humanText(p);
    if (!said) return;
    noteOwner(s, said, at);
    s.turnState = "running";
    s.lastKind = "user";
    s.open = new Map();
    s.turns++;
    if (Number.isFinite(at)) s.lastUserAt = at;
  } else if (p.role === "assistant") {
    const text = assistantText(p);
    if (!text) return;
    s.lastKind = "other";
    s.lastAssistantText = text;
    s.lastAssistantAt = Number.isFinite(at) ? at : 0;
  }
}

function item(s, p, at) {
  if (CALLS.has(p.type)) {
    s.lastKind = "other";
    if (!ONLY_WAIT.has(p.name)) s.open.set(p.call_id ?? p.id ?? `#${s.open.size}`, callActivity(p));
  } else if (OUTPUTS.has(p.type)) {
    s.lastKind = "other";
    s.open.delete(p.call_id);
  } else if (p.type === "reasoning") s.lastKind = "thinking";
  else if (p.type === "message") message(s, p, at);
}

function push(s, line) {
  if (!line.trim()) return;
  let rec;
  try { rec = JSON.parse(line); } catch { return; }
  if (!rec || typeof rec !== "object") return;
  const p = rec.payload;
  if (rec.type === "session_meta") { firstSessionMeta(s, p); return; }
  if (s.id === null) return;
  const at = stampTime(s, rec.timestamp);
  if (!p) return;
  if (rec.type === "event_msg") event(s, p);
  else if (rec.type === "response_item") item(s, p, at);
}

function facts(s, settle) {
  if (s.id === null) return null;
  return baseFacts(s, "codex", settle);
}

export function codexParser() {
  const S = newState();
  const settle = steady();
  return { push: (line) => push(S, line), facts: () => facts(S, settle) };
}

export function parseCodexLog(text) {
  const p = codexParser();
  for (const line of String(text).split("\n")) p.push(line);
  return p.facts();
}
