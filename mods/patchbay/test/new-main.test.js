import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost, InputState } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";
import { until } from "./until.mjs";

const { default: Patchbay } = await import("../main.js");

const dir = mkdtempSync(join(tmpdir(), "pb-newm-"));
after(() => rmSync(dir, { recursive: true }));
const HOME = "/Users/me";
const OPC = `${HOME}/w/patrons-OPC`, SVC = `${HOME}/w/patrons-SVC`;
const CONFIG_JSON = { language: "en", defaultAgent: "claude", worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", type: "code-work", folder: OPC, repos: [SVC] }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", type: "code-product", folder: `${HOME}/w/backend` }] }],
  trackers: { jira: { url: "https://jira.x" }, gitlab: { url: "https://gl.x" } } };
const CONFIG = parseConfig(JSON.stringify(CONFIG_JSON), HOME);
const PROGRAMS = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }];
const NOW = Date.now();
const SNAP = { version: 1, at: NOW - 60000, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW } }, issues: [
  { source: "jira", key: "AB-7", title: "Loan limits", status: "Ready to Dev", type: "Task", updatedAt: NOW, url: "https://jira.x/browse/AB-7" },
  { source: "github", key: "Eastley/backend#553", title: "CSV export", status: "", type: "", repo: "Eastley/backend", updatedAt: NOW, url: "https://github.com/Eastley/backend/issues/553" }],
  mrs: [], remotes: { at: NOW, map: { [`${HOME}/w/backend`]: "github.com/eastley/backend" }, key: "" }, seen: { at: NOW - 1000, mrs: {}, issues: [] } };

let spawned = [], timers = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every(_ms, f) { timers.push(f); }, after() {} },
  focus_handle: () => ({ focus() {} }), notify() {}, sleep: () => new Promise(() => {}), stop_propagation() {} });
async function settle() { for (let i = 0; i < 50; i++) { await new Promise((r) => setImmediate(r)); if (!spawned.length) continue; const now = spawned; spawned = []; await Promise.all(now); } }
const tick = async () => { for (const f of timers) f(mkcx()); await settle(); };
const turnsWithoutAwaitingTheRequestStillOut = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };

const KEYCHAIN_ITEM_NOT_FOUND = 44;
const git = (cmd, args) => {
  if (cmd === "git" && args.includes("branch")) return { code: 0, stdout: "main\nfeature/AB-2038-ident\n", stderr: "" };
  if (cmd === "git" && args.includes("symbolic-ref")) return { code: 0, stdout: "main\n", stderr: "" };
  if (cmd === "test") return { code: 1, stdout: "", stderr: "" };
  if (cmd === "security") return { code: KEYCHAIN_ITEM_NOT_FOUND, stdout: "", stderr: "" };
  return { code: 0, stdout: "", stderr: "" };
};
let fetched;
beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify(CONFIG_JSON));
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  spawned = []; timers = []; fetched = [];
  globalThis.fetch = async (url, init) => { fetched.push([url, init]); return { status: 500, ok: false, text: async () => "", json: async () => ({}) }; };
  resetHost({ appHome: dir, home: HOME, exec: git, spaces: [{ id: "sp", name: "patrons", tabs: [] }] });
});

async function openNew(prefill) {
  H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", ...(prefill ? { prefill } : {}) };
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  v.ns.programs = PROGRAMS;
  reset(); v.render();
  return v;
}
const values = (v) => Object.fromEntries(Object.entries(v.ns.inputs).map(([k, s]) => [k, s.value()]));
const redraw = (v) => { reset(); v.render(); };

const START = { name: "Loan limits", projectId: null, where: "project", task: "AB-7", branch: "feature/AB-7-loan-limits",
  message: "Task AB-7: Loan limits\nhttps://jira.x/browse/AB-7\nWork in branch feature/AB-7-loan-limits.", repo: null, existing: false, review: null };

test("New session with a prefill: fields filled (the first message shown on one line, sent with its lines), advanced open, no project guessed, Create disabled until one is picked; once picked, the Ashdown project works in its folder, the branch only a label", async () => {
  const v = await openNew(START);
  assert.equal(v.ns.projectId, null, "no project: none is guessed");
  assert.equal(v.ns.advanced, true);
  assert.equal(v.ns.focus, "project");
  const vals = values(v);
  assert.equal(vals.name, "Loan limits"); assert.equal(vals.task, "AB-7"); assert.equal(vals.branch, "feature/AB-7-loan-limits");
  assert.equal(vals.first, "Task AB-7: Loan limits https://jira.x/browse/AB-7 Work in branch feature/AB-7-loan-limits.", "shown on one line");
  assert.ok(state.texts.includes(t("en", "new.error.no-project")), "the footer asks for a project");
  assert.ok(state.texts.includes(t("en", "new.project.pick")), "the empty project field says so");
  assert.ok(!state.clicks["pb-new-create"], "Create is off");
  state.clicks["pb-new-project"]({}, mkcx()); redraw(v);
  state.itemClicks["pb-new-plist"]("patrons", mkcx()); await settle(); redraw(v);
  assert.equal(v.ns.projectId, "patrons");
  assert.equal(v.ns.where, "project");
  assert.equal(v.ns.focus, "name");
  assert.ok(state.clicks["pb-new-create"], "Create is on");
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  const tab = H.runs.find(([n]) => n === "tab.new");
  assert.equal(tab[1].folder, OPC);
  assert.ok(!("task" in tab[1]), "the message is not part of the command line");
  const first = H.shared["patchbay.first"].at(-1);
  assert.equal(first.text, START.message);
  assert.equal(first.cwd, OPC);
  assert.equal(first.at, H.shared["patchbay.pending"].at(-1).at);
  assert.equal(tab[1].name, "Loan limits");
  assert.ok(!H.execs.some(([c, a]) => c === "git" && a.includes("worktree")), "nothing is checked out in the main folder");
  const entry = H.shared["patchbay.pending"].at(-1);
  assert.equal(entry.projectId, "patrons"); assert.equal(entry.task, "AB-7");
  assert.deepEqual(H.closed, ["ovN"]);
});

test("a review's prefill: a worktree on the author's branch from SVC, the review id goes on the record", async () => {
  resetHost({ appHome: dir, home: HOME, exec: git, spaces: [] }); timers = [];
  const r = await openNew({ name: "Review !1236: ident", projectId: "patrons", where: "worktree", task: "AB-2038", branch: "feature/AB-2038-ident",
    message: "Review", repo: SVC, existing: true, review: "gitlab:shop/svc!1236" });
  assert.equal(r.ns.focus, "name");
  assert.ok(state.clicks["pb-new-create"], "a known project: Create is on");
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  assert.deepEqual(H.execs.filter(([c]) => c === "git").map(([, a]) => a).filter((a) => a.includes("fetch") || a.includes("worktree")), [
    ["-C", SVC, "fetch", "origin", "+refs/heads/feature/AB-2038-ident:refs/remotes/origin/feature/AB-2038-ident"],
    ["-C", SVC, "worktree", "add", `${HOME}/.herdr/worktrees/patrons-SVC/feature/AB-2038-ident`, "feature/AB-2038-ident"],
  ]);
  const reviewRun = H.runs.find(([n]) => n === "space.new" || n === "tab.new");
  assert.ok(!("task" in reviewRun[1]));
  assert.equal(H.shared["patchbay.first"].at(-1).text, "Review");
  assert.equal(H.shared["patchbay.first"].at(-1).at, H.shared["patchbay.pending"].at(-1).at);
  assert.equal(H.shared["patchbay.pending"].at(-1).review, "gitlab:shop/svc!1236");
});

test("an idea's session: the idea id goes on the pending entry", async () => {
  resetHost({ appHome: dir, home: HOME, exec: git, spaces: [] }); timers = [];
  const ide = await openNew({ ...START, projectId: "patrons", idea: "i1" });
  assert.equal(ide.nsInput().idea, "i1");
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  assert.equal(H.shared["patchbay.pending"].at(-1).idea, "i1");
});

test("a prefill from outside is checked: an unknown project is none, a foreign repo is dropped, a branch that reads as a flag is emptied", async () => {
  resetHost({ appHome: dir, home: HOME, exec: git, spaces: [] }); timers = [];
  const bad = await openNew({ ...START, projectId: "nope", repo: "/etc", branch: "-rf" });
  assert.equal(bad.ns.projectId, null);
  assert.equal(bad.ns.prefill.repo, null);
  assert.equal(values(bad).branch, "");
});

test("an idea's Issue: once its session started, New session says so (patchbay.ideas.done) before it closes", async () => {
  await openNew({ name: "Issue: Cache", projectId: "patrons", where: "project", message: "File an issue", dropIdea: "i9" });
  assert.ok(state.clicks["pb-new-create"]);
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  assert.ok(H.runs.some(([n]) => n === "tab.new"));
  assert.equal(H.shared["patchbay.ideas.done"].id, "i9");
  assert.deepEqual(H.closed, ["ovN"]);
});

test("a session with no idea to drop says nothing to the ideas", async () => {
  resetHost({ appHome: dir, home: HOME, exec: git, spaces: [] }); timers = [];
  await openNew({ name: "Plain", projectId: "patrons", where: "project", message: "Hi" });
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  assert.equal(H.shared["patchbay.ideas.done"] ?? null, null);
});

const REVIEW_WITHOUT_BRANCH = { name: "Review !8: X", projectId: "patrons", where: "worktree", task: "", branch: null, message: "Review", repo: SVC,
  existing: true, review: "gitlab:shop/svc!8" };
const REVIEW_WORKTREE_AS_THE_WINDOW_SHOWS_IT = "~/.herdr/worktrees/patrons-SVC/feature/AB-8-x";

test("a review whose branch is not known: Create waits for a branch, and it is checked out, never made", async () => {
  const v = await openNew(REVIEW_WITHOUT_BRANCH);
  assert.ok(!state.clicks["pb-new-create"], "no branch: Create is off");
  assert.ok(state.texts.includes(t("en", "new.error.no-existing-branch")), "the footer says why");
  v.ns.inputs.branch.set_value("feature/AB-8-x"); redraw(v);
  assert.equal(v.nsInput().existing, true, "a typed branch of a review is still checked out as it is");
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  assert.ok(H.execs.some(([c, a]) => c === "git" && a.includes("fetch") && a.some((x) => x.includes("refs/heads/feature/AB-8-x"))));
  assert.ok(!H.execs.some(([c, a]) => c === "git" && a.includes("-b")), "no new branch");
});

test("a review's worktree at the path on another branch: said in the git line, nothing opens", async () => {
  const onOtherBranch = (cmd, args) => {
    if (cmd === "test") return { code: 0, stdout: "", stderr: "" };
    if (args?.includes("--abbrev-ref")) return { code: 0, stdout: "main\n", stderr: "" };
    return git(cmd, args);
  };
  resetHost({ appHome: dir, home: HOME, spaces: [], exec: onOtherBranch });
  timers = [];
  const w = await openNew({ ...REVIEW_WITHOUT_BRANCH, branch: "feature/AB-8-x" });
  state.clicks["pb-new-create"]({}, mkcx()); await settle(); redraw(w);
  assert.ok(!H.runs.some(([n]) => n === "tab.new"));
  assert.ok(state.texts.includes(`${t("en", "new.error.git")}\n${t("en", "new.error.wt-other-branch", { path: REVIEW_WORKTREE_AS_THE_WINDOW_SHOWS_IT })}`));
});

test("a review's worktree there on its branch but behind the author's (or diverged): said, nothing opens, nothing reset", async () => {
  const behind = (cmd, args) => {
    if (cmd === "test") return { code: 0, stdout: "", stderr: "" };
    if (args?.includes("symbolic-ref") && args.includes(`${HOME}/.herdr/worktrees/patrons-SVC/feature/AB-8-x`)) return { code: 0, stdout: "feature/AB-8-x\n", stderr: "" };
    if (args?.includes("--git-common-dir")) return { code: 0, stdout: `${SVC}/.git\n`, stderr: "" };
    if (args?.includes("merge")) return { code: 128, stdout: "", stderr: "fatal: Not possible to fast-forward, aborting." };
    return git(cmd, args);
  };
  resetHost({ appHome: dir, home: HOME, spaces: [], exec: behind });
  timers = [];
  const b = await openNew({ ...REVIEW_WITHOUT_BRANCH, branch: "feature/AB-8-x" });
  state.clicks["pb-new-create"]({}, mkcx()); await settle(); redraw(b);
  assert.ok(!H.runs.some(([n]) => n === "tab.new"));
  assert.ok(state.texts.includes(`${t("en", "new.error.git")}\n${t("en", "new.error.wt-behind", { path: REVIEW_WORKTREE_AS_THE_WINDOW_SHOWS_IT })}`));
  assert.ok(!H.execs.some(([c, a]) => c === "git" && a.includes("reset")), "never reset");
});

test("a review's local branch that has diverged from the author's: said with the branch, no worktree is made", async () => {
  const diverged = (cmd, args) => {
    if (args?.includes("merge-base")) return { code: 1, stdout: "", stderr: "" };
    if (args?.includes("rev-parse") && args.includes("--verify")) return { code: 0, stdout: "abc\n", stderr: "" };
    return git(cmd, args);
  };
  resetHost({ appHome: dir, home: HOME, spaces: [], exec: diverged });
  timers = [];
  const d = await openNew({ ...REVIEW_WITHOUT_BRANCH, branch: "feature/AB-8-x" });
  state.clicks["pb-new-create"]({}, mkcx()); await settle(); redraw(d);
  assert.ok(state.texts.includes(`${t("en", "new.error.git")}\n${t("en", "new.error.branch-diverged", { branch: "feature/AB-8-x" })}`));
  assert.ok(!H.execs.some(([c, a]) => c === "git" && a.includes("worktree")), "nothing made");
});

test("changing the place leaves the first message as it is", async () => {
  const v = await openNew({ ...START, projectId: "backend", where: "worktree", message: "https://x/AB-7" });
  state.clicks["pb-new-where-project"]({}, mkcx()); redraw(v);
  assert.equal(v.nsInput().firstMessage, "https://x/AB-7");
  state.clicks["pb-new-where-worktree"]({}, mkcx()); redraw(v);
  assert.equal(v.nsInput().firstMessage, "https://x/AB-7");
  state.clicks["pb-new-project"]({}, mkcx()); redraw(v);
  state.itemClicks["pb-new-plist"]("patrons", mkcx()); await settle(); redraw(v);
  assert.equal(v.nsInput().firstMessage, "https://x/AB-7");
});

test("with a prefill the focus is decided once the config is read: an unknown project is no project; a config that cannot be read focuses the name, as without a prefill", async () => {
  const made = InputState.new;
  const focused = [];
  InputState.new = (o) => { const st = made(o); const f = st.focus; st.focus = () => { focused.push(o?.placeholder); return f(); }; return st; };
  try {
    H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", prefill: { ...START, projectId: "nope" } };
    const v = new Patchbay();
    v.init({}, mkcx());
    assert.deepEqual(focused, [], "nothing is focused while the prefill waits for the config");
    await settle();
    assert.equal(v.ns.projectId, null);
    assert.equal(v.ns.focus, "project");
    assert.deepEqual(focused, [], "the name field is not focused");
    focused.length = 0;
    H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", prefill: { ...START, projectId: "patrons" } };
    const k = new Patchbay();
    k.init({}, mkcx());
    await settle();
    assert.equal(k.ns.focus, "name");
    assert.deepEqual(focused, [t("en", "new.name.ph")], "a known project: the name, once");
    focused.length = 0;
    const appHomeNoConfigPathCanBeMadeOf = Symbol("unreadable");
    H.appHome = appHomeNoConfigPathCanBeMadeOf;
    H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", prefill: { ...START } };
    const broken = new Patchbay();
    broken.init({}, mkcx());
    await settle();
    assert.equal(broken.ns.focus, "name", "the config cannot be read: the name field");
    assert.deepEqual(focused, [t("en", "new.name.ph")], "the config cannot be read: the name field, once");
  } finally { InputState.new = made; }
});

test("clicking Start on a card opens New session with the prefill and closes Tasks; the keys copy takes it once, fresh; an open New session is replaced, not toggled shut; estimate takes the world's last project; a request too late or junk opens nothing", async () => {
  H.props = { role: "tasks", lang: "en", dark: true, overlay: "ovT" };
  H.shared["patchbay.sessions"] = { boot: Date.now(), rows: [] };
  const w = new Patchbay();
  w.init({}, mkcx());
  await settle();
  reset(); w.render();
  state.clicks["pb-tasks-act-issue:AB-7"]({}, mkcx());
  const req = H.shared["patchbay.tasks.start"];
  assert.equal(req.card.id, "issue:AB-7"); assert.equal(req.action, "start");
  assert.deepEqual(H.closed, ["ovT"], "the Tasks window closes itself");
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: CONFIG, store: { records: {} }, newId: null, tasksStartAt: 0 });
  k.tasksStartTick();
  assert.equal(H.opened.length, 1, "the keys copy takes the request");
  const o = H.opened[0];
  assert.equal(o.props.role, "new");
  assert.deepEqual(o.props.prefill, { name: "Loan limits", projectId: null, where: "project", task: "AB-7", branch: "feature/AB-7-loan-limits",
    message: o.props.prefill.message, repo: null, existing: false, review: null });
  assert.equal(o.props.prefill.message, "https://jira.x/browse/AB-7");
  k.tasksStartTick();
  assert.equal(H.opened.length, 1, "one request, one window");
  H.shared["patchbay.tasks.start"] = { ...req, action: "estimate", at: req.at + 1 };
  k.tasksStartTick();
  assert.deepEqual(H.closed.at(-1), "ov1", "a New session already open is closed");
  assert.equal(H.opened.length, 2, "and replaced, not toggled shut");
  assert.match(H.opened[1].props.prefill.name, /^Estimate: /);
  k.store = { records: { s: { projectId: "patrons", shownAt: 5 } } };
  k.config = { ...CONFIG };
  H.shared["patchbay.tasks.start"] = { card: { ...req.card, worldId: "sh" }, action: "estimate", at: req.at + 2 };
  k.tasksStartTick();
  assert.equal(H.opened.at(-1).props.prefill.projectId, "patrons", "estimate takes the world's last project from the store");
  const n = H.opened.length;
  H.shared["patchbay.tasks.start"] = { ...req, at: Date.now() - 5000 };
  k.tasksStartTick();
  assert.equal(H.opened.length, n, "too late: made before the copy started");
  H.shared["patchbay.tasks.start"] = { card: "x", action: "start", at: Date.now() + 1 };
  k.tasksStartTick();
  assert.equal(H.opened.length, n, "a junk card");
  H.shared["patchbay.tasks.start"] = { card: req.card, action: "rm -rf", at: Date.now() + 2 };
  k.tasksStartTick();
  assert.equal(H.opened.length, n, "a junk action");
});

test("the Task field, once typing has paused LOOKUP_PAUSE_MS on a tracker key with no name typed, fills only the empty name and branch, from tasks.json else one request, and only with the latest answer for the task and project still typed", async () => {
  const v = await openNew(null);
  const type = (key, value) => { v.ns.inputs[key].set_value(value); v.ns.inputs[key].fire("change"); };
  const wait = async () => { if (v.ns.lookup) v.ns.lookup.at -= 10000; await tick(); };
  type("task", "AB-7");
  await tick();
  assert.equal(values(v).name, "", "not before the typing pauses");
  await wait();
  assert.equal(values(v).name, "Loan limits", "from tasks.json");
  assert.equal(values(v).branch, "feature/AB-7-loan-limits");
  assert.equal(fetched.length, 0, "no request: the snapshot had it");
  type("task", ""); type("name", "Mine"); type("branch", ""); type("task", "AB-7");
  await wait();
  assert.equal(values(v).name, "Mine", "a typed name stays");
  assert.equal(values(v).branch, "", "with a name typed nothing is looked up");
  type("name", ""); type("branch", "own/branch"); type("task", ""); type("task", "AB-7");
  await wait();
  assert.equal(values(v).name, "Loan limits");
  assert.equal(values(v).branch, "own/branch", "a typed branch stays");
  type("name", ""); type("branch", "");
  H.exec = (cmd, args) => (cmd === "security" ? { code: 0, stdout: "tok-secret\n", stderr: "" } : git(cmd, args));
  type("task", "AB-9");
  await wait();
  assert.equal(fetched.length, 1, "not in the snapshot: one request");
  assert.equal(fetched[0][0], "https://jira.x/rest/api/2/issue/AB-9?fields=summary,priority", "to Jira");
  assert.equal(fetched[0][1].headers.Authorization, "Bearer tok-secret", "with the token");
  assert.equal(values(v).name, "", "an error: nothing visible changes");
  globalThis.fetch = async (url) => { fetched.push([url]); return { status: 200, ok: true, text: async () => "", json: async () => ({ key: "AB-10", fields: { summary: "Ten things" } }) }; };
  type("task", "AB-10");
  await wait();
  assert.equal(values(v).name, "Ten things");
  assert.equal(values(v).branch, "feature/AB-10-ten-things");
  type("name", ""); type("branch", "");
  let release;
  globalThis.fetch = (url) => { fetched.push([url]); return new Promise((r) => { release = () => r({ status: 200, ok: true, text: async () => "", json: async () => ({ fields: { summary: "Late" } }) }); }); };
  type("task", "AB-11");
  if (v.ns.lookup) v.ns.lookup.at -= 10000;
  for (const f of timers) f(mkcx());
  await until(() => release, "AB-11 was asked for");
  type("task", "something else");
  release?.(); await settle();
  assert.equal(values(v).name, "", "AB-11's late answer is not used");
  type("name", ""); type("branch", "");
  const waiting = [];
  globalThis.fetch = (url) => { fetched.push([url]); return new Promise((r) => waiting.push((title) => r({ status: 200, ok: true, text: async () => "",
    json: async () => ({ fields: { summary: title } }) }))); };
  const ask12 = async (n) => {
    type("task", "AB-12"); v.ns.lookup.at -= 10000; for (const f of timers) f(mkcx());
    await until(() => waiting.length >= n, `AB-12's request ${n} is out`);
  };
  await ask12(1);
  await ask12(2);
  assert.equal(waiting.length, 2, "two requests out");
  waiting[0]("First");
  await turnsWithoutAwaitingTheRequestStillOut();
  assert.equal(values(v).name, "", "two lookups of the same task overlap: the older answer is dropped");
  waiting[1]("Second"); await settle();
  assert.equal(values(v).name, "Second", "two lookups of the same task overlap: the latest answer counts");
  type("name", ""); type("branch", ""); waiting.length = 0;
  await ask12(1);
  v.ns.projectId = "backend";
  waiting[0]("Third"); await settle();
  assert.equal(values(v).name, "", "an answer for another project is dropped: the project changed meanwhile");
  v.ns.projectId = null;
  v.ns.projectId = "backend";
  type("name", ""); type("branch", ""); type("task", "#553");
  await wait();
  assert.equal(values(v).name, "CSV export", "GitHub #N in a GitHub project: from the snapshot by the project's remote");
  assert.equal(values(v).branch, "553-csv-export");
  assert.ok(!JSON.stringify(H.shared).includes("tok-secret"));
});

test("no first message: nothing waits", async () => {
  await openNew({ ...START, projectId: "patrons", message: "" });
  state.clicks["pb-new-create"]({}, mkcx()); await settle();
  assert.ok(!("task" in H.runs.find(([n]) => n === "tab.new")[1]));
  assert.equal(H.shared["patchbay.first"], undefined);
});

test("New session's footer buttons are ui/controls.js buttons: no wrap, and an enabled one dims under the pointer", async () => {
  await openNew();
  const from = state.calls.findIndex((x) => x[0] === "id" && x[1] === "pb-new-cancel");
  const next = state.calls.findIndex((x, i) => i > from && x[0] === "id");
  const own = state.calls.slice(from, next === -1 ? undefined : next).map((x) => x[0]);
  assert.ok(own.includes("whitespace_nowrap"), "the label does not wrap");
  assert.ok(own.includes("hover"), "Cancel (enabled) has the hover");
});
