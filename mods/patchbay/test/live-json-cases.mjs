import { parseConfig } from "../lib/config.js";
import { liveAgents, liveSessions, liveShells, stubFacts } from "../lib/live.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "sh", name: "Ashdown", projects: [{ id: "patrons", name: "patrons", folder: "~/IdeaProjects/Ashdown/patrons-OPC" }] },
  { id: "os", name: "Open source", projects: [{ id: "herdr-patchbay", name: "herdr-patchbay", folder: "~/IdeaProjects/herdr-patchbay" }] },
] }), "/Users/a");
const EMPTY_CFG = parseConfig("{}", "/h");

const term = (address, argv0, extra = {}) => ({
  address, state: "live", parent: null,
  program: { key: argv0.split("/").pop(), agent: ["claude", "codex"].includes(argv0.split("/").pop()) },
  foreground: { argv: [argv0], pid: 100 + address.length, cwd: "/Users/a/x" },
  labels: {}, ...extra,
});
const at = (space, tab) => ({ "herdr.space": space, "herdr.tab": tab });

const SPACES = [
  { id: "sp1", name: "herdr-patchbay", active: true, tabs: [
    { id: "tb1", name: "1", named: false, active: true, settled: false },
    { id: "tb3", name: "Logs", named: true, active: false, settled: true }] },
  { id: "sp2", name: "patrons-OPC", active: false, tabs: [{ id: "tb2", name: "Review", named: true, active: true, settled: false }] },
];

const CHILDREN_MAIN = [
  { address: "t1", state: "live", parent: null, labels: { "revive.session": "s1", "herdr.tab": "tb1", "herdr.space": "sp1" }, program: { key: "claude", agent: true }, foreground: { argv: ["claude"], pid: 1, cwd: "/w" } },
  { address: "t9", state: "live", parent: "t1", name: "probe-oc", program: { name: "OpenCode" }, labels: {} },
  { address: "t5", state: "live", parent: "t2", labels: {} },
];

const MIXED = [
  term("t1", "claude", { labels: { "revive.session": "s1", "revive.cwd": "/Users/a/IdeaProjects/herdr-patchbay", ...at("sp1", "tb1") }, title: "Spec" }),
  term("t2", "/bin/zsh", { labels: { "revive.session": "old", ...at("sp1", "tb1") } }),
  term("t3", "/usr/local/bin/codex", { labels: at("sp2", "tb2") }),
  term("t4", "Python"),
  term("t5", "claude", { state: "finished", labels: { "revive.session": "s5" } }),
  term("t6", "codex", { parent: "t1", labels: { "herdr.tab": "tb1" }, name: "beside" }),
  term("t7", "claude", { parent: "t1", labels: { "patchbay.side": "s1" } }),
  term("t8", "/bin/zsh", { parent: "t1", title: "zsh" }),
  term("t10", "claude", { parent: "t5", labels: { "herdr.tab": "tb3" } }),
  term("t11", "opencode", { program: { key: "opencode", name: "OpenCode", icon: "oc" }, labels: at("sp1", "tb3"), status: "done" }),
  term("t12", "pi", { program: { key: "pi", agent: true }, foreground: { argv: ["pi"], cwd: "/p" } }),
  term("t13", "claude", { foreground: { argv: ["claude", "--resume", "s1", "--fork-session"], pid: 7, cwd: "/x" } }),
  term("t14", "codex", { cwd: "/c", foreground: { argv: ["codex"], pid: 314 } }),
  term("t15", "claude", { parent: "t3" }),
  term("t16", "-zsh", { labels: at("sp2", "tb2") }),
  term("t17", "/bin/bash", { labels: at("sp2", "tb4"), title: "build" }),
  term("t18", "zsh", { cwd: "/z", foreground: { argv: ["zsh"] } }),
  term("t19", "fish", { parent: "t5", labels: at("sp1", "tb3") }),
  term("t20", "-zsh", { labels: at("sp1", "tb1") }),
];
const MIXED_AGENTS = [
  { address: "t1", status: "working", space_name: "ignored", tab_name: "x" },
  { address: "t3", status: "blocked", space_name: "patrons-OPC", tab_name: "Review" },
  { address: "t6", status: "working", tab: "tb1" },
  { address: "t15", status: "blocked" },
  { address: "t12", space_name: "herdr-patchbay", tab_name: "Pi tab" },
];
const PIDS = { 102: "p-from-pid", 103: "nope" };
const BINDINGS = { t14: { pid: 314, boot: 10, id: "bound1", path: "/logs/bound1.jsonl" } };
const KNOWN = new Set(["opencode", "zsh"]);

const AGENT_CASES = [
  ["children-main", () => liveAgents(CHILDREN_MAIN, { agents: [], spaces: SPACES, pids: {}, bindings: {}, boot: null, known: new Set() })],
  ["children-main-undefined", () => liveAgents(CHILDREN_MAIN, { agents: undefined, spaces: undefined, pids: undefined })],
  ["mixed", () => liveAgents(MIXED, { agents: MIXED_AGENTS, spaces: SPACES, pids: PIDS, bindings: BINDINGS, boot: 10, known: KNOWN })],
  ["mixed-other-boot", () => liveAgents(MIXED, { agents: MIXED_AGENTS, spaces: SPACES, pids: PIDS, bindings: BINDINGS, boot: 11, known: KNOWN })],
  ["mixed-no-known", () => liveAgents(MIXED, { agents: [], spaces: SPACES, pids: {}, bindings: BINDINGS, boot: 10 })],
  ["none", () => liveAgents(null, { agents: null, spaces: null, pids: null })],
];

const FACTS = {
  s1: { ...stubFacts({ id: "s1", agent: "claude", cwd: "/w", tabName: "T" }), title: null, branch: "issue-153", lastAt: 7,
    lastAssistantText: "Ok?", lastAssistantAt: 7, lastUserAt: 3, tasks: [{ id: "toolu_1", name: "Check", type: "general", task: "Read", agentId: "a1", startedAt: 5 }] },
  "p-from-pid": { ...stubFacts({ id: "p-from-pid", agent: "claude" }), title: "From pid", cwd: "", lastAt: 50, lastAssistantAt: 50, lastUserAt: 60 },
};
const STORE = { version: 1, records: {
  s1: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, name: "Saved", statusAt: 3 },
  bound1: { position: "tab", archived: false, seenAt: 5, dismissedAt: 0, projectId: "patrons", statusAt: 900 },
  gone: { position: "asleep", archived: false, seenAt: 0, dismissedAt: 0, name: "Old" },
} };

const SESSION_CASES = (live) => [
  ["cfg-store", () => liveSessions(live, FACTS, STORE, { config: CFG, exists: () => true, now: 1000 })],
  ["cfg-null-store", () => liveSessions(live, {}, null, { config: CFG, exists: () => true, now: 5 })],
  ["cfg-missing", () => liveSessions(live, null, { version: 1, records: {} }, { config: CFG, exists: () => false })],
  ["empty-cfg", () => liveSessions(live, FACTS, STORE, { config: EMPTY_CFG, exists: () => true, now: 999999999 })],
];

export function outputs() {
  const out = {};
  for (const [name, run] of AGENT_CASES) {
    const live = run();
    out[`agents:${name}`] = JSON.stringify(live);
    for (const [sname, srun] of SESSION_CASES(live)) out[`sessions:${name}:${sname}`] = JSON.stringify(srun());
  }
  out["sessions:duplicate-ids"] = JSON.stringify(liveSessions([...liveAgents(MIXED, { agents: [], spaces: SPACES, pids: {} }), ...liveAgents(MIXED, { agents: [], spaces: SPACES, pids: {} })], {}, STORE, { config: CFG, exists: () => true, now: 1 }));
  out["shells:mixed"] = JSON.stringify(liveShells(MIXED, SPACES, KNOWN));
  out["shells:mixed-no-known"] = JSON.stringify(liveShells(MIXED, SPACES));
  out["shells:children-main"] = JSON.stringify(liveShells(CHILDREN_MAIN, SPACES));
  out["shells:none"] = JSON.stringify(liveShells(null, null));
  return out;
}
