import { parse } from "../words.js";
import { patchDiff } from "../diff.js";
import { fileKind } from "../../pictures.js";
import { short, clip, base, cmdWords, waitWords, L } from "../steps.js";

const LOGIN_SHELL = /^(?:bash|sh|zsh) -l?c /;
const COMMAND_IN_SCRIPT = /exec_command\(\{\s*cmd:\s*(["'`])((?:(?!\1)[^\\]|\\.)*)\1(?=\s*[,}])/gs;
const FILE_IN_PATCH = /\*\*\* (Update|Add|Delete) File: (.+)/g;
const NAMED_NOW = 3;

const ran = (cmd) => L("tool.ran", { cmd: clip(cmd, 80) });
const running = (cmd) => L("doing.run", { cmd: cmdWords(cmd) });

function command({ command: words, cmd }) {
  const typed = String(Array.isArray(words) ? words.join(" ") : cmd ?? words ?? "").replace(LOGIN_SHELL, "");
  const wait = waitWords(typed);
  return { kind: "run", lines: [ran(typed)], doing: wait ?? running(typed), waiting: wait !== null };
}

function script(_input, source) {
  const cmds = [...source.matchAll(COMMAND_IN_SCRIPT)].map(([, , cmd]) => cmd.replace(/\\(["'`])/g, "$1"));
  if (!cmds.length) return { kind: "run", lines: [L("tool.script")], doing: L("doing.script") };
  return { kind: "run", lines: cmds.map(ran), count: cmds.length, doing: running(cmds.at(-1)) };
}

function patch(_input, source) {
  const files = [...source.matchAll(FILE_IN_PATCH)].map(([, act, path]) => ({ act, path }));
  const diff = patchDiff(source), made = files.filter(({ act, path }) => act === "Add" && fileKind(path.trim())).map(({ path }) => path.trim());
  const words = files.length
    ? { lines: [L("tool.editedFiles", { files: files.map(({ path }) => short(path)).join(", ") })], doing: L("doing.editFiles", { files: files.slice(0, NAMED_NOW).map(({ path }) => base(path)).join(", ") }) }
    : { lines: [L("tool.editedSome")], doing: L("doing.editSome") };
  return { kind: "edit", count: Math.max(1, files.length), ...words, ...(diff.del.length || diff.add.length ? { diff } : {}), ...(made.length ? { made } : {}) };
}

const search = () => ({ kind: "web", lines: [L("tool.webSearchAny")], doing: L("doing.webAny") });
const helper = ({ task, message, prompt }) => ({ kind: "agent", lines: [L("tool.helper", { desc: clip(task ?? message ?? prompt ?? "", 70) })], doing: L("doing.startHelper") });

const TOOLS = new Map([
  ...["shell", "exec_command", "local_shell", "container.exec"].map((name) => [name, command]),
  ...["web_search", "web.run"].map((name) => [name, search]),
  ["exec", script],
  ["apply_patch", patch],
  ["update_plan", () => ({ kind: "plan", lines: [L("tool.plan")], doing: L("doing.plan") })],
  ["spawn_agent", helper],
  ["wait_agent", () => ({ kind: "agent", lines: [L("tool.waitedHelpers")], doing: L("doing.helpers"), waiting: true })],
]);

export function codexStep(name, args) {
  const input = (typeof args === "string" ? parse(args) ?? { input: args } : args) ?? {};
  const tool = TOOLS.get(name);
  return tool ? tool(input, String(input.input ?? args ?? "")) : { kind: "tool", lines: [L("tool.used", { name })], doing: L("doing.tool", { name }) };
}
