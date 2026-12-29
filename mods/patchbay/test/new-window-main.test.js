import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost, InputState, clickCx } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { until } from "./until.mjs";

const { default: Patchbay } = await import("../main.js");
const { agentChoices, newHandlers } = await import("../roles/new-create.js");

const dir = mkdtempSync(join(tmpdir(), "pb-neww-"));
after(() => rmSync(dir, { recursive: true }));
const HOME = "/Users/me";
const OPC = `${HOME}/w/patrons-OPC`, SVC = `${HOME}/w/patrons-SVC`, BACKEND = `${HOME}/w/backend`;
const CONFIG_JSON = { language: "en", defaultAgent: "claude", worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", type: "code-work", folder: OPC, repos: [SVC] }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", type: "code-product", folder: BACKEND }] }],
  trackers: { jira: { url: "https://jira.x" } } };
const PROGRAMS = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }];
const START = { name: "Loan limits", projectId: "patrons", where: "project", task: "AB-7", branch: "feature/AB-7-loan-limits",
  message: "Task AB-7", repo: null, existing: false, review: null };
const REVIEW = { name: "Review !8: X", projectId: "patrons", where: "worktree", task: "", branch: "feature/AB-8-x", message: "Review",
  repo: SVC, existing: true, review: "gitlab:shop/svc!8" };
const ESTIMATE = { ...START, name: "Estimate: Loan limits", projectId: null, branch: null };

let spawned = [], timers = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every(_ms, f) { timers.push(f); }, after() {} },
  notify() {}, sleep: () => new Promise(() => {}), stop_propagation() { this.stopped = (this.stopped ?? 0) + 1; } });
async function settle() {
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setImmediate(r));
    if (!spawned.length) continue;
    const now = spawned;
    spawned = [];
    await Promise.all(now);
  }
}
const tick = async () => { for (const f of timers) f(mkcx()); await settle(); };

const git = (cmd, args) => {
  if (cmd === "git" && args.includes("branch")) return { code: 0, stdout: "main\n", stderr: "" };
  if (cmd === "git" && args.includes("symbolic-ref")) return { code: 0, stdout: "main\n", stderr: "" };
  if (cmd === "test") return { code: 1, stdout: "", stderr: "" };
  if (cmd === "security") return { code: 44, stdout: "", stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
};
const notRepo = (folder) => (cmd, args) => (cmd === "git" && args[1] === folder ? { code: 128, stdout: "", stderr: "" } : git(cmd, args));
let fetched;
beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify(CONFIG_JSON));
  spawned = []; timers = []; fetched = [];
  globalThis.fetch = async (url) => { fetched.push(url); return { status: 500, ok: false, text: async () => "", json: async () => ({}) }; };
  resetHost({ appHome: dir, home: HOME, exec: git, programs: PROGRAMS, spaces: [{ id: "sp", name: "patrons", tabs: [{ id: "t0" }] }] });
});

async function openNew(over = {}) {
  H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", ...over };
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}
const redraw = (v) => { reset(); v.render(); };
const create = async (v) => { redraw(v); state.clicks["pb-new-create"]({}, mkcx()); await settle(); };
const gitAsks = (folder) => H.execs.filter(([c, a]) => c === "git" && a[1] === folder && a.includes("branch")).length;

function spacesGrowOnRun(grown) {
  let before = H.spaces;
  Object.defineProperty(H, "spaces", { configurable: true, enumerable: true, get: () => (H.runs.length ? grown : before), set: (v) => { before = v; } });
}

test("Create goes in order: the worktree, then the agent's tab, then PENDING and FIRST, and the close last, since the close ends this copy", async () => {
  const made = H.exec;
  H.exec = (cmd, args) => { if (cmd === "git" && args.includes("worktree")) H.events.push(["git", "worktree"]); return made(cmd, args); };
  const v = await openNew({ prefill: { ...START, where: "worktree", branch: "feature/AB-7-new" } });
  H.events.length = 0;
  await create(v);
  const order = H.events.map(([kind, what]) => `${kind}:${what}`).filter((e) => !e.startsWith("git:") || e === "git:worktree");
  assert.equal(order[0], "git:worktree");
  assert.deepEqual(order.filter((e) => e !== "git:worktree"), ["run:tab.new", "shared:patchbay.pending", "shared:patchbay.first", "close:ovN"]);
});

test("the agent's tab is the new tab that carries its name: the entry and its first message name it; with none seen they keep the space and the tabs before", async () => {
  try {
    spacesGrowOnRun([{ id: "sp", name: "patrons", tabs: [{ id: "t0" }, { id: "t9", name: "Loan limits", named: true }] }]);
    await create(await openNew({ prefill: START }));
    const entry = H.shared["patchbay.pending"].at(-1), first = H.shared["patchbay.first"].at(-1);
    assert.equal(entry.space, "sp");
    assert.equal(entry.tab, "t9");
    assert.ok(!("before" in entry));
    assert.equal(first.tab, "t9");
    assert.ok(!("before" in first));
  } finally { delete H.spaces; }
  resetHost({ appHome: dir, home: HOME, exec: git, programs: PROGRAMS, spaces: [{ id: "sp", name: "patrons", tabs: [{ id: "t0" }] }] });
  await create(await openNew({ prefill: START }));
  const entry = H.shared["patchbay.pending"].at(-1);
  assert.equal(entry.space, "sp");
  assert.deepEqual(entry.before, ["t0"]);
  assert.deepEqual(H.shared["patchbay.first"].at(-1).before, ["t0"]);
});

test("a project with no space of its own gets a new one, so its entry has no space yet, and both the entry and its first message rule out every tab there was", async () => {
  H.spaces = [{ id: "other", name: "misc", tabs: [{ id: "x1" }, { id: "x2" }] }];
  await create(await openNew({ prefill: START }));
  assert.equal(H.runs.at(-1)[0], "space.new");
  const entry = H.shared["patchbay.pending"].at(-1);
  assert.equal(entry.space, null);
  assert.deepEqual(entry.before, ["x1", "x2"]);
  assert.deepEqual(H.shared["patchbay.first"].at(-1).before, ["x1", "x2"]);
});

test("the agents offered are the installed ones that have a command to run", () => {
  assert.deepEqual(agentChoices([
    { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
    { key: "codex", run: ["codex"] },
    { key: "gone", name: "Gone", run: ["gone"], installed: false },
    { key: "bare", name: "Bare", run: [] },
  ]), [{ key: "claude", name: "Claude Code" }, { key: "codex", name: "codex" }]);
  assert.deepEqual(agentChoices(null), []);
});

test("the footer says loading, with Create off, until the config, the programs and, for a worktree, the branches are in", async () => {
  let answerGit;
  const branchesLater = new Promise((r) => { answerGit = r; });
  H.exec = (cmd, args) => (cmd === "git" && args.includes("branch") && args[1] === BACKEND ? branchesLater.then(() => git(cmd, args)) : git(cmd, args));
  const loading = t("en", "new.loading");
  H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", projectId: "backend" };
  const v = new Patchbay();
  v.init({}, mkcx());
  reset(); v.render();
  assert.ok(state.texts.includes(loading), "no config yet");
  await until(() => v.ns.where === "worktree" && v.ns.programs, "the config and the programs are read");
  assert.equal(v.ns.where, "worktree");
  const programs = v.ns.programs;
  v.ns.programs = null;
  redraw(v);
  assert.ok(state.texts.includes(loading), "the programs are not in");
  v.ns.programs = programs;
  redraw(v);
  assert.equal(v.nsPlan().error, "no-git-info");
  assert.ok(state.texts.includes(loading), "the branches are still asked");
  assert.ok(!state.clicks["pb-new-create"]);
  answerGit();
  await until(() => v.nsPlan().error !== "no-git-info", "the branches are in");
  redraw(v);
  assert.ok(!state.texts.includes(loading));
  assert.notEqual(v.nsPlan().error, "no-git-info");
});

test("with Claude missing and no agent chosen the form starts on an installed one and remembers it", async () => {
  const file = join(dir, "data", "patchbay", "config.json");
  const { defaultAgent: _unset, ...unchosen } = CONFIG_JSON;
  writeFileSync(file, JSON.stringify(unchosen));
  H.programs = [{ key: "opencode", name: "OpenCode", run: ["opencode"], installed: true }];
  const v = await openNew({ projectId: "patrons" });
  assert.equal(v.ns.agent, "opencode");
  await create(v);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).lastAgent, "opencode");
});

test("the form starts with the access of the settings, not of a window that has read none yet", async () => {
  const file = join(dir, "data", "patchbay", "config.json");
  for (const [access, flags] of [["full", ["--dangerously-skip-permissions"]], ["ask", ["--permission-mode", "manual"]]]) {
    writeFileSync(file, JSON.stringify({ ...CONFIG_JSON, access }));
    const v = await openNew({ projectId: "patrons" });
    assert.equal(v.ns.launch.perm, access);
    assert.deepEqual(v.nsPlan().agentArgv.slice(1, 1 + flags.length), flags);
  }
});

test("knownAgents failing leaves the window with no agents, so it says why instead of loading for ever", async () => {
  H.agentsFail = new Error("hc down");
  const v = await openNew({ projectId: "patrons" });
  assert.deepEqual(v.ns.programs, []);
  assert.ok(!state.texts.includes(t("en", "new.loading")));
  assert.equal(v.nsPlan().error, "no-agents");
  assert.ok(state.texts.includes(t("en", "new.error.no-agents")));
  assert.ok(!state.clicks["pb-new-create"]);
});

test("with no project asked the first one is chosen; an asked project that is known is kept, an unknown one gives the first", async () => {
  assert.equal((await openNew()).ns.projectId, "patrons");
  assert.equal((await openNew({ projectId: "backend" })).ns.projectId, "backend");
  assert.equal((await openNew({ projectId: "nope" })).ns.projectId, "patrons");
});

test("picking a project: a prefill's repo not among its folders is dropped; a review stays a worktree and an estimate (no branch) the project folder, else the project's own place", async () => {
  const pick = async (v, id) => { newHandlers(v, v.ns.config).pickProject(id, mkcx()); await settle(); };
  const review = await openNew({ prefill: REVIEW });
  await pick(review, "backend");
  assert.equal(review.ns.prefill.repo, null);
  assert.equal(review.ns.where, "worktree");
  const estimate = await openNew({ prefill: ESTIMATE });
  await pick(estimate, "backend");
  assert.equal(estimate.ns.where, "project");
  const start = await openNew({ prefill: START });
  await pick(start, "backend");
  assert.equal(start.ns.where, "worktree");
  await pick(start, "patrons");
  assert.equal(start.ns.where, "project");
});

test("git is asked once per folder: picking the same project again asks nothing new", async () => {
  const v = await openNew({ projectId: "backend" });
  assert.equal(gitAsks(BACKEND), 1);
  newHandlers(v, v.ns.config).pickProject("backend", mkcx());
  await settle();
  assert.equal(gitAsks(BACKEND), 1);
});

test("a folder git cannot make a worktree of: a worktree cannot be chosen (the tile is off) and a start falls back to the project folder; a review stays a worktree and git's error at Create says why", async () => {
  H.exec = notRepo(BACKEND);
  const v = await openNew({ projectId: "backend" });
  assert.equal(v.ns.where, "project");
  newHandlers(v, v.ns.config).where("worktree", mkcx());
  assert.equal(v.ns.where, "project");
  H.exec = notRepo(SVC);
  const review = await openNew({ prefill: REVIEW });
  assert.equal(review.ns.where, "worktree");
  await create(review);
  assert.ok(!H.runs.some(([n]) => n === "tab.new" || n === "space.new"));
  assert.ok(review.ns.gitError);
});

test("a prefill's branch is checked out as it is (existing) only while it is the branch typed, a review's always", async () => {
  const pf = { ...START, where: "worktree", existing: true };
  const v = await openNew({ prefill: pf });
  assert.equal(v.nsInput().existing, true);
  v.ns.inputs.branch.set_value("feature/other");
  assert.equal(v.nsInput().existing, false);
  const review = await openNew({ prefill: REVIEW });
  review.ns.inputs.branch.set_value("feature/other");
  assert.equal(review.nsInput().existing, true);
});

test("a prefill's task asks no lookup: its name is filled and the lookup cleared", async () => {
  const v = await openNew({ prefill: START });
  assert.equal(v.ns.lookup, null);
  await tick();
  assert.deepEqual(fetched, []);
  assert.equal(v.ns.inputs.name.value(), "Loan limits");
});

test("a change in any field clears git's error and the new project's error", async () => {
  const v = await openNew();
  for (const key of Object.keys(v.ns.inputs)) {
    Object.assign(v.ns, { gitError: "fatal", createError: "no room" });
    v.ns.inputs[key].fire("change");
    assert.equal(v.ns.gitError, null, key);
    assert.equal(v.ns.createError, null, key);
  }
});

test("the window's inputs are made in init, never in render (InputState.new needs a live host call)", async () => {
  const made = InputState.new;
  let calls = 0;
  InputState.new = (o) => { calls++; return made(o); };
  try {
    const v = await openNew();
    const inInit = calls;
    assert.equal(inInit, Object.keys(v.ns.inputs).length);
    redraw(v);
    v.startCreate(null);
    redraw(v);
    assert.equal(calls, inInit);
  } finally { InputState.new = made; }
});

test("keys: Esc cancels, ⌘Enter creates, Tab and Shift-Tab go round the fields on view; each is stopped, any other key passes", async () => {
  const v = await openNew({ projectId: "patrons" });
  const key = (keystroke) => { const cx = mkcx(); v.newKeys({ keystroke }, cx); return cx.stopped ?? 0; };
  v.ns.focus = "name";
  assert.equal(key("tab"), 1);
  assert.equal(v.ns.inputs.task.focusAsked, 0, "Advanced is closed: Tab stays on the name");
  v.ns.advanced = true;
  key("tab");
  assert.equal(v.ns.inputs.task.focusAsked, 1);
  v.ns.focus = "name";
  key("shift-tab");
  assert.equal(v.ns.inputs.first.focusAsked, 1);
  assert.equal(key("a"), 0);
  assert.deepEqual(H.closed, []);
  assert.equal(key("escape"), 1);
  assert.deepEqual(H.closed, ["ovN"]);
  H.closed.length = 0;
  assert.equal(key("cmd-enter"), 1);
  await settle();
  assert.ok(H.runs.some(([n]) => n === "tab.new"));
});

test("a GitHub #N in no project is never looked up (its repo is the project's remote): nothing is spawned and no lookup is counted", async () => {
  const v = await openNew();
  v.ns.projectId = null;
  v.ns.inputs.task.set_value("#12");
  v.ns.lookup = { text: "#12", at: Date.now() - 10000 };
  const seq = v.ns.lookupSeq;
  let spawns = 0;
  v.lookupTick({ spawn: () => { spawns++; } });
  assert.equal(spawns, 0);
  assert.equal(v.ns.lookupSeq, seq);
  v.ns.projectId = "backend";
  v.ns.lookup = { text: "#12", at: Date.now() - 10000 };
  v.lookupTick({ spawn: () => { spawns++; } });
  assert.equal(spawns, 1, "in a project it is looked up");
});

const RESUME_ID = "0b6e4f1a-2c3d-4e5f-8a9b-1c2d3e4f5a6b";
const RESUMED = { projectId: "backend", where: "worktree", name: "Limits", task: "AB-7", agent: "claude", resume: { agent: "claude", id: RESUME_ID } };
const WITH_CODEX = [...PROGRAMS, { key: "codex", name: "Codex", run: ["codex"], installed: true }];

test("a resume shows no first-message field and no agent choice; Tab never lands on the hidden field", async () => {
  const v = await openNew({ prefill: RESUMED });
  assert.equal(v.ns.advanced, true);
  assert.ok(state.ids.includes("pb-new-task") && state.ids.includes("pb-new-from"), "the rest of Advanced stays");
  assert.ok(!state.ids.includes("pb-new-first"), "no first message: the conversation already has one");
  assert.ok(!state.ids.includes("pb-new-agent"), "no agent choice: the conversation's agent goes on");
  v.ns.focus = "name";
  v.newKeys({ keystroke: "shift-tab" }, mkcx());
  assert.equal(v.ns.inputs.first.focusAsked, 0);
  assert.equal(v.ns.inputs.from.focusAsked, 1);
  v.ns.advanced = false;
  redraw(v);
  assert.ok(!state.texts.includes(t("en", "new.advanced.hint")), "the folded hint names no agent and no first message");
  assert.ok(state.texts.includes(t("en", "new.advanced.hint.resume")));
});

test("a resume's agent is the conversation's: the footer names it, whatever the default agent is", async () => {
  H.programs = WITH_CODEX;
  const v = await openNew({ prefill: { ...RESUMED, agent: "codex", resume: { agent: "codex", id: "019a-codex" } } });
  assert.equal(v.ns.agent, "codex");
  assert.ok(state.texts.includes(t("en", "new.creates", { path: "~/.herdr/worktrees/backend/limits", agent: "Codex" })));
});

test("Create on a resume makes the worktree and resumes the conversation in it, with no first message", async () => {
  const v = await openNew({ prefill: RESUMED });
  await create(v);
  const path = `${HOME}/.herdr/worktrees/backend/limits`;
  assert.ok(H.execs.some(([c, a]) => c === "git" && a.includes("worktree") && a.includes(path)));
  const tab = H.runs.find(([n]) => n === "tab.new" || n === "space.new");
  assert.equal(tab[1].folder, path);
  assert.deepEqual(tab[1].argv, ["claude", "--permission-mode", "manual", "--resume", RESUME_ID]);
  assert.equal(H.shared["patchbay.first"] ?? null, null);
  const entry = H.shared["patchbay.pending"].at(-1);
  assert.deepEqual([entry.cwd, entry.name, entry.task, entry.projectId], [path, "Limits", "AB-7", "backend"]);
});

test("a resume may go to the project folder instead: the conversation goes on there", async () => {
  const v = await openNew({ prefill: RESUMED });
  newHandlers(v, v.ns.config).where("project", mkcx());
  await create(v);
  const tab = H.runs.find(([n]) => n === "tab.new" || n === "space.new");
  assert.deepEqual([tab[1].folder, tab[1].argv], [BACKEND, ["claude", "--permission-mode", "manual", "--resume", RESUME_ID]]);
  assert.ok(!H.execs.some(([c, a]) => c === "git" && a.includes("worktree")));
});

test("a prefill's resume from outside is checked: an unknown agent or an id that is not a session id is no resume", async () => {
  const bad = await openNew({ prefill: { ...RESUMED, resume: { agent: "claude", id: "--x" } } });
  assert.equal(bad.ns.prefill.resume, undefined);
  assert.ok(state.ids.includes("pb-new-first"));
  const unknown = await openNew({ prefill: { ...RESUMED, resume: { agent: "rm", id: RESUME_ID } } });
  assert.equal(unknown.ns.prefill.resume, undefined);
});

const RU_RESUME = { ...RESUMED, name: "Лимиты выдачи книг", task: "", branch: `history-${RESUME_ID.slice(0, 8)}` };

test("a resume of a Russian-named conversation opens ready to create: its branch is history-<id8>, Create makes that worktree", async () => {
  const v = await openNew({ prefill: RU_RESUME });
  assert.equal(v.ns.inputs.branch.value(), "history-0b6e4f1a");
  assert.ok(state.clicks["pb-new-create"], "no error: Create is on");
  await create(v);
  const path = `${HOME}/.herdr/worktrees/backend/history-0b6e4f1a`;
  assert.deepEqual(H.runs.find(([n]) => n === "tab.new" || n === "space.new")[1].folder, path);
});

test("a resume's branch that already exists is said as for any typed branch that exists: branch-exists, Create off", async () => {
  H.exec = (cmd, args) => (cmd === "git" && args.includes("branch") ? { code: 0, stdout: "main\nhistory-0b6e4f1a\n", stderr: "" } : git(cmd, args));
  const v = await openNew({ prefill: RU_RESUME });
  assert.equal(v.nsPlan().error, "branch-exists");
  assert.ok(state.texts.includes(t("en", "new.error.branch-exists", { agent: "Claude Code", base: "" })));
  assert.ok(!state.clicks["pb-new-create"]);
});

test("a resume with no project keeps the worktree when a project is picked", async () => {
  const v = await openNew({ prefill: { ...RU_RESUME, projectId: null } });
  newHandlers(v, v.ns.config).pickProject("patrons", mkcx());
  await settle();
  assert.equal(v.ns.where, "worktree");
});

const CODEX_CACHE = JSON.stringify({ models: [{ slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list",
  supported_reasoning_levels: [{ effort: "low" }, { effort: "ultra" }] }] });
const withCodexCache = (cmd, args) => (cmd === "sh" && String(args[1]).includes("models_cache.json")
  ? { code: 0, stdout: `model\tgpt-6.2-sol\nmodel_reasoning_effort\tlow\ncatalog\t${CODEX_CACHE}\n`, stderr: "" } : git(cmd, args));

test("a new session asks for permission by default, though Advanced stays folded", async () => {
  await create(await openNew({ prefill: START }));
  assert.deepEqual(H.runs.find(([n]) => n === "tab.new" || n === "space.new")[1].argv,
    ["claude", "--permission-mode", "manual", "--name", "Loan limits"]);
});

test("Codex: its models come from its cache; picked permissions, model and effort reach its command; another agent resets them", async () => {
  H.programs = WITH_CODEX;
  H.exec = withCodexCache;
  const v = await openNew({ prefill: START });
  const h = newHandlers(v, v.ns.config);
  h.pickAgent("codex", mkcx());
  redraw(v);
  assert.ok(v.ns.advanced);
  assert.ok(state.ids.includes("pb-new-perm"));
  h.toggleList("model", mkcx());
  redraw(v);
  assert.ok(state.ids.includes("pb-new-model-gpt-6.2-sol"), "the cache's model is offered");
  h.pickPerm("review", mkcx());
  h.pickModel("gpt-6.2-sol", mkcx());
  h.pickEffort("ultra", mkcx());
  await create(v);
  assert.deepEqual(H.runs.find(([n]) => n === "tab.new" || n === "space.new")[1].argv,
    ["codex", "--approve-for-me", "-m", "gpt-6.2-sol", "-c", 'model_reasoning_effort="ultra"']);
  const again = await openNew({ prefill: START });
  const h2 = newHandlers(again, again.ns.config);
  h2.pickAgent("codex", mkcx());
  h2.pickModel("gpt-6.2-sol", mkcx());
  h2.pickAgent("claude", mkcx());
  assert.deepEqual(again.ns.launch, { perm: "ask", model: null, effort: null });
});

test("folding Advanced closes an open permissions list; OpenCode gets no launch fields", async () => {
  const v = await openNew({ prefill: START });
  const h = newHandlers(v, v.ns.config);
  h.toggleList("perm", mkcx());
  h.advanced(mkcx());
  assert.equal(v.ns.list, null);
  redraw(v);
  assert.ok(state.ids.includes("pb-new-perm"));
  v.ns.agent = "opencode";
  redraw(v);
  assert.ok(!state.ids.includes("pb-new-perm"));
});

test("New session: an open list floats over the fields; a press beside it closes it, and that press landing on the field does not reopen it", async () => {
  const v = await openNew({ prefill: START });
  const h = newHandlers(v, v.ns.config);
  h.toggleList("project", mkcx());
  redraw(v);
  assert.ok(state.ids.includes("pb-new-project-pop"), "the list sits in a popup under the field");
  assert.ok(state.ids.includes("pb-new-project-list"));
  state.on["pb-new-project-list"].on_mouse_down_out({ position: { x: 5, y: 5 } }, mkcx());
  assert.equal(v.ns.list, null, "a press beside the list closes it");
  redraw(v);
  assert.ok(!state.ids.includes("pb-new-project-list"));
  state.mouse["pb-new-project"].left({ position: { x: 5, y: 5 } }, mkcx());
  state.clicks["pb-new-project"]({}, mkcx());
  assert.equal(v.ns.list, null, "the same press on the field does not reopen it");
  state.mouse["pb-new-project"].left({ position: { x: 40, y: 9 } }, mkcx());
  state.clicks["pb-new-project"]({}, mkcx());
  assert.equal(v.ns.list, "project", "a later press on the field opens it");
});

test("New session: a press on an open list stops at the list, so the field under it takes no press", async () => {
  const v = await openNew({ prefill: START });
  const h = newHandlers(v, v.ns.config);
  h.advanced(mkcx());
  h.toggleList("perm", mkcx());
  redraw(v);
  const stops = (call) => { const c = clickCx(); call(c); return c.stopped; };
  assert.equal(stops((c) => state.clicks["pb-new-perm-auto"]({}, c)) > 0, true, "a row stops its click");
  assert.equal(stops((c) => state.clicks["pb-new-perm-list"]({}, c)), 1, "the list stops a click on its padding");
  assert.equal(stops((c) => state.mouse["pb-new-perm-list"].left({ position: { x: 1, y: 1 } }, c)), 1, "and the press itself");
});

test("New session: closing the project list without a pick puts the cursor back in the name; a world press with no new project does nothing", async () => {
  const v = await openNew({ prefill: START });
  const h = newHandlers(v, v.ns.config);
  h.toggleList("project", mkcx());
  assert.equal(v.ns.focus, "find");
  h.toggleList("project", mkcx());
  assert.deepEqual([v.ns.list, v.ns.focus], [null, "name"]);
  assert.ok(v.ns.inputs.name.focusAsked >= 1);
  assert.equal(v.ns.create, null);
  h.toggleList("world", mkcx());
  assert.equal(v.ns.create, null);
});
