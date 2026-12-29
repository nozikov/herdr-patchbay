import { claudeStep, toolStep } from "../steps.js";
import { seenPicture } from "../../pictures.js";

const ALIASES = new Map([
  ["shell", (i) => claudeStep("Bash", { command: i.command, description: i.description })],
  ["bash", (i) => claudeStep("Bash", { command: i.command, description: i.description })],
  ["read", (i) => ({ ...claudeStep("Read", { file_path: i.path ?? i.filePath }), ...seenPicture(i.path ?? i.filePath) })],
  ["write", (i) => claudeStep("Write", { file_path: i.path ?? i.filePath, content: i.content })],
  ["edit", (i) => claudeStep("Edit", { file_path: i.path ?? i.filePath, old_string: i.oldString, new_string: i.newString })],
  ["glob", (i) => claudeStep("Glob", { pattern: i.pattern })],
  ["grep", (i) => claudeStep("Grep", { pattern: i.pattern })],
  ["webfetch", (i) => claudeStep("WebFetch", { url: i.url })],
  ["websearch", (i) => claudeStep("WebSearch", { query: i.query })],
  ["task", (i) => claudeStep("Task", { description: i.description })],
  ["todowrite", (i) => claudeStep("TodoWrite", { todos: i.todos })],
]);

export function step(name, input = {}) {
  const build = ALIASES.get(String(name).toLowerCase());
  return build ? build(input ?? {}) : toolStep(name, input);
}