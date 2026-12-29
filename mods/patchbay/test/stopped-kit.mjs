import "./stubs/hooks.mjs";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

export const ID = "0a1b2c3d-2222-4222-8333-444455556661";
export const FOLDER = "/h/p1";
export const START = Date.UTC(2026, 11, 23, 8);
export const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "w1", name: "W", projects: [{ id: "p1", name: "Proj", folder: FOLDER }] }] }), "/h");
export const SHELL_PID = 100;
export const AGENT_PID = 200;
const FLAGS = ["--dangerously-skip-permissions", "--model", "haiku"];

const at = (ms) => new Date(START + ms).toISOString();
const record = (type, content, ms, more = {}) => JSON.stringify({ type, isSidechain: false, cwd: FOLDER, gitBranch: "dev/x", timestamp: at(ms), message: { role: type, content, ...more } });
const ASKED = record("user", "сделай отчёт", 1000);
export const FINISHED_LOG = [ASKED, record("assistant", [{ type: "text", text: "Отчёт готов." }], 2000, { stop_reason: "end_turn" }), ""].join("\n");
export const CUT_LOG = [ASKED, record("assistant", [{ type: "tool_use", id: "u1", name: "Bash", input: { command: "make" } }], 2000, { stop_reason: "tool_use" }), ""].join("\n");

export const world = { now: START, processes: "", log: FINISHED_LOG, writtenAt: null, core: null, spawned: [] };
export const closedIn = (log, permissionMode) => `${log}${JSON.stringify({ type: "permission-mode", permissionMode })}\n${JSON.stringify({ type: "cost-state" })}\n`;

const labelsOf = (id, shell) => (id ? { "revive.session": id, "revive.agent": "claude", "revive.cwd": FOLDER, "revive.shell": String(shell), "revive.flags": JSON.stringify(FLAGS) } : {});

export const running = (address = "t1", id = ID, over = {}) => ({ address, state: "live", parent: null, keep: true, created_ms: 5, pid: SHELL_PID, status: "idle",
  argv: ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "claude", ...FLAGS],
  program: { key: "claude", name: "Claude", agent: true, icon: "icons/claude.svg" }, foreground: { pid: AGENT_PID, argv: ["claude", ...FLAGS], cwd: FOLDER },
  labels: { "herdr.tab": `tab-${address}`, ...labelsOf(id, SHELL_PID) }, ...over });

export const shellOnly = (term, over = {}) => ({ ...term, status: null, program: { key: "shell", name: "zsh", shell: true, agent: false },
  foreground: { pid: term.pid, argv: ["/bin/zsh", "-li"], cwd: FOLDER }, ...over });

const PROCESS = { agent: `${AGENT_PID} ${SHELL_PID} claude --model haiku`, shell: `${SHELL_PID} 1 /bin/zsh -lic claude` };
export const AGENT_ALIVE = [PROCESS.shell, PROCESS.agent].join("\n");
export const ONLY_SHELL = PROCESS.shell;

function answerOf(command, args) {
  if (command === "ps") return world.processes;
  if (command === "find") return world.log === null ? "" : `/h/.claude/projects/-h-p1/${args.at(-1)}\n`;
  if (command === "stat" && args[1] === "%Fm") return String((world.writtenAt ?? world.now) / 1000);
  if (command === "stat") return String(Buffer.byteLength(world.log ?? ""));
  return world.log ?? "";
}

export function resetWorld() {
  Object.assign(world, { now: START, processes: AGENT_ALIVE, log: FINISHED_LOG, writtenAt: null, core: null, spawned: [] });
  resetHost({ home: "/h", appHome: "/nowhere" });
  H.exec = (command, args) => ({ code: 0, stdout: answerOf(command, args), stderr: "" });
  H.hcResult = () => (world.core ? { code: 0, stdout: JSON.stringify(world.core) } : { code: 1, stdout: "", stderr: "" });
}

export const cx = { notify() {}, sleep: async () => {}, spawn: (body) => { world.spawned.push(body(cx)); } };

export function sidebar(records = { [ID]: { position: "tab", archived: false, seenAt: 1, dismissedAt: 0, agent: "claude", name: "Отчёт", task: "AB-7", startedBy: "w1", startedFrom: "parent", pinnedAt: 3 } }) {
  return Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records }, pidsOk: true, live: [], dirty: false, saving: false,
    logs: new Map(), statuses: new Map(), due: new Map(), last: new Map(), pids: {}, pidsTried: new Set(), knownKeys: new Set(["claude"]), watching: new Set(), counts: { ticks: 0, statusChanges: 0, requests: 0 },
    boot: START, publish() {}, deliverFirst() {}, request() {}, async flush() { this.dirty = false; } });
}

export async function pass(view, ms = 0) {
  world.now += ms;
  view.tick(cx);
  await Promise.all(world.spawned.splice(0));
}

export const askedProcesses = () => H.execs.filter(([command]) => command === "ps").length;
export const stoppedRows = (view) => view.listed().filter((s) => s.asleep?.stopped);
