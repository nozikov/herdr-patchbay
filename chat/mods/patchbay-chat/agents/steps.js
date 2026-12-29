import { madeFile } from "../pictures.js";
import { diffOf, joinDiffs } from "./diff.js";
import { listOf } from "./words.js";

export const L = (key, params) => (params ? { key, params } : { key });

export function clip(text, most = 90) {
  const letters = [...String(text ?? "").replace(/\s+/g, " ").trim()];
  return letters.length > most ? `${letters.slice(0, most - 1).join("")}…` : letters.join("");
}

const namesIn = (path) => String(path ?? "").split("/").filter(Boolean);
export const base = (path) => namesIn(path).at(-1) ?? "";
export const short = (path) => (namesIn(path).length > 2 ? namesIn(path).slice(-2).join("/") : String(path ?? ""));

function host(url) {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : clip(url, 40);
}

const COMMAND_CHARS = 48;
const GOES_TO_A_FOLDER = /^cd [^&]+$/;
export function cmdWords(command) {
  const steps = String(command ?? "").split(/\s*(?:&&|;)\s*/);
  while (steps.length > 1 && GOES_TO_A_FOLDER.test(steps[0])) steps.shift();
  return clip(steps[0].split("|")[0], COMMAND_CHARS);
}

const saysItself = (words) => L("doing.desc", { desc: clip(words, 60) });

export function waitWords(command, description) {
  const waiting = String(command ?? "").split(/[;&|(]\s*/).find((part) => /^(hc\s+wait\b|sleep\s+\d)/.test(part));
  if (waiting === undefined) return null;
  if (description) return saysItself(description);
  const [program, , who] = waiting.split(")")[0].split(/\s+/);
  return program === "hc" && who && !who.startsWith("-") ? L("doing.waitFor", { who }) : L("doing.wait");
}

function lookFor(field, { kind, said: [saidKey, saidChars], doing: [doingKey, doingChars] }) {
  return ({ [field]: words }) => ({ kind, lines: [L(saidKey, { [field]: clip(words, saidChars) })], doing: L(doingKey, { [field]: clip(words, doingChars) }) });
}

const onFile = (kind, words, doing, path) => ({ kind, lines: [L(words, { path: short(path) })], doing: L(doing, { name: base(path) }) });

const swaps = (edit) => typeof edit?.old_string === "string" && typeof edit?.new_string === "string";
const changesOf = (edits) => (edits.length && edits.every(swaps) ? joinDiffs(edits.map((e) => diffOf(e.old_string, e.new_string))) : null);
const withDiff = (step, diff) => (diff?.del.length || diff?.add.length ? { ...step, diff } : step);

const edited = (path, edits) => withDiff(onFile("edit", "tool.edit", "doing.edit", path), changesOf(edits));
const written = ({ file_path: path, content }) =>
  withDiff({ ...onFile("edit", "tool.write", "doing.write", path), ...madeFile(path) }, typeof content === "string" ? diffOf("", content) : null);

function commandStep({ command, description, run_in_background: background }) {
  const cmd = clip(command, 80), lines = [description ? L("tool.bash", { desc: description, cmd }) : L("tool.ran", { cmd })];
  if (background) return { kind: "run", lines, doing: L("doing.started", { what: clip(description, 60) || cmdWords(command) }) };
  const wait = waitWords(command, description);
  const running = description ? saysItself(description) : L("doing.run", { cmd: cmdWords(command) });
  return { kind: "run", lines, doing: wait ?? running, waiting: wait !== null };
}

function watchStep({ description, command }) {
  const what = description ?? command;
  return { kind: "tool", lines: [L("tool.watched", { what: clip(what, 70) })], doing: L("doing.watch", { what: clip(what, 50) }), waiting: true };
}

const helperStep = ({ description, model }) => ({ kind: "agent", card: true, model: model ? String(model) : undefined,
  lines: [L("tool.subagent", { desc: clip(description, 70) })], doing: L("doing.subagent"), waiting: true });

const planStep = (now) => ({ kind: "plan", lines: [L("tool.plan")], doing: clip(now) ? saysItself(now) : L("doing.plan") });

function todoStep({ todos }) {
  const now = listOf(todos).find((todo) => todo?.status === "in_progress");
  return planStep(now?.activeForm || now?.content);
}

const SENT_MAX = 20;
function sendStep(paths, words) {
  const files = listOf(paths).filter((path) => typeof path === "string" && path.trim()).slice(0, SENT_MAX);
  const text = typeof words === "string" ? words.trim() : "";
  if (!files.length && !text) return toolStep("SendUserFile");
  return { kind: "tool", lines: [L("tool.sent", { n: files.length })], doing: L("doing.send"), sent: { files, text } };
}

const CLAUDE_TOOLS = Object.assign(Object.create(null), {
  AskUserQuestion: () => null,
  Read: (input) => onFile("read", "tool.read", "doing.read", input.file_path),
  Edit: (input) => edited(input.file_path ?? input.notebook_path, [input]),
  MultiEdit: (input) => edited(input.file_path ?? input.notebook_path, listOf(input.edits)),
  NotebookEdit: (input) => edited(input.file_path ?? input.notebook_path, []),
  Write: written,
  Bash: commandStep,
  Monitor: watchStep,
  Agent: helperStep,
  Task: helperStep,
  TodoWrite: todoStep,
  TaskCreate: (input) => planStep(input.activeForm),
  TaskUpdate: (input) => planStep(input.activeForm),
  Grep: lookFor("pattern", { kind: "search", said: ["tool.grep", 50], doing: ["doing.grep", 40] }),
  Glob: lookFor("pattern", { kind: "search", said: ["tool.glob", 60], doing: ["doing.glob", 40] }),
  WebSearch: lookFor("query", { kind: "web", said: ["tool.webSearch", 60], doing: ["doing.web", 40] }),
  WebFetch: ({ url }) => ({ kind: "web", lines: [L("tool.webFetch", { url: clip(url, 80) })], doing: L("doing.fetch", { host: host(url) }) }),
  SendUserFile: (input) => sendStep(input.files, input.caption),
  SendUserMessage: (input) => sendStep(input.attachments, input.message),
});

export const claudeStep = (name, input = {}) => (CLAUDE_TOOLS[name] ?? ((i) => toolStep(name, i)))(input);

const MCP = "mcp__";
function serverTool(name) {
  const at = name.startsWith(MCP) ? name.indexOf("__", MCP.length + 1) : -1;
  return at > 0 && name.length > at + 2 ? { server: name.slice(MCP.length, at), tool: name.slice(at + 2) } : null;
}

export function toolStep(name, input = {}) {
  const mcp = serverTool(name);
  if (mcp) return { kind: "tool", lines: [L("tool.mcp", mcp)], doing: L("doing.mcp", { ...mcp, tool: mcp.tool.replace(/[_-]+/g, " ") }) };
  return { kind: "tool", lines: [L("tool.used", { name })], doing: input.description ? saysItself(input.description) : L("doing.tool", { name }) };
}
