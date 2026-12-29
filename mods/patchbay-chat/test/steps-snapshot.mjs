import { claudeStep } from "../agents/steps.js";

const LONG = `${"word ".repeat(30)}end`;
const EDIT = { file_path: "/a/b/c/d.js", old_string: "x\ny", new_string: "x\nz" };

export const CASES = [
  ["Read", "Read", { file_path: "/a/b/c/d.js" }],
  ["Read, no input", "Read", undefined],
  ["Edit", "Edit", EDIT],
  ["Edit, no strings", "Edit", { file_path: "/a/b/c/d.js" }],
  ["Edit, same strings", "Edit", { file_path: "/a/b/c/d.js", old_string: "s", new_string: "s" }],
  ["MultiEdit", "MultiEdit", { file_path: "/a/d.js", edits: [EDIT, { old_string: "p", new_string: "q" }] }],
  ["MultiEdit, one edit without strings", "MultiEdit", { file_path: "/a/d.js", edits: [EDIT, { old_string: "p" }] }],
  ["MultiEdit, no edits", "MultiEdit", { file_path: "/a/d.js", edits: "no" }],
  ["NotebookEdit", "NotebookEdit", { notebook_path: "/n/o/t.ipynb", old_string: "a", new_string: "b" }],
  ["Write", "Write", { file_path: "/w/x/y.txt", content: "one\ntwo" }],
  ["Write, empty", "Write", { file_path: "/w/x/y.txt", content: "" }],
  ["Write, no content", "Write", { file_path: "/w/x/y.txt" }],
  ["Bash", "Bash", { command: "cd /x && npm test | tail" }],
  ["Bash, described", "Bash", { command: `npm run ${LONG}`, description: LONG }],
  ["Bash, background", "Bash", { command: "npm run dev", run_in_background: true }],
  ["Bash, background described", "Bash", { command: "npm run dev", description: "Start the server", run_in_background: true }],
  ["Bash, hc wait", "Bash", { command: "hc wait t12 --idle" }],
  ["Bash, hc wait no one", "Bash", { command: "hc wait --any" }],
  ["Bash, sleep", "Bash", { command: "echo a; sleep 5" }],
  ["Bash, sleep described", "Bash", { command: "sleep 30", description: "Wait for the build" }],
  ["Bash, no input", "Bash", undefined],
  ["Monitor, described", "Monitor", { description: "the build", command: "tail -f log" }],
  ["Monitor, command", "Monitor", { command: `tail -f ${LONG}` }],
  ["Grep", "Grep", { pattern: LONG }],
  ["Glob", "Glob", { pattern: "**/*.js" }],
  ["WebSearch", "WebSearch", { query: LONG }],
  ["WebFetch", "WebFetch", { url: "https://www.example.com/a/b" }],
  ["WebFetch, bad url", "WebFetch", { url: "not a url" }],
  ["Agent", "Agent", { description: "Look around", model: "opus" }],
  ["Agent, no model", "Agent", { description: LONG }],
  ["Task", "Task", { description: "Look around", model: 5 }],
  ["TodoWrite, active form", "TodoWrite", { todos: [{ status: "done", content: "a" }, { status: "in_progress", activeForm: "Doing b", content: "b" }] }],
  ["TodoWrite, content", "TodoWrite", { todos: [null, { status: "in_progress", content: "Do c" }] }],
  ["TodoWrite, none running", "TodoWrite", { todos: [{ status: "pending", content: "a" }] }],
  ["TodoWrite, no list", "TodoWrite", { todos: "x" }],
  ["TaskCreate", "TaskCreate", { activeForm: "Making it" }],
  ["TaskCreate, no form", "TaskCreate", {}],
  ["TaskUpdate", "TaskUpdate", { activeForm: LONG }],
  ["AskUserQuestion", "AskUserQuestion", { questions: [] }],
  ["constructor", "constructor", {}],
  ["toString", "toString", {}],
  ["__proto__", "__proto__", {}],
  ["hasOwnProperty, described", "hasOwnProperty", { description: "Something" }],
  ["mcp tool", "mcp__my_server__do-it_now", {}],
  ["unknown", "Frobnicate", {}],
  ["unknown, described", "Frobnicate", { description: LONG }],
  ["empty name", "", undefined],
];

export const UNDEFINED_KEPT = "<undefined>";
const keepUndefinedKeys = (_key, v) => (v === undefined ? UNDEFINED_KEPT : v);
const stepInKeyOrder = (step) => JSON.parse(JSON.stringify(step ?? null, keepUndefinedKeys));
export const snapshot = () => Object.fromEntries(CASES.map(([label, name, input]) => [label, stepInKeyOrder(claudeStep(name, input))]));

if (import.meta.url === `file://${process.argv[1]}`) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
