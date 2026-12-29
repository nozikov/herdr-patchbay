import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { ensureRecords } from "../lib/store.js";
import { watchBatch, bareId, isBareId, isAgentTerm, liveAgents, liveShells, shellClose, placeForSpace, liveSessions, stubFacts, isSessionId, isLogOf, largestFile, sameFacts, addressIds, idChanges } from "../lib/live.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "sh", name: "Ashdown", projects: [
    { id: "patrons", name: "patrons", folder: "~/IdeaProjects/Ashdown/patrons-OPC" } ] },
  { id: "fw", name: "Eastley", projects: [
    { id: "eastley", name: "Eastley", folder: "~/IdeaProjects/Eastley" },
    { id: "eastley-backend", name: "Eastley-backend", folder: "~/IdeaProjects/Eastley/Eastley-backend" } ] },
  { id: "os", name: "Open source", projects: [
    { id: "herdr-patchbay", name: "herdr-patchbay", folder: "~/IdeaProjects/herdr-patchbay" } ] } ] }), HOME);

const term = (address, argv0, extra = {}) => ({
  address, state: "live", parent: null,
  program: { key: argv0.split("/").pop(), agent: ["claude", "codex"].includes(argv0.split("/").pop()) },
  foreground: { argv: [argv0], pid: 100 + address.length, cwd: "/Users/a/x" },
  labels: {}, ...extra,
});

const SPACES = [
  { id: "sp1", name: "herdr-patchbay", tabs: [{ id: "tb1", name: "2", named: false }] },
  { id: "sp2", name: "patrons-OPC", tabs: [{ id: "tb2", name: "Ревью", named: true }] },
];

test("only claude/codex foregrounds with a session id are live agents", () => {
  const labelOutlivedItsAgent = term("t2", "/bin/zsh", { labels: { "revive.session": "old" } });
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1", "herdr.space": "sp1", "herdr.tab": "tb1" } }),
    labelOutlivedItsAgent,
    term("t3", "/usr/local/bin/codex", { labels: { "revive.session": "c1" } }),
    term("t4", "Python"),
    term("t5", "claude", { state: "finished", labels: { "revive.session": "s5" } }),
  ];
  const out = liveAgents(terms, { agents: [], spaces: SPACES, pids: {} });
  assert.deepEqual(out.map((a) => [a.address, a.id, a.agent]), [["t1", "s1", "claude"], ["t3", "c1", "codex"]]);
});

test("agents without labels fall back to the validated pid map", () => {
  const terms = [term("t1", "claude"), term("t2", "codex")];
  terms[0].foreground.pid = 42; terms[1].foreground.pid = 43;
  const out = liveAgents(terms, { agents: [], spaces: SPACES, pids: { 42: "s42", 43: "nope" } });
  assert.deepEqual(out.map((a) => a.id), ["s42", "nope"]);
});

test("status from agents(), else the terminal's word, else idle; space and tab names", () => {
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1", "herdr.space": "sp1", "herdr.tab": "tb1" }, title: "Spec work" }),
    term("t2", "claude", { labels: { "revive.session": "s2" }, status: "done" }),
    term("t3", "claude", { labels: { "revive.session": "s3" } }),
  ];
  const agents = [{ address: "t1", status: "working", space_name: "ignored-if-label", tab_name: "x" },
    { address: "t3", status: "blocked", space_name: "patrons-OPC", tab_name: "Ревью" }];
  const [a, b, c] = liveAgents(terms, { agents, spaces: SPACES, pids: {} });
  assert.equal(a.status, "working"); assert.equal(a.spaceName, "herdr-patchbay"); assert.equal(a.tabName, "Spec work");
  assert.equal(b.status, "done"); assert.equal(b.spaceName, null);
  assert.equal(c.status, "blocked"); assert.equal(c.spaceName, "patrons-OPC"); assert.equal(c.tabName, "Ревью");
});

test("an unnamed tab (Herdr calls it by its position) shows the terminal's title; a named tab's name beats it", () => {
  const terms = [term("t1", "claude", { labels: { "revive.session": "s1", "herdr.space": "sp2", "herdr.tab": "tb2" }, title: "T" })];
  assert.equal(liveAgents(terms, { agents: [], spaces: SPACES, pids: {} })[0].tabName, "Ревью");
  const unnamed = (title) => liveAgents([term("t1", "claude", { labels: { "revive.session": "s1", "herdr.space": "sp1", "herdr.tab": "tb1" }, title })], { agents: [], spaces: SPACES, pids: {} })[0].tabName;
  assert.equal(unnamed("Spec work"), "Spec work");
  assert.equal(unnamed(""), "2");
});

test("terminals a session started are its children, not sessions of their own; a finished child and a side branch are not listed", () => {
  const finishedChild = term("t7", "/bin/zsh", { parent: "t1", state: "finished" });
  const sideBranch = term("t6", "claude", { parent: "t1", labels: { "patchbay.side": "s1" } });
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1" } }),
    term("t9", "claude", { parent: "t1", name: "probe-oc", program: { name: "OpenCode" }, labels: { "revive.session": "child" } }),
    term("t8", "/bin/zsh", { parent: "t1", title: "zsh" }),
    finishedChild,
    sideBranch,
  ];
  const agents = [{ address: "t9", status: "working", tab: "tb9" }];
  const out = liveAgents(terms, { agents, spaces: SPACES, pids: {} });
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].children, [
    { id: "t9", address: "t9", kind: "terminal", name: "probe-oc", state: "working", what: "OpenCode", tab: null, program: null, beside: false },
    { id: "t8", address: "t8", kind: "terminal", name: "zsh", state: "idle", what: null, tab: null, program: { key: "zsh", name: "zsh", icon: null }, beside: false }]);
});

test("a session's children: its terminals, then the background tasks its log knows; none without either", () => {
  const kids = [{ id: "t9", address: "t9", kind: "terminal", name: "probe", state: "done", what: "Pi", tab: null }];
  const facts = { ...stubFacts(A()), tasks: [{ id: "toolu_1", name: "Check the design", type: "general", task: "Read it", agentId: "a1", startedAt: 5 }] };
  const [s] = liveSessions([A({ children: kids })], { s1: facts }, { version: 1, records: {} }, { config: CFG, exists: () => true });
  assert.deepEqual(s.children.map((k) => [k.kind, k.id, k.name, k.state]), [["terminal", "t9", "probe", "done"], ["task", "toolu_1", "Check the design", "working"]]);
  assert.equal(s.children[1].agentId, "a1"); assert.equal(s.children[1].task, "Read it");
  const [bare] = liveSessions([A()], {}, { version: 1, records: {} }, { config: CFG, exists: () => true });
  assert.deepEqual(bare.children, []);
});

test("cwd comes from revive.cwd, else the foreground cwd", () => {
  const terms = [term("t1", "claude", { labels: { "revive.session": "s1", "revive.cwd": "/Users/a/p" } }),
    term("t2", "claude", { labels: { "revive.session": "s2" } })];
  assert.deepEqual(liveAgents(terms, { agents: [], spaces: SPACES, pids: {} }).map((a) => a.cwd), ["/Users/a/p", "/Users/a/x"]);
});

test("a folder outside every project goes by space: project by id or folder basename, case-insensitive; else Other", () => {
  assert.deepEqual(placeForSpace(CFG, "HERDR-patchbay", null), { worldId: "os", projectId: "herdr-patchbay" });
  assert.deepEqual(placeForSpace(CFG, "patrons-OPC", null), { worldId: "sh", projectId: "patrons" });
  assert.deepEqual(placeForSpace(CFG, "Eastley-backend", null), { worldId: "fw", projectId: "eastley-backend" });
  assert.deepEqual(placeForSpace(CFG, "vpn", "/Users/a/IdeaProjects/Eastley/eastley-studio"),
    { worldId: "fw", projectId: "eastley" });
  assert.deepEqual(placeForSpace(CFG, "vpn", "/Users/a/IdeaProjects/vpn"), { worldId: null, projectId: null });
  assert.deepEqual(placeForSpace(CFG, null, null), { worldId: null, projectId: null });
});

test("a session started in another project's space still lands in the project of the folder it works in", () => {
  assert.deepEqual(placeForSpace(CFG, "patrons-OPC", "/Users/a/IdeaProjects/herdr-patchbay/mods"), { worldId: "os", projectId: "herdr-patchbay" });
  assert.deepEqual(placeForSpace(CFG, "HERDR-patchbay", "/Users/a"), { worldId: "os", projectId: "herdr-patchbay" });
});

test("session ids allowed into file names and find patterns", () => {
  assert.ok(isSessionId("0a1b2c3d-3333-4222-8333-444455556666"));
  assert.ok(!isSessionId("*")); assert.ok(!isSessionId("../x")); assert.ok(!isSessionId("")); assert.ok(!isSessionId(null));
});

const A = (over) => ({ address: "t1", id: "s1", agent: "claude", status: "working", children: [],
  cwd: "/Users/a/IdeaProjects/herdr-issues", spaceName: "herdr-patchbay", tabName: "Tab", ...over });

test("a live agent without a log still gets a row: tab name, state from Herdr", () => {
  const [s] = liveSessions([A()], {}, { version: 1, records: {} }, { config: CFG, exists: () => true });
  assert.equal(s.id, "s1"); assert.equal(s.name, "Tab"); assert.equal(s.state, "working");
  assert.equal(s.projectId, "herdr-patchbay"); assert.equal(s.position, "tab");
});

test("log facts win over the stub; a missing title falls back to the tab name", () => {
  const facts = { ...stubFacts(A()), title: null, branch: "issue-153", lastAt: 7, lastAssistantText: "Ок?",
    lastAssistantAt: 7, lastUserAt: 3 };
  const [s] = liveSessions([A({ status: "done" })], { s1: facts }, { version: 1, records: {} }, { config: CFG, exists: () => true });
  assert.equal(s.name, "Tab"); assert.equal(s.task, "#153"); assert.equal(s.state, "waiting"); assert.equal(s.question, "Ок?");
});

test("only live sessions: store records of other sessions are left out", () => {
  const store = { version: 1, records: { gone: { position: "asleep", archived: false, seenAt: 0, dismissedAt: 0, name: "Old" } } };
  const out = liveSessions([A()], {}, store, { config: CFG, exists: () => true });
  assert.deepEqual(out.map((s) => s.id), ["s1"]);
});

test("grouping follows the space, but a projectId set by the owner wins", () => {
  const store = { version: 1, records: { s2: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, projectId: "patrons" } } };
  const out = liveSessions([A(), A({ id: "s2", address: "t2" })], {}, store, { config: CFG, exists: () => true });
  const by = Object.fromEntries(out.map((s) => [s.id, s.projectId]));
  assert.deepEqual(by, { s1: "herdr-patchbay", s2: "patrons" });
});

test("two terminals with one session id give one row", () => {
  assert.equal(liveSessions([A(), A({ address: "t2" })], {}, null, { config: CFG, exists: () => true }).length, 1);
});

test("a watched path is a session's log only by its exact file name (Claude <id>.jsonl, Codex rollout-…<id>.jsonl)", () => {
  const id = "0a1b2c3d-3333-4222-8333-444455556666";
  assert.ok(isLogOf("claude", id, `/h/.claude/projects/-x/${id}.jsonl`));
  assert.ok(!isLogOf("claude", id, `/h/.claude/projects/-x/agent-${id}.jsonl`));
  assert.ok(!isLogOf("claude", id, `/h/.claude/projects/-x/${id}/subagents/a.jsonl`));
  assert.ok(isLogOf("codex", "019a", "/h/.codex/sessions/2026/11/10/rollout-2026-11-10T10-00-00-019a.jsonl"));
  assert.ok(!isLogOf("codex", "019a", "/h/.codex/sessions/2026/11/10/x-019a.jsonl"));
  assert.ok(!isLogOf("codex", "019a", "/h/.codex/sessions/2026/11/10/rollout-1-019a.jsonl.zst"));
});

test("several found logs (stat -f \"%z %N\" lines): the largest wins", () => {
  assert.equal(largestFile("10 /a/x.jsonl\n300 /b/x.jsonl\n20 /c dir/x.jsonl\n"), "/b/x.jsonl");
  assert.equal(largestFile("5 /c dir/x.jsonl\n"), "/c dir/x.jsonl");
  assert.equal(largestFile(""), null);
});

test("sameFacts compares every field", () => {
  const f = stubFacts(A());
  assert.ok(sameFacts(f, { ...f })); assert.ok(sameFacts(null, null));
  assert.ok(!sameFacts(f, { ...f, lastAt: 1 })); assert.ok(!sameFacts(null, f));
});

const SPACES2 = [
  { id: "sp1", name: "herdr-patchbay", active: true, tabs: [
    { id: "tb1", name: "1", named: false, active: true, settled: false },
    { id: "tb3", name: "Logs", named: true, active: false, settled: true } ] },
  { id: "sp2", name: "patrons-OPC", active: false, tabs: [{ id: "tb2", name: "2", named: false, active: true, settled: false }] },
];
const at = (space, tab) => ({ "herdr.space": space, "herdr.tab": tab });

test("shell terminals are live shells, one with no tab label too; agent terminals and shells in an agent's tab are not", () => {
  const shellInTheAgentsTab = term("t2", "/bin/zsh", { labels: at("sp1", "tb1") });
  const shellWithNoTabLabel = term("t8", "zsh");
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1", ...at("sp1", "tb1") } }),
    shellInTheAgentsTab,
    term("t3", "/bin/zsh", { labels: at("sp1", "tb3"), title: "make test" }),
    term("t4", "-bash", { labels: at("sp2", "tb2") }),
    term("t5", "fish", { parent: "t1", labels: at("sp1", "tb3") }),
    term("t6", "sh", { state: "finished", labels: at("sp2", "tb2") }),
    term("t7", "Python", { labels: at("sp2", "tb2") }),
    shellWithNoTabLabel,
  ];
  const out = liveShells(terms, SPACES2);
  assert.deepEqual(out.map((s) => s.address), ["t3", "t4", "t8"]);
  assert.deepEqual(out[0], { address: "t3", tab: "tb3", space: "sp1", spaceName: "herdr-patchbay", cwd: "/Users/a/x", title: "Logs", shown: false });
  assert.equal(out[1].spaceName, "patrons-OPC"); assert.equal(out[1].title, "2");
  assert.equal(out[2].tab, null); assert.equal(out[2].spaceName, null);
});

test("shellClose: a shell row's tab closes, its own child in the tab not counting; only its terminal when another program shares the tab or it has no tab; never an agent's, a child or a gone one", () => {
  const shellInTheAgentsTab = term("t2", "/bin/zsh", { labels: at("sp1", "tb1") });
  const childOfT3InItsTab = term("t5", "fish", { parent: "t3", labels: at("sp1", "tb3") });
  const programSharingT4sTab = term("t7", "Python", { labels: at("sp2", "tb2") });
  const shellWithNoTab = term("t8", "zsh");
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1", ...at("sp1", "tb1") } }),
    shellInTheAgentsTab,
    term("t3", "/bin/zsh", { labels: at("sp1", "tb3") }),
    term("t4", "-bash", { labels: at("sp2", "tb2") }),
    childOfT3InItsTab,
    term("t6", "sh", { state: "finished", labels: at("sp2", "tb2") }),
    programSharingT4sTab,
    shellWithNoTab,
  ];
  assert.deepEqual(shellClose(terms, new Set(), "t3"), ["tab.close", { id: "tb3", confirmed: true }]);
  assert.deepEqual(shellClose(terms, new Set(), "t4"), ["terminal.kill", { terminal: "t4" }]);
  assert.deepEqual(shellClose(terms, new Set(), "t8"), ["terminal.kill", { terminal: "t8" }]);
  for (const a of ["t1", "t2", "t5", "t6", "t7", "nope", null]) assert.equal(shellClose(terms, new Set(), a), null, String(a));
  assert.equal(shellClose(null, undefined, "t3"), null);
});

test("a terminal on another machine carries its tab and space ids without the machine, and Herdr knows them with it: closing its shell closes the machine's tab, its row finds its space", () => {
  const remote = term("vps-build/t2", "/bin/bash", { labels: at("sp9", "tb9") });
  const spaceList = [{ id: "vps-build/sp9", name: "root", machine: "vps-build", active: true,
    tabs: [{ id: "vps-build/tb9", name: "1", active: true }] }];
  assert.deepEqual(shellClose([remote], new Set(), "vps-build/t2"), ["tab.close", { id: "vps-build/tb9", confirmed: true }]);
  const [row] = liveShells([remote], spaceList, new Set());
  assert.equal(row.space, "vps-build/sp9");
  assert.equal(row.spaceName, "root");
  assert.equal(row.shown, true);
});

test("a session knows its tab, space, whether it is shown and settled", () => {
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1", ...at("sp1", "tb1") } }),
    term("t2", "claude", { labels: { "revive.session": "s2", ...at("sp1", "tb3") } }),
    term("t3", "claude", { labels: { "revive.session": "s3", ...at("sp2", "tb2") } }),
  ];
  const out = liveAgents(terms, { agents: [], spaces: SPACES2, pids: {} });
  assert.deepEqual(out.map((a) => [a.tab, a.space, a.shown, a.settled]),
    [["tb1", "sp1", true, false], ["tb3", "sp1", false, true], ["tb2", "sp2", false, false]]);
  const [s] = liveSessions([out[1]], {}, { version: 1, records: {} }, { config: CFG, exists: () => true });
  assert.equal(s.tab, "tb3"); assert.equal(s.space, "sp1"); assert.equal(s.shown, false); assert.equal(s.settled, true);
  assert.equal(s.childBlocked, false);
});

test("a blocked subagent makes its parent waiting and blocking", () => {
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1" } }),
    term("t9", "claude", { parent: "t1" }),
    term("t2", "claude", { labels: { "revive.session": "s2" } }),
    term("t8", "claude", { parent: "t2" }),
  ];
  const agents = [{ address: "t1", status: "working" }, { address: "t9", status: "blocked" },
    { address: "t2", status: "working" }, { address: "t8", status: "working" }];
  const live = liveAgents(terms, { agents, spaces: SPACES2, pids: {} });
  assert.deepEqual(live.map((a) => a.childBlocked), [true, false]);
  const by = Object.fromEntries(liveSessions(live, {}, null, { config: CFG, exists: () => true }).map((s) => [s.id, s]));
  assert.equal(by.s1.state, "waiting"); assert.equal(by.s1.blocking, true); assert.equal(by.s1.childBlocked, true);
  assert.equal(by.s2.state, "working"); assert.equal(by.s2.blocking, false);
});

test("an auto record does not pin the project: the session follows its space", () => {
  const empty = { version: 1, records: {} };
  const first = liveSessions([A({ spaceName: "herdr-patchbay" })], {}, empty, { config: CFG, exists: () => true });
  assert.equal(first[0].projectId, "herdr-patchbay");
  const store = ensureRecords(empty, first, 1);
  const [s] = liveSessions([A({ spaceName: "patrons-OPC" })], {}, store, { config: CFG, exists: () => true });
  assert.equal(s.projectId, "patrons"); assert.equal(s.worldId, "sh");
});


test("id changes: a terminal whose agent shows a new session id (/clear), the old id gone", () => {
  const before = [{ address: "t1", id: "a", agent: "claude" }, { address: "t2", id: "b", agent: "codex" }];
  const after = [{ address: "t1", id: "c", agent: "claude" }, { address: "t2", id: "b", agent: "codex" }];
  assert.deepEqual(idChanges(addressIds(before), after), [["a", "c"]]);
  assert.deepEqual(idChanges(addressIds(after), after), [], "nothing changed");
});

test("id changes: none when the new id already has a record (/resume of an older session)", () => {
  const prev = addressIds([{ address: "t1", id: "a", agent: "claude" }]);
  const now = [{ address: "t1", id: "b", agent: "claude" }];
  assert.deepEqual(idChanges(prev, now, { b: { name: "Old B" } }), [], "b keeps its own record");
  assert.deepEqual(idChanges(prev, now, { a: { name: "Fix CSV" } }), [["a", "b"]], "a fresh id still follows");
});

test("id changes: none on the first tick, none while the old id is live elsewhere, none for another agent", () => {
  const now = [{ address: "t1", id: "c", agent: "claude" }];
  assert.deepEqual(idChanges(null, now), []);
  assert.deepEqual(idChanges(new Map(), now), []);
  const prev = addressIds([{ address: "t1", id: "a", agent: "claude" }]);
  assert.deepEqual(idChanges(prev, [...now, { address: "t9", id: "a", agent: "claude" }]), [], "a moved, not replaced");
  assert.deepEqual(idChanges(prev, [{ address: "t1", id: "c", agent: "codex" }]), [], "claude quit, codex started");
  assert.deepEqual(idChanges(prev, [{ address: "t2", id: "c", agent: "claude" }]), [], "a new terminal");
  assert.deepEqual(idChanges(prev, undefined), []);
});

test("a forked side branch is not a live agent, even with Revive's session label", () => {
  const fork = ["claude", "--resume", "s1", "--fork-session", "--append-system-prompt", "x"];
  const parent = term("t1", "claude", { labels: { "revive.session": "s1" } });
  const viaFg = term("t2", "claude", { foreground: { argv: fork, pid: 7, cwd: "/x" }, labels: { "revive.session": "f1" } });
  const viaLabel = term("t3", "claude", { labels: { "revive.session": "f2", "patchbay.side": "s1" } });
  const out = liveAgents([parent, viaFg, viaLabel], { agents: [], spaces: SPACES, pids: {} });
  assert.deepEqual(out.map((a) => a.address), ["t1"]);
});

test("Herdr identifies agents by report or known key, never by a shell", () => {
 const t = (program, state = "live") => ({program, state});
 const known = new Set(["opencode", "zsh"]);
 assert.equal(isAgentTerm(t({key:"pi", agent:true}), new Set()), "pi");
 assert.equal(isAgentTerm(t({key:"opencode", agent:false}), known), "opencode");
 assert.equal(isAgentTerm(t({key:"opencode"}), new Set()), null);
 assert.equal(isAgentTerm(t({key:"zsh", shell:true}), known), null);
 assert.equal(isAgentTerm(t({key:"pi", agent:true}, "exited"), known), null);
 assert.equal(isAgentTerm(t(null), known), null);
 const terms = [term("a", "opencode", {program:{key:"opencode"},labels:{"herdr.tab":"one"}}), term("b", "zsh", {labels:{"herdr.tab":"one"}}),term("c", "zsh")];
 assert.deepEqual(liveShells(terms, [], known).map(x=>x.address), ["c"]);
});

test("a child terminal sits beside the session only when its tab is the session's tab", () => {
  const terms = [
    term("t1", "claude", { labels: { "revive.session": "s1", "herdr.space": "sp2", "herdr.tab": "tb1" } }),
    term("t5", "codex", { parent: "t1", labels: { "herdr.tab": "tb1" } }),
    term("t6", "codex", { parent: "t1", labels: { "herdr.tab": "tb2" } }),
    term("t7", "codex", { parent: "t1" }),
  ];
  const [s] = liveAgents(terms, { agents: [], spaces: SPACES, pids: {} });
  assert.deepEqual(s.children.map((k) => [k.id, k.beside]), [["t5", true], ["t6", false], ["t7", false]]);
  const [noTab] = liveAgents([term("t1", "claude", { labels: { "revive.session": "s1" } }), term("t5", "codex", { parent: "t1" })], { agents: [], spaces: SPACES, pids: {} });
  assert.equal(noTab.children[0].beside, false);
});

test("a child whose parent is gone or not live (an agent beside, --outlive-parent, outlives the session's terminal) is a session of its own, not a child of nothing", () => {
  const parentFinished = term("t5", "codex", { parent: "t1", labels: { "herdr.tab": "tb1" } });
  const parentNotAmongTheTerminals = term("t6", "codex", { parent: "t9" });
  const childOfALiveParent = term("t7", "codex", { parent: "t2" });
  const terms = [
    term("t1", "claude", { state: "finished", labels: { "revive.session": "s1" } }),
    parentFinished,
    parentNotAmongTheTerminals,
    term("t2", "claude", { labels: { "revive.session": "s2" } }),
    childOfALiveParent,
  ];
  const out = liveAgents(terms, { agents: [], spaces: SPACES, pids: {} });
  assert.deepEqual(out.map((a) => a.address), ["t5", "t6", "t2"]);
  assert.deepEqual(out.find((a) => a.address === "t2").children.map((k) => k.id), ["t7"]);
  assert.ok(out.every((a) => a.address === "t2" || a.children.length === 0));
});

test("a shell whose parent is gone or not live is a live shell; a live parent's shell is not", () => {
  const terms = [
    term("t1", "/bin/zsh", { state: "finished", labels: at("sp1", "tb3") }),
    term("t2", "/bin/zsh", { parent: "t1", labels: at("sp1", "tb3") }),
    term("t3", "/bin/zsh", { parent: "t9" }),
    term("t4", "/bin/zsh"),
    term("t5", "/bin/zsh", { parent: "t4" }),
  ];
  assert.deepEqual(liveShells(terms, SPACES2).map((s) => s.address), ["t2", "t3", "t4"]);
});

test("the conversation id: Revive's label, else the chat's binding, else the pid map; trusted only for an agent whose log is read", () => {
  const boot = 1000;
  const bindings = { t1: { pid: 102, boot, id: "bound1", path: "/b1.jsonl" }, t2: { pid: 102, boot, id: "bound2", path: "/b2.jsonl" } };
  const terms = [term("t1", "claude", { labels: { "revive.session": "label1" } }), term("t2", "claude"), term("t3", "codex"),
    term("t4", "nosuchagent", { program: { key: "nosuchagent", agent: true }, labels: { "revive.session": "label4" } })];
  const out = liveAgents(terms, { agents: [], spaces: SPACES, pids: { 102: "pid" }, bindings, boot });
  assert.deepEqual(out.map((a) => a.id), ["label1", "bound2", "pid", bareId("t4", 102)]);
  assert.ok(isBareId(out[3].id)); assert.equal(out[3].bare, true);
});

test("cwd is where the session started (revive.cwd), dir where its process works now (its worktree): they can differ", () => {
  const t = term("t1", "claude", { labels: { "revive.session": "s1", "revive.cwd": "/Users/a/p" },
    foreground: { argv: ["claude"], pid: 7, cwd: "/Users/a/p/.worktrees/w" } });
  const [a] = liveAgents([t], { agents: [], spaces: SPACES, pids: {} });
  assert.deepEqual([a.cwd, a.dir], ["/Users/a/p", "/Users/a/p/.worktrees/w"]);
  assert.equal(liveSessions([a], {}, null, { config: CFG, exists: () => true })[0].dir, "/Users/a/p/.worktrees/w");
});

test("an empty watch batch means Herdr reclaimed the watch and dropped what changed meanwhile, so it counts as the whole folder; a batch with paths is taken as it is", () => {
  assert.deepEqual(watchBatch("/c", []), ["/c"]);
  assert.deepEqual(watchBatch("/c", ["/c/p/a.jsonl"]), ["/c/p/a.jsonl"]);
});
