import { act, toolAct, onFile, cmdLine, patternLine, oneLine as clip, hostOf } from "./activity.js";

export const blocks = (content) => (Array.isArray(content) ? content : []);

export const endsWithThinking = (bs) => ["thinking", "redacted_thinking"].includes(bs[bs.length - 1]?.type);

export function textOf(content) {
  if (typeof content === "string") return content;
  return blocks(content).filter((b) => b && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text).join("\n");
}

const SUMMARY_CODE_POINTS = 200;
const HELPER_DESC_CODE_POINTS = 50;
const WEB_QUERY_CODE_POINTS = 40;
const NOT_COMMANDS_TO_ALLOW = new Set(["Task", "Agent", "ExitPlanMode"]);
const MAIN_ARGUMENT_KEYS = ["command", "file_path", "notebook_path", "path", "url", "pattern", "query", "description"];

export function toolSummary(b) {
  const input = b.input && typeof b.input === "object" ? b.input : {};
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name || NOT_COMMANDS_TO_ALLOW.has(name)) return null;
  if (name === "Bash" && typeof input.command === "string" && input.command.trim()) return clip(input.command, SUMMARY_CODE_POINTS);
  const arg = MAIN_ARGUMENT_KEYS.map((k) => input[k]).find((v) => typeof v === "string" && v.trim());
  return clip(arg ? `${name} ${arg}` : name, SUMMARY_CODE_POINTS) || null;
}

export function askQuestion(b) {
  const q = b.input?.questions?.[0]?.question;
  return typeof q === "string" && q.trim() ? clip(q, SUMMARY_CODE_POINTS) : "";
}

const onEdit = (input) => onFile("edit", input.file_path ?? input.notebook_path);
const onHelper = (input) => (input.description ? act("helper", { desc: clip(input.description, HELPER_DESC_CODE_POINTS) }) : act("helperAny"));
const onPlan = () => act("plan");
const askingIsNoWork = () => null;

const ACTIVITY_OF_TOOL = new Map([
  ["", () => act("working")],
  ["Read", (input) => onFile("read", input.file_path)],
  ["Edit", onEdit], ["MultiEdit", onEdit], ["NotebookEdit", onEdit],
  ["Write", (input) => onFile("write", input.file_path)],
  ["Bash", (input) => act("run", { cmd: cmdLine(input.command) })],
  ["Grep", (input) => act("grep", { pattern: patternLine(input.pattern) })],
  ["Glob", (input) => act("glob", { pattern: patternLine(input.pattern) })],
  ["WebSearch", (input) => act("web", { query: clip(input.query, WEB_QUERY_CODE_POINTS) })],
  ["WebFetch", (input) => act("fetch", { host: hostOf(input.url) })],
  ["Agent", onHelper], ["Task", onHelper],
  ["TodoWrite", onPlan], ["TaskCreate", onPlan], ["TaskUpdate", onPlan],
  ["AskUserQuestion", askingIsNoWork],
]);

export function toolActivity(b) {
  const input = b.input && typeof b.input === "object" ? b.input : {};
  const name = typeof b.name === "string" ? b.name.trim() : "";
  const f = ACTIVITY_OF_TOOL.get(name);
  return f ? f(input) : toolAct(name);
}

export const CREATED_KEEP = 20;
const CREATED = "File created successfully at: ";
const FILE_STATE_NOTE = / \(file state [^)]*\)$/;
const NOT_A_LONE_CREATE = null;

function exactPathsFromToolUseResult(rec, results) {
  const made = rec.toolUseResult;
  if (results.length !== 1 || made?.type !== "create" || typeof made.filePath !== "string" || !made.filePath.startsWith("/")) return NOT_A_LONE_CREATE;
  return textOf(results[0].content).trim().startsWith(CREATED) ? [made.filePath] : [];
}

export function createdPaths(rec) {
  const results = blocks(rec.message?.content).filter((b) => b && b.type === "tool_result");
  const exact = exactPathsFromToolUseResult(rec, results);
  if (exact) return exact;
  const out = [];
  for (const b of results) {
    const text = textOf(b.content).trim();
    if (!text.startsWith(CREATED)) continue;
    let path = text.slice(CREATED.length).split("\n")[0].trim();
    path = path.replace(FILE_STATE_NOTE, "");
    if (path.startsWith("/")) out.push(path);
  }
  return out;
}

export function humanText(rec) {
  const content = rec.message?.content;
  if (blocks(content).some((b) => b && b.type === "tool_result")) return null;
  const text = textOf(content).trim();
  return text && !text.startsWith("<") ? text : null;
}
