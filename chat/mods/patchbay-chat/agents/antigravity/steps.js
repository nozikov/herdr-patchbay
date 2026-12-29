import { claudeStep, toolStep } from "../steps.js";

function plain(value) {
  if (typeof value !== "string" || !/^["[{]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

const plainArgs = (args) => Object.fromEntries(Object.entries(args ?? {}).map(([k, v]) => [k, plain(v)]));

const listOf = (v) => (Array.isArray(v) ? v : []);
const swapOf = (e) => ({ old_string: e?.Target, new_string: e?.Replacement });

const TOOLS = new Map([
  ["run_command", (i) => claudeStep("Bash", { command: i.CommandLine, description: i.toolSummary })],
  ["read_file", (i) => claudeStep("Read", { file_path: i.Path })],
  ["write_file", (i) => claudeStep("Write", { file_path: i.Path, content: i.Content })],
  ["edit_file", (i) => claudeStep("MultiEdit", { file_path: i.Path, edits: (Array.isArray(i.Edits) ? i.Edits : [i]).map(swapOf) })],
  ["search_web", (i) => claudeStep("WebSearch", { query: i.query })],
  ["invoke_subagent", (i) => claudeStep("Agent", { description: i.Role ?? i.Prompt })],
  ["update_steps", (i) => claudeStep("TodoWrite", { todos: listOf(i.steps).map((s) => ({ status: s?.status, content: s?.title })) })],
]);

export function step(name, args = {}) {
  const input = plainArgs(args);
  const build = TOOLS.get(name);
  return build ? build(input) : toolStep(name, { description: input.toolSummary });
}
