import { test } from "node:test";
import assert from "node:assert/strict";
import { portsOf } from "../lib/owner.js";

const term = (address, tab, pid, cwd, program = null) => ({
  address, labels: { "herdr.tab": tab }, foreground: { pid, cwd }, cwd, program,
});
const agent = (address, tab, pid, cwd) => term(address, tab, pid, cwd, { agent: true, key: "claude", name: "Claude Code" });
const shell = (address, tab, pid, cwd) => term(address, tab, pid, cwd, { agent: false, key: "zsh", name: "zsh" });

const worlds = [{ id: "sh", projects: [{ id: "patrons", name: "patrons", folder: "/p/patrons", repos: ["/p/repos"], worktreeRoots: ["/p/wt"] }] }];

function run(over) {
  const listeners = over.listeners ?? [{ pid: 100, port: 3000, command: "node" }];
  return portsOf({
    listeners, cwds: new Map(), procs: new Map(), terminals: [], tabs: { t1: {}, t2: {} }, worlds, home: "/Users/a", ...over,
  });
}

const procs = (rows) => new Map(rows.map(([pid, ppid, args]) => [pid, { ppid, args }]));
const ownerOf = (over) => run(over)[0].owner;

test("rule 1: an agent terminal's foreground pid is the agent itself, with its tab", () => {
  const owner = ownerOf({ terminals: [agent("a", "t1", 100, "/w/a")], procs: procs([[100, 1, "claude"]]) });
  assert.deepEqual(owner, { kind: "agent", name: "Claude Code", tab: "t1" });
});

test("rule 1: a plain shell's foreground pid is not an app", () => {
  const owner = ownerOf({ terminals: [shell("a", "t1", 100, "/w/a")], procs: procs([[100, 1, "node x"]]) });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 2: ancestry reaches an agent's foreground pid", () => {
  const owner = ownerOf({
    terminals: [agent("a", "t1", 10, "/w/a")],
    procs: procs([[100, 50, "node x"], [50, 10, "sh"], [10, 1, "claude"]]),
  });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 2: ancestry reaches a shell terminal whose tab has a session", () => {
  const owner = ownerOf({
    terminals: [shell("a", "t2", 10, "/w/a")],
    procs: procs([[100, 50, "node x"], [50, 10, "sh"], [10, 1, "zsh"]]),
  });
  assert.deepEqual(owner, { kind: "session", tab: "t2" });
});

test("rule 2: a shell in a tab without a session is not a session", () => {
  const owner = ownerOf({
    tabs: {}, terminals: [shell("a", "t2", 10, "/p/other")],
    procs: procs([[100, 10, "node x"], [10, 1, "zsh"]]), cwds: new Map([[100, "/Users/a/x"]]),
  });
  assert.equal(owner.kind, "outside");
});

test("rule 2: without Patchbay an agent terminal's tab is a session", () => {
  const owner = ownerOf({
    tabs: null, terminals: [agent("a", "t1", 10, "/w/a"), shell("b", "t9", 11, "/w/b")],
    procs: procs([[100, 11, "node x"], [11, 1, "zsh"]]), cwds: new Map([[100, "/Users/a/x"]]),
  });
  assert.equal(owner.kind, "outside");
  const mine = ownerOf({ tabs: null, terminals: [agent("a", "t1", 10, "/w/a")], procs: procs([[100, 10, "node"], [10, 1, "claude"]]) });
  assert.deepEqual(mine, { kind: "session", tab: "t1" });
});

test("rule 3: a folder under one session's folder", () => {
  const owner = ownerOf({ terminals: [agent("a", "t1", 10, "/w/a")], cwds: new Map([[100, "/w/a/sub"]]) });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 3: two sessions in a folder are no session", () => {
  const owner = ownerOf({
    terminals: [agent("a", "t1", 10, "/w/a"), agent("b", "t2", 11, "/w/a")], cwds: new Map([[100, "/w/a/sub"]]),
  });
  assert.equal(owner.kind, "outside");
});

test("rule 3: the deeper session folder wins", () => {
  const owner = ownerOf({
    terminals: [agent("a", "t1", 10, "/w/a"), agent("b", "t2", 11, "/w/a/sub")], cwds: new Map([[100, "/w/a/sub/x"]]),
  });
  assert.deepEqual(owner, { kind: "session", tab: "t2" });
});

test("rule 3: two terminals of one tab are one session", () => {
  const owner = ownerOf({
    terminals: [agent("a", "t1", 10, "/w/a"), shell("b", "t1", 11, "/w/a")], cwds: new Map([[100, "/w/a/sub"]]),
  });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 4: a project's worktree root", () => {
  const owner = ownerOf({ cwds: new Map([[100, "/p/wt/feature/x"]]) });
  assert.deepEqual(owner, { kind: "project", world: "sh", project: "patrons" });
});

test("rule 4: a project's folder and repos", () => {
  assert.equal(ownerOf({ cwds: new Map([[100, "/p/patrons"]]) }).kind, "project");
  assert.equal(ownerOf({ cwds: new Map([[100, "/p/repos/a"]]) }).kind, "project");
  assert.equal(ownerOf({ cwds: new Map([[100, "/p/patronsx"]]) }).kind, "outside");
});

test("rule 5: an app bundle with cwd /", () => {
  const owner = ownerOf({
    listeners: [{ pid: 100, port: 5000, command: "ControlCenter" }],
    procs: procs([[100, 1, "/Applications/X.app/Contents/MacOS/X"]]), cwds: new Map([[100, "/"]]),
  });
  assert.deepEqual(owner, { kind: "app", name: "ControlCenter" });
});

test("rule 5: a system path with a cwd outside home", () => {
  const owner = ownerOf({ procs: procs([[100, 1, "/usr/sbin/httpd -X"]]), cwds: new Map([[100, "/var/root"]]) });
  assert.equal(owner.kind, "app");
});

test("rule 5: a system path with a cwd under home is outside", () => {
  const owner = ownerOf({ procs: procs([[100, 1, "/opt/homebrew/bin/node x.js"]]), cwds: new Map([[100, "/Users/a/q"]]) });
  assert.equal(owner.kind, "outside");
});

test("rule 5: a pid missing everywhere is an app and does not throw", () => {
  assert.deepEqual(ownerOf({}), { kind: "app", name: "node" });
});

test("rule 2 comes before rule 5: Homebrew node under a session", () => {
  const owner = ownerOf({
    terminals: [agent("a", "t1", 10, "/w/a")],
    procs: procs([[100, 10, "/opt/homebrew/bin/node s.js"], [10, 1, "claude"]]), cwds: new Map([[100, "/opt/x"]]),
  });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 6: outside projects, home shortened", () => {
  const owner = ownerOf({ cwds: new Map([[100, "/Users/a/Downloads/demo"]]) });
  assert.deepEqual(owner, { kind: "outside", folder: "~/Downloads/demo" });
});

test("rule 6: a folder elsewhere stays whole", () => {
  assert.deepEqual(ownerOf({ cwds: new Map([[100, "/srv/x"]]) }), { kind: "outside", folder: "/srv/x" });
});

test("loops and ppid 0 and 1 end the walk", () => {
  const loop = procs([[100, 5, "node"], [5, 6, "sh"], [6, 5, "sh"]]);
  assert.equal(ownerOf({ procs: loop, cwds: new Map([[100, "/srv/x"]]) }).kind, "outside");
  assert.equal(ownerOf({ procs: procs([[100, 0, "node"]]), cwds: new Map([[100, "/srv/x"]]) }).kind, "outside");
  assert.equal(ownerOf({ procs: procs([[100, 1, "node"]]), cwds: new Map([[100, "/srv/x"]]) }).kind, "outside");
});

test("rows carry pid, port, command and what", () => {
  const [row] = run({ procs: procs([[100, 1, "node /x/vite.js"]]), cwds: new Map([[100, "/srv/x"]]) });
  assert.equal(row.pid, 100);
  assert.equal(row.port, 3000);
  assert.equal(row.command, "node");
  assert.equal(row.what, "node · vite.js");
});

test("a dead terminal owns neither a pid nor a folder", () => {
  const dead = { ...agent("a", "t1", 100, "/w/a"), state: "exited" };
  assert.equal(ownerOf({ terminals: [dead], cwds: new Map([[100, "/srv/x"]]) }).kind, "outside");
  const owner = ownerOf({ terminals: [dead], cwds: new Map([[100, "/w/a/sub"]]), procs: procs([[100, 1, "node"]]) });
  assert.equal(owner.kind, "outside");
});

test("a dead terminal does not make two sessions of one", () => {
  const dead = { ...agent("b", "t2", 11, "/w/a"), state: "dead" };
  const live = { ...agent("a", "t1", 10, "/w/a"), state: "live" };
  const owner = ownerOf({ terminals: [live, dead], cwds: new Map([[100, "/w/a/sub"]]) });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("a trailing slash on a terminal folder or a project root still matches", () => {
  assert.deepEqual(ownerOf({ terminals: [agent("a", "t1", 10, "/w/a/")], cwds: new Map([[100, "/w/a"]]) }), { kind: "session", tab: "t1" });
  assert.deepEqual(ownerOf({ terminals: [agent("a", "t1", 10, "/w/a")], cwds: new Map([[100, "/w/a/"]]) }), { kind: "session", tab: "t1" });
  const slashed = [{ id: "sh", projects: [{ id: "p", folder: "/q/p/", repos: [], worktreeRoots: [] }] }];
  assert.equal(ownerOf({ worlds: slashed, cwds: new Map([[100, "/q/p/x/"]]) }).kind, "project");
});

test("a session terminal at / owns nothing by folder, nor a project at /", () => {
  const owner = ownerOf({ terminals: [agent("a", "t1", 10, "/")], cwds: new Map([[100, "/srv/x"]]) });
  assert.equal(owner.kind, "outside");
  const root = [{ id: "sh", projects: [{ id: "p", folder: "/", repos: [], worktreeRoots: [] }] }];
  assert.equal(ownerOf({ worlds: root, cwds: new Map([[100, "/srv/x"]]) }).kind, "outside");
});

test("a terminal without a tab label owns nothing and does not throw", () => {
  const bare = { address: "z", foreground: { pid: 10, cwd: "/w/a" }, cwd: "/w/a", program: { agent: true, name: "Claude Code" } };
  const owner = ownerOf({ terminals: [bare], procs: procs([[100, 10, "node"], [10, 1, "claude"]]), cwds: new Map([[100, "/w/a/x"]]) });
  assert.equal(owner.kind, "outside");
});

const HOME = "/Users/a";
const atHome = (over) => ownerOf({ terminals: [shell("s", "t1", 10, HOME)], tabs: { t1: {} }, ...over });

test("rule 3: a shell pane at home in a session's tab does not take Docker under ~/Library", () => {
  const owner = atHome({
    listeners: [{ pid: 100, port: 49000, command: "com.docker.backend" }],
    procs: procs([[100, 1, "/Applications/Docker.app/Contents/MacOS/com.docker.backend services"]]),
    cwds: new Map([[100, `${HOME}/Library/Containers/com.docker.docker/Data`]]),
  });
  assert.deepEqual(owner, { kind: "app", name: "com.docker.backend" });
});

test("rule 3: a shell pane at home in a session's tab does not take the Gradle daemon under ~/.gradle", () => {
  const owner = atHome({
    listeners: [{ pid: 100, port: 54567, command: "java" }],
    procs: procs([[100, 1, `${HOME}/Library/Java/JavaVirtualMachines/jdk/Contents/Home/bin/java -cp x org.gradle.launcher.daemon.bootstrap.GradleDaemon`]]),
    cwds: new Map([[100, `${HOME}/.gradle/daemon/9.7.1`]]),
  });
  assert.deepEqual(owner, { kind: "app", name: "java" });
});

test("rule 3: a plain shell's folder is no session folder, only an agent's is", () => {
  const owner = ownerOf({ terminals: [shell("s", "t1", 10, "/w/a")], cwds: new Map([[100, "/w/a/sub"]]) });
  assert.equal(owner.kind, "outside");
});

test("rule 3: an agent sitting at home owns nothing by folder", () => {
  const owner = ownerOf({ terminals: [agent("a", "t1", 10, `${HOME}/`)], cwds: new Map([[100, `${HOME}/Downloads/demo`]]) });
  assert.deepEqual(owner, { kind: "outside", folder: "~/Downloads/demo" });
});

test("rule 2: a shell pane at home still owns the server started in it", () => {
  const owner = atHome({ procs: procs([[100, 10, "node x.js"], [10, 1, "zsh"]]), cwds: new Map([[100, `${HOME}/Library/x`]]) });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 2: ancestry reaching the terminal's own shell pid is that session, whatever runs in front", () => {
  const owner = ownerOf({
    terminals: [{ ...agent("a", "t1", 20, "/w/a"), pid: 10 }],
    procs: procs([[100, 50, "node x"], [50, 10, "sh"], [10, 1, "zsh"], [20, 10, "claude"]]), cwds: new Map([[100, "/srv/x"]]),
  });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 5: an app's own binary inside a bundle is an app even in a home folder", () => {
  const owner = ownerOf({
    listeners: [{ pid: 100, port: 7679, command: "Google Drive" }],
    procs: procs([[100, 1, "/Applications/Google Drive.app/Contents/MacOS/Google Drive --single_process"]]),
    cwds: new Map([[100, `${HOME}/Documents`]]),
  });
  assert.deepEqual(owner, { kind: "app", name: "Google Drive" });
});

test("rule 5: a runtime an IDE bundles, run in a home folder, is not an app", () => {
  const owner = ownerOf({
    listeners: [{ pid: 100, port: 8080, command: "java" }],
    procs: procs([[100, 1, "/Applications/IntelliJ IDEA.app/Contents/jbr/bin/java -cp a b.Main"]]),
    cwds: new Map([[100, `${HOME}/demo`]]),
  });
  assert.deepEqual(owner, { kind: "outside", folder: "~/demo" });
});

test("rule 5: Homebrew's framework Python lives in a bundle and is still not an app", () => {
  const owner = ownerOf({
    listeners: [{ pid: 100, port: 8000, command: "Python" }],
    procs: procs([[100, 1, "/opt/homebrew/Cellar/python/Frameworks/Python.framework/Resources/Python.app/Contents/MacOS/Python -m http.server 8000"]]),
    cwds: new Map([[100, `${HOME}/demo`]]),
  });
  assert.deepEqual(owner, { kind: "outside", folder: "~/demo" });
});

test("rule 5: a folder under ~/Library or in a dot-folder right under home is an app's", () => {
  assert.equal(ownerOf({ cwds: new Map([[100, `${HOME}/Library/Application Support/x`]]) }).kind, "app");
  assert.equal(ownerOf({ cwds: new Map([[100, `${HOME}/.m2`]]) }).kind, "app");
  assert.equal(ownerOf({ cwds: new Map([[100, `${HOME}/.cache/x/y`]]) }).kind, "app");
  assert.equal(ownerOf({ cwds: new Map([[100, `${HOME}/code/.hidden`]]) }).kind, "outside");
  assert.equal(ownerOf({ cwds: new Map([[100, HOME]]) }).kind, "outside");
});

test("rules 3 and 4 claim worktrees under ~/.herdr/worktrees before rule 5 sees the dot-folder", () => {
  const wt = `${HOME}/.herdr/worktrees/patrons/feature`;
  const herdrWorlds = [{ id: "sh", projects: [{ id: "patrons", folder: "/p/patrons", repos: [], worktreeRoots: [`${HOME}/.herdr/worktrees/patrons`] }] }];
  assert.deepEqual(ownerOf({ worlds: herdrWorlds, cwds: new Map([[100, `${wt}/app`]]) }), { kind: "project", world: "sh", project: "patrons" });
  const owner = ownerOf({ worlds: [], terminals: [agent("a", "t1", 10, wt)], cwds: new Map([[100, `${wt}/app`]]) });
  assert.deepEqual(owner, { kind: "session", tab: "t1" });
});

test("rule 4: the deepest project root wins over a parent project listed first", () => {
  const nested = [{ id: "fw", projects: [
    { id: "parent", folder: "/p/E", repos: [], worktreeRoots: [] },
    { id: "backend", folder: "/p/E/backend", repos: [], worktreeRoots: [] },
  ] }, { id: "other", projects: [{ id: "deeper", folder: "/p/E/backend/svc", repos: [], worktreeRoots: [] }] }];
  assert.deepEqual(ownerOf({ worlds: nested, cwds: new Map([[100, "/p/E/backend/src"]]) }), { kind: "project", world: "fw", project: "backend" });
  assert.deepEqual(ownerOf({ worlds: nested, cwds: new Map([[100, "/p/E/backend/svc/x"]]) }), { kind: "project", world: "other", project: "deeper" });
  assert.deepEqual(ownerOf({ worlds: nested, cwds: new Map([[100, "/p/E/E-backend"]]) }), { kind: "project", world: "fw", project: "parent" });
});

test("rule 1: an agent's own row is named by the agent, not by the CLI's version-number process name", () => {
  const [row] = run({
    listeners: [{ pid: 100, port: 50818, command: "2.1.332" }],
    terminals: [agent("a", "t1", 100, "/w/a")], procs: procs([[100, 1, "claude --resume 0fc319ad"]]),
  });
  assert.equal(row.what, "Claude Code");
  assert.equal(row.name, "Claude Code");
  assert.equal(row.command, "2.1.332");
});

const KNOWN = new Set(["claude", "codex"]);
const quiet = (address, tab, pid, cwd, extra = {}) => term(address, tab, pid, cwd, { key: "claude", name: "Claude Code", agent: false, ...extra });

test("an agent that has not reported its status is still an agent when its key is a known agent's: rule 1 names it", () => {
  const [row] = run({
    agentKeys: KNOWN, listeners: [{ pid: 100, port: 50818, command: "2.1.332" }],
    terminals: [quiet("a", "t1", 100, "/w/a")], procs: procs([[100, 1, "claude --resume x"]]),
  });
  assert.deepEqual(row.owner, { kind: "agent", name: "Claude Code", tab: "t1" });
  assert.equal(row.what, "Claude Code");
});

test("an agent that has not reported its status still lends its folder to rule 3 when its key is known", () => {
  assert.deepEqual(ownerOf({ agentKeys: KNOWN, terminals: [quiet("a", "t1", 10, "/w/a")], cwds: new Map([[100, "/w/a/sub"]]) }), { kind: "session", tab: "t1" });
});

test("a known key on a shell program, an unknown key, or no known keys at all is no agent unless it says agent", () => {
  const listener = { listeners: [{ pid: 100, port: 1, command: "x" }], procs: procs([[100, 1, "x"]]), cwds: new Map([[100, "/w/a/sub"]]) };
  const shellish = ownerOf({ ...listener, agentKeys: KNOWN, terminals: [quiet("a", "t1", 100, "/w/a", { shell: true })] });
  assert.deepEqual(shellish, { kind: "session", tab: "t1" });
  const unknown = ownerOf({ ...listener, agentKeys: KNOWN, terminals: [quiet("a", "t1", 100, "/w/a", { key: "aider" })] });
  assert.deepEqual(unknown, { kind: "session", tab: "t1" });
  assert.deepEqual(ownerOf({ ...listener, terminals: [quiet("a", "t1", 100, "/w/a")] }), { kind: "session", tab: "t1" });
  assert.equal(ownerOf({ cwds: new Map([[100, "/w/a/sub"]]), agentKeys: KNOWN, terminals: [quiet("a", "t1", 10, "/w/a", { shell: true })] }).kind, "outside");
});

test("a service in an unclaimed session worktree under ~/.herdr/worktrees is outside, not an app: Patchbay makes session worktrees there", () => {
  const owner = ownerOf({ worlds: [], cwds: new Map([[100, `${HOME}/.herdr/worktrees/x/y`]]) });
  assert.deepEqual(owner, { kind: "outside", folder: "~/.herdr/worktrees/x/y" });
});

const NAMES = new Map([["opencode", "OpenCode"], ["claude", "Claude Code"]]);
const openCode = (tab) => term("a", tab, 10, "/w/a", { agent: true, key: "opencode", name: "OpenCode" });

test("an agent's own background server is the agent, with its session's tab; a server the agent started for the project stays the session's", () => {
  const over = { agentNames: NAMES, terminals: [openCode("t1")], procs: procs([[100, 10, "/n/bin/opencode.exe serve --service"], [10, 1, "opencode"]]) };
  assert.deepEqual(ownerOf({ ...over, listeners: [{ pid: 100, port: 49374, command: "opencode.exe" }] }), { kind: "agent", name: "OpenCode", tab: "t1" });
  const dev = { ...over, procs: procs([[100, 10, "node server.js"], [10, 1, "opencode"]]) };
  assert.deepEqual(ownerOf(dev), { kind: "session", tab: "t1" });
});

test("an agent running outside Herdr is an agent too, with no tab, even in a project's folder or from an app whose path has spaces", () => {
  const owner = ownerOf({ agentNames: NAMES, cwds: new Map([[100, "/p/patrons"]]), listeners: [{ pid: 100, port: 60293, command: "claude" }],
    procs: procs([[100, 1, "/Users/a/Library/Application Support/Claude/claude.app/Contents/MacOS/claude --verbose"]]) });
  assert.deepEqual(owner, { kind: "agent", name: "Claude Code", tab: null });
  const renamed = ownerOf({ agentNames: NAMES, listeners: [{ pid: 100, port: 1, command: "2.1.346" }], procs: procs([[100, 1, "claude --resume"]]) });
  assert.equal(renamed.kind, "agent", "Claude names its process by its version");
});
