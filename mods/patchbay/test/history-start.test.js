import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { TASKS_SIZE, LATE } = await import("../roles/shared.js");

const NOW = Date.UTC(2026, 10, 16, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const REQ = "patchbay.history.request", CLOSED = "patchbay.history.closed";
const CONFIG = { language: "ru", theme: "dark", density: "compact", worlds: [] };
const made = () => Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: CONFIG, keysStart: NOW - 5,
  historyId: null, historyReqAt: 0 });

beforeEach(() => resetHost());

test("the history command opens the window; a second press closes it", () => {
  const v = made();
  v.openHistory(null, null);
  assert.equal(H.opened.length, 1);
  const spec = H.opened[0];
  assert.deepEqual({ ...spec, props: undefined }, { mod: "patchbay", kind: "dialog", modal: false, frame: "none", ...TASKS_SIZE, props: undefined });
  assert.deepEqual(spec.props, { role: "history", lang: "ru", dark: true, density: "compact", boot: NOW - 5 });
  assert.equal(v.historyId, "ov1");
  v.openHistory(null, null);
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(v.historyId, null);
  assert.equal(H.opened.length, 1);
});

test("a window closed by itself is not closed again: the next press opens a new one", () => {
  const v = made();
  v.openHistory(null, null);
  H.shared[CLOSED] = { id: "ov1" };
  v.openHistory(null, null);
  assert.deepEqual(H.closed, []);
  assert.equal(H.opened.length, 2);
});

test("a fresh request opens the window with its query and project; one already seen is not acted on twice", () => {
  const v = made();
  H.shared[REQ] = { at: NOW, query: "  сетка  ", projectId: "p" };
  v.historyRequestTick();
  assert.deepEqual(H.opened.map((o) => [o.props.query, o.props.projectId]), [["сетка", "p"]]);
  v.historyRequestTick();
  assert.equal(H.opened.length, 1);
});

test("a request without a query opens the window without one; while it is open such a request leaves it as it is", () => {
  const v = made();
  H.shared[REQ] = { at: NOW };
  v.historyRequestTick();
  assert.deepEqual(H.opened[0].props, { role: "history", lang: "ru", dark: true, density: "compact", boot: NOW - 5 });
  H.shared[REQ] = { at: NOW + 1 };
  v.historyRequestTick();
  assert.deepEqual([H.opened.length, H.closed], [1, []]);
});

test("the panel column's and the ⌘K door's requests carry no project: the window opens with the focused project's id", () => {
  const v = made();
  v.focusedProjectId = () => "shop";
  H.shared[REQ] = { at: NOW };
  v.historyRequestTick();
  H.shared[CLOSED] = { id: "ov1" };
  H.shared[REQ] = { at: NOW + 1, query: "beta" };
  v.historyRequestTick();
  assert.deepEqual(H.opened.map((o) => [o.props.query ?? null, o.props.projectId]), [[null, "shop"], ["beta", "shop"]]);
});

test("a request's own project wins over the focused one; while open, a request with only the focused project leaves the window as it is", () => {
  const v = made();
  v.focusedProjectId = () => "shop";
  H.shared[REQ] = { at: NOW, projectId: "own" };
  v.historyRequestTick();
  assert.equal(H.opened[0].props.projectId, "own");
  H.shared[REQ] = { at: NOW + 1 };
  v.historyRequestTick();
  assert.deepEqual([H.opened.length, H.closed], [1, []]);
});

test("a request with a query while the window is open reopens it with that query", () => {
  const v = made();
  v.openHistory(null, null);
  H.shared[REQ] = { at: NOW + 1, query: "лимиты" };
  v.historyRequestTick();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.deepEqual(H.opened.map((o) => o.props.query ?? null), [null, "лимиты"]);
  assert.equal(v.historyId, "ov2");
});

test("a request older than LATE is ignored", () => {
  const v = made();
  H.shared[REQ] = { at: NOW - LATE - 1, query: "x" };
  v.historyRequestTick();
  assert.deepEqual(H.opened, []);
  assert.equal(v.historyReqAt, NOW - LATE - 1);
});

test("an empty or non-text query and project are left out of the window's props", () => {
  const v = made();
  H.shared[REQ] = { at: NOW, query: "   ", projectId: 7 };
  v.historyRequestTick();
  assert.equal("query" in H.opened[0].props, false);
  assert.equal("projectId" in H.opened[0].props, false);
});

test("the keys copy checks for a history request every command tick", () => {
  const every = [];
  const cx = { timer: { every(ms, f) { every.push([ms, f]); return { cancel() {} }; }, after() { return { cancel() {} }; } },
    spawn() {}, bind_keys() {}, focus_handle: () => ({ focus() {} }), notify() {}, sleep: () => new Promise(() => {}) };
  const v = made();
  v.initKeys(cx);
  v.config = CONFIG;
  H.shared[REQ] = { at: NOW + 10, query: "q" };
  for (const [, f] of every) f(cx);
  assert.deepEqual(H.opened.filter((o) => o.props.role === "history").map((o) => o.props.query), ["q"]);
});

const START = "patchbay.history.start", PENDING = "patchbay.pending";
const { parseConfig } = await import("../lib/config.js");
const { t } = await import("../lib/i18n.js");
const RESUME_CONFIG = parseConfig(JSON.stringify({ language: "en", defaultAgent: "claude",
  chat: { defaultModel: "opus" },
  worlds: [{ id: "w", name: "W", hue: 200, projects: [{ id: "shop", name: "shop", type: "code-work", folder: "/Users/a/p" }] }] }), "/Users/a");
const FOLDERS = new Set(["/Users/a/p", "/Users/a/loose", "relative/p"]);
const PROGRAMS = [{ key: "claude", name: "Claude Code", run: ["claude"] }, { key: "codex", name: "Codex", run: ["codex"] }];
const resumer = () => Object.assign(Object.create(Patchbay.prototype), { role: "keys", config: RESUME_CONFIG, historyStartAt: 0 });
const startCx = () => { const cx = { spawned: [], spawn: (f) => { const p = f(cx); cx.spawned.push(p); return p; }, notify() {} }; return cx; };
const started = async (v, cx = startCx()) => { v.historyStartTick(cx); await Promise.all(cx.spawned); return cx; };
const ask = (over = {}) => {
  H.shared[START] = { at: NOW, kind: "resume", agent: "claude", id: "ID-1", cwd: "/Users/a/p",
    name: "Лимиты", task: "AB-7", projectId: "shop", ...over };
};
const resumeHost = () => {
  H.programs = PROGRAMS;
  H.exec = (command, args) => ({ code: command === "test" && FOLDERS.has(args[1]) ? 0 : 1, stdout: "", stderr: "" });
  H.spaces = [{ id: "s-shop", name: "shop", tabs: [] }, { id: "s-focus", name: "other", tabs: [] }];
  H.focused = { space: "s-focus" };
};
const tabRuns = () => H.runs.filter(([name]) => name === "tab.new" || name === "space.new");

test("a resume request opens a tab in the conversation's folder with the agent's resume command", async () => {
  resumeHost();
  ask();
  await started(resumer());
  const [ran] = tabRuns();
  assert.equal(ran[1].folder, "/Users/a/p");
  assert.deepEqual(ran[1].argv, ["claude", "--model", "opus", "--resume", "ID-1"]);
  assert.deepEqual(ran[1].argv.slice(-2), ["--resume", "ID-1"]);
});

test("the tab goes to the project's space; a conversation of no project goes to the focused space", async () => {
  resumeHost();
  ask();
  await started(resumer());
  ask({ at: NOW + 1, cwd: "/Users/a/loose", projectId: null });
  const v = resumer();
  v.historyStartAt = NOW;
  await started(v);
  assert.deepEqual(tabRuns().map(([name, args]) => [name, args.space, args.folder]),
    [["tab.new", "s-shop", "/Users/a/p"], ["tab.new", "s-focus", "/Users/a/loose"]]);
});

test("the pending entry carries the name, the task and the project, so a conversation Patchbay never saw gets its title", async () => {
  resumeHost();
  ask();
  await started(resumer());
  const [entry] = H.shared[PENDING];
  assert.deepEqual({ cwd: entry.cwd, name: entry.name, task: entry.task, projectId: entry.projectId },
    { cwd: "/Users/a/p", name: "Лимиты", task: "AB-7", projectId: "shop" });
  assert.equal(tabRuns()[0][1].name, "Лимиты");
});

test("a Codex request runs `codex resume <id>`", async () => {
  resumeHost();
  ask({ agent: "codex", id: "019a-codex" });
  await started(resumer());
  assert.deepEqual(tabRuns()[0][1].argv, ["codex", "resume", "019a-codex"]);
});

test("the folder vanished between the click and the launch: nothing is run, the owner is told", async () => {
  resumeHost();
  ask({ cwd: "/Users/a/gone" });
  await started(resumer());
  assert.deepEqual([tabRuns(), H.shared[PENDING] ?? null], [[], null]);
  assert.deepEqual(H.notified.map((n) => n.title), [t("en", "history.noFolder")]);
});

test("the agent is not installed: nothing is run, the owner is told", async () => {
  resumeHost();
  H.programs = [{ key: "claude", run: ["claude"] }, { key: "codex", run: ["codex"], installed: false }];
  ask({ agent: "codex" });
  await started(resumer());
  assert.deepEqual([tabRuns(), H.shared[PENDING] ?? null], [[], null]);
  assert.deepEqual(H.notified.map((n) => n.title), [t("en", "newnow.noAgent", { agent: "Codex" })]);
});

test("an id that is not a session id (a flag, a terminal's stand-in) never reaches the agent's command line", async () => {
  resumeHost();
  ask({ id: "--dangerously-skip-permissions" });
  await started(resumer());
  ask({ at: NOW + 1, id: "t-abc-1" });
  const v = resumer();
  v.historyStartAt = NOW;
  await started(v);
  assert.deepEqual([tabRuns(), H.shared[PENDING] ?? null, H.notified], [[], null, []]);
});

test("the same request is acted on once, even when the next tick comes before the first launch is done", async () => {
  resumeHost();
  ask();
  const v = resumer(), cx = startCx();
  v.historyStartTick(cx);
  v.historyStartTick(cx);
  await Promise.all(cx.spawned);
  await started(v);
  assert.equal(tabRuns().length, 1);
});

test("a resume request older than LATE is ignored", async () => {
  resumeHost();
  ask({ at: NOW - LATE - 1 });
  const v = resumer();
  await started(v);
  assert.deepEqual(tabRuns(), []);
  assert.equal(v.historyStartAt, NOW - LATE - 1);
});

test("a worktree request opens the new-session window on the project, worktree chosen, name and task filled, agent fixed", async () => {
  resumeHost();
  ask({ kind: "worktree" });
  await started(resumer());
  assert.deepEqual([tabRuns(), H.shared[PENDING] ?? null, H.notified], [[], null, []]);
  const news = H.opened.filter((o) => o.props.role === "new");
  assert.equal(news.length, 1);
  assert.equal(news[0].props.projectId, "shop");
  assert.deepEqual(news[0].props.prefill, { projectId: "shop", where: "worktree", name: "Лимиты", task: "AB-7", branch: "feature/AB-7",
    repo: "/Users/a/p", agent: "claude", resume: { agent: "claude", id: "ID-1" } });
});

test("a worktree request of a conversation of no project opens the window with no project chosen", async () => {
  resumeHost();
  ask({ kind: "worktree", agent: "codex", id: "019a-codex", projectId: null, name: null, task: null });
  await started(resumer());
  const [opened] = H.opened;
  assert.equal(opened.props.projectId, null);
  assert.deepEqual(opened.props.prefill, { projectId: null, where: "worktree", name: null, task: null, branch: "history-019a-cod",
    repo: null, agent: "codex", resume: { agent: "codex", id: "019a-codex" } });
});

const TWO_REPOS = parseConfig(JSON.stringify({ language: "en", defaultAgent: "claude", worlds: [{ id: "w", name: "W", hue: 200, projects: [
  { id: "shop", name: "shop", type: "code-work", folder: "/Users/a/p", repos: ["/Users/a/p/api", "/Users/a/p-web"], worktreeRoots: ["/Users/a/wt"] }] }] }), "/Users/a");

test("a worktree request of a project with several repos cuts the worktree from the repo that holds the conversation's folder", async () => {
  resumeHost();
  const repoFor = async (cwd, at) => {
    ask({ at, kind: "worktree", cwd });
    const v = Object.assign(resumer(), { config: TWO_REPOS, historyStartAt: at - 1 });
    await started(v);
    return H.opened.at(-1).props.prefill.repo;
  };
  assert.equal(await repoFor("/Users/a/p-web/src", NOW), "/Users/a/p-web");
  assert.equal(await repoFor("/Users/a/p/api/lib", NOW + 1), "/Users/a/p/api", "the deepest repo wins over the project folder");
  assert.equal(await repoFor("/Users/a/p/docs", NOW + 2), "/Users/a/p");
  assert.equal(await repoFor("/Users/a/wt/feature-x", NOW + 3), null, "a worktree's folder names no repo: the window's default");
});

test("a worktree request whose id is not a session id opens no window", async () => {
  resumeHost();
  ask({ kind: "worktree", id: "--dangerously-skip-permissions" });
  await started(resumer());
  assert.deepEqual([H.opened, H.notified], [[], []]);
});

test("an agent key the history does not know is dropped silently, for either kind: no launch, no window, no warning that echoes it", async () => {
  resumeHost();
  ask({ agent: "rm -rf ~" });
  await started(resumer());
  ask({ at: NOW + 1, kind: "worktree", agent: "__proto__" });
  const v = resumer();
  v.historyStartAt = NOW;
  await started(v);
  assert.deepEqual([tabRuns(), H.opened, H.notified], [[], [], []]);
});

test("a name, task or project that is not a non-empty string is not taken from the shared request", async () => {
  resumeHost();
  ask({ name: { toString: () => "x" }, task: 7, projectId: ["shop"] });
  await started(resumer());
  const [entry] = H.shared[PENDING];
  assert.deepEqual([entry.name, entry.task, entry.projectId], [null, null, null]);
  assert.equal("name" in tabRuns()[0][1], false);
  ask({ at: NOW + 1, kind: "worktree", name: "   ", task: "", projectId: 5 });
  const v = resumer();
  v.historyStartAt = NOW;
  await started(v);
  const { prefill } = H.opened[0].props;
  assert.deepEqual([prefill.name, prefill.task, prefill.projectId], [null, null, null]);
});

test("a folder that is not an absolute path is treated as gone: nothing is run, the owner is told", async () => {
  resumeHost();
  ask({ cwd: "relative/p" });
  await started(resumer());
  assert.deepEqual([tabRuns(), H.shared[PENDING] ?? null], [[], null]);
  assert.deepEqual(H.notified.map((n) => n.title), [t("en", "history.noFolder")]);
});

test("a History request (the panel column's History button) with the window open keeps it open, as a Tasks request does", () => {
  const v = made();
  v.openHistory(null, null);
  H.shared[REQ] = { at: NOW + 1 };
  v.historyRequestTick();
  assert.deepEqual([H.opened.length, H.closed, v.historyId], [1, [], "ov1"]);
});

test("the keys copy checks for a history start every command tick", async () => {
  const every = [];
  const cx = { timer: { every(ms, f) { every.push([ms, f]); return { cancel() {} }; }, after() { return { cancel() {} }; } },
    spawned: [], spawn(f) { if (cx.ticking) cx.spawned.push(f(cx)); }, bind_keys() {}, focus_handle: () => ({ focus() {} }), notify() {},
    sleep: () => new Promise(() => {}) };
  const v = resumer();
  v.initKeys(cx);
  v.config = RESUME_CONFIG;
  resumeHost();
  ask({ at: NOW + 10 });
  cx.ticking = true;
  for (const [, f] of every) f(cx);
  await Promise.all(cx.spawned);
  assert.equal(tabRuns().length, 1);
});

test("a request from Search everywhere carries the conversation's id: the window opens with it to pick, and an open window is opened again at it", () => {
  const v = made();
  H.shared[REQ] = { at: NOW, query: "сетка", id: "c-7" };
  v.historyRequestTick();
  assert.equal(H.opened[0].props.pick, "c-7");
  H.shared[REQ] = { at: NOW + 1, id: "c-8" };
  v.historyRequestTick();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.opened[1].props.pick, "c-8");
  H.shared[CLOSED] = { id: "ov2" };
  H.shared[REQ] = { at: NOW + 2 };
  v.historyRequestTick();
  assert.equal("pick" in H.opened[2].props, false);
});
