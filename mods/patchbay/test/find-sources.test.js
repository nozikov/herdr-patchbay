import "./stubs/hooks.mjs";
import { registerHooks } from "node:module";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost, reset } from "./stubs/ui.mjs";
import { fake, resetFake } from "./history-io-fake.mjs";
import { until } from "./until.mjs";

const FAKE_IO = new URL("./history-io-fake.mjs", import.meta.url).href;
const FAKED_IO = new Set(["./io/history.js", "./io/history-search.js"]);
registerHooks({
  resolve(spec, ctx, next) {
    if (FAKED_IO.has(spec) && ctx.parentURL?.endsWith("/patchbay/io.js")) return { url: FAKE_IO, shortCircuit: true };
    return next(spec, ctx);
  },
});

const { default: Patchbay } = await import("../main.js");
const { FILES_OPEN, HISTORY_REQ, TASKS_REQ, IDEAS_REQ, TASKS_STATE, TASKS_REFRESH, FIND_MEMORY, FIND_FLIP, FIND_SHOW, HISTORY_TYPING_MS, CMD_TICK } =
  await import("../roles/shared.js");
const { MAX_FILE_ROWS } = await import("../lib/find-files.js");
const { forgetFileLists } = await import("../io/find-files.js");
const { t } = await import("../lib/i18n.js");

const dir = mkdtempSync(join(tmpdir(), "pb-find-sources-"));
const data = join(dir, "data", "patchbay");
after(() => rmSync(dir, { recursive: true }));
const NOW = Date.now();
const MIN = 60000;
const ID = (n) => `0b6c2f5e-1a2b-4c3d-8e9f-${String(n).padStart(12, "0")}`;
const CONFIG = { language: "ru", worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [
  { id: "patrons", name: "patrons", type: "code-work", folder: "/w/patrons" }] }],
  trackers: { jira: { url: "https://jira.x" } } };
const SCOPE = { projectId: "patrons", name: "patrons", hue: 305, folders: [{ dir: "/w/patrons", label: "patrons" }, { dir: "/w/fines", label: "fines" }] };
const issue = (o) => ({ source: "jira", title: "Task", status: "In Progress", type: "Task", updatedAt: NOW - MIN, url: "https://jira.x/i", ...o });
const SNAP = { version: 1, at: NOW - MIN, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW - MIN } },
  issues: [issue({ key: "AB-2040", title: "Dalford prints posters" }), issue({ key: "AB-2028", title: "Book loan limits", status: "Ready to Dev" })],
  mrs: [], remotes: { at: NOW, map: {}, key: "" }, seen: { at: NOW, mrs: {}, issues: [] } };
const IDEAS = { version: 1, ideas: [{ id: "i1", title: "Density per project", body: "not for the whole app", projectId: "patrons", at: NOW - MIN },
  { id: "i2", title: "Limits in the status line", body: "", projectId: null, at: NOW - 2 * MIN }] };
const PANEL = { id: "root", children: [{ id: "main" }, { id: "panel", hidden: true, children: [
  { id: "panel-body", type: "stack", active: "changes", children: [{ id: "files" }, { id: "changes" }] }] }] };

const conv = (n, over = {}) => ({ id: ID(n), agent: "claude", path: `/h/.claude/projects/-w/${ID(n)}.jsonl`, at: NOW - n * MIN,
  cwd: "/w/patrons", branch: null, title: `talk ${n}`, sidechain: false,
  first: { who: "you", at: NOW - n * MIN, text: `first ${n}` }, last: [{ who: "agent", at: NOW - n * MIN, text: `reply ${n}` }], ...over });
const result = (convs) => ({ convs, hits: new Map(), counts: new Map(), inFiles: new Set(convs.map((c) => c.path)) });

const LISTS = {
  "/w/patrons": { tracked: ["src/main/java/LoanController.java", "README.md"], others: ["notes.txt"], ignored: ["build/Loan.class"] },
  "/w/fines": { tracked: ["src/FinesController.java"], others: [], ignored: [] },
};
const gitList = (args) => {
  const lists = LISTS[args[1]];
  if (!lists) return { code: 128, stdout: "", stderr: "" };
  if (args.includes("--ignored")) return { code: 0, stdout: lists.ignored.join("\0") };
  if (args.includes("--others")) return { code: 0, stdout: lists.others.join("\0") };
  return { code: 0, stdout: lists.tracked.join("\0") };
};
const gitCalls = () => H.execs.filter(([c, a]) => c === "git" && a.includes("ls-files"));

let afters = [];
let ticks = [];
const mkcx = () => ({
  spawn: (f) => f(mkcx()),
  timer: { every(ms, f) { ticks.push([ms, f]); }, after(ms, f) { afters.push([ms, f]); } },
  focus_handle: () => ({ focus() {}, release() {} }), bind_keys() {}, notify() {}, stop_propagation() {},
});
async function settle() {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
}
async function runAfters(ms) {
  const due = afters.filter(([at]) => at === ms);
  afters = afters.filter(([at]) => at !== ms);
  for (const [, f] of due) f(mkcx());
  await settle();
}
async function tick() {
  for (const [ms, f] of ticks) if (ms === CMD_TICK) f(mkcx());
  await settle();
}

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "config.json"), JSON.stringify(CONFIG));
  writeFileSync(join(data, "tasks.json"), JSON.stringify(SNAP));
  writeFileSync(join(data, "ideas.json"), JSON.stringify(IDEAS));
  resetHost({ appHome: dir, home: "/h", tree: PANEL, exec: (c, a) => (c === "git" ? gitList(a) : { code: 1, stdout: "" }) });
  H.shared[TASKS_STATE] = { boot: NOW, at: NOW - MIN, busy: false, sources: {}, badge: 0 };
  resetFake();
  forgetFileLists();
  afters = [];
  ticks = [];
});

async function open(over = {}) {
  H.props = { role: "find", rows: [], scope: SCOPE, sessionId: "s1", lang: "ru", dark: true, overlay: "ovF", boot: NOW, ...over };
  const v = new Patchbay();
  v.init({}, mkcx());
  const history = ["all", "history"].includes(v.fd.tab);
  await until(() => v.fd.gen >= 2 && (!history || v.fd.hist), "the window read its config, tasks, ideas and, on «Всё» or «История», the history context");
  await settle();
  return v;
}
async function type(v, text) {
  v.fd.input.set_value(text);
  v.fd.input.fire("change", mkcx());
  await settle();
}
const shown = (v) => { reset(); v.render(); return v.findItems(); };
const titles = (v) => shown(v).map((r) => r.title);

test("«Файлы» lists the scope's files once; «loacon» finds LoanController.java with its folder and full path", async () => {
  const v = await open({ tab: "files" });
  await type(v, "loacon");
  const rows = shown(v);
  assert.deepEqual(rows.map((r) => r.title), ["LoanController.java"]);
  assert.deepEqual([rows[0].kind, rows[0].dir, rows[0].meta, rows[0].hue, rows[0].path],
    ["files", "src/main/java", "patrons", 305, "/w/patrons/src/main/java/LoanController.java"]);
  await type(v, "finescon");
  assert.deepEqual(titles(v), ["FinesController.java"]);
  assert.deepEqual(gitCalls().map(([, a]) => a), [["-C", "/w/patrons", "ls-files", "-z"], ["-C", "/w/fines", "ls-files", "-z"]]);
});

test("«Вне git» on re-reads the folders once and adds the untracked and ignored files; off and on again reads nothing", async () => {
  const v = await open({ tab: "files" });
  await type(v, "loan");
  assert.deepEqual(titles(v), ["LoanController.java"]);
  v.findWide(true, mkcx());
  await settle();
  assert.deepEqual(titles(v), ["Loan.class", "LoanController.java"], "both start with the text, the shorter name first");
  assert.equal(shown(v)[0].outside, true);
  const reads = gitCalls().length;
  assert.equal(reads, 2 + 3 * 2);
  v.findWide(false, mkcx());
  await settle();
  assert.deepEqual(titles(v), ["LoanController.java"]);
  v.findWide(true, mkcx());
  await settle();
  assert.equal(gitCalls().length, reads);
});

test("«Вне git» remembered from the last window reads wide at once, and only once", async () => {
  H.shared[FIND_MEMORY] = { tab: "files", wide: true };
  const v = await open();
  assert.equal(gitCalls().length, 3 * 2);
  await type(v, "notes");
  assert.deepEqual(titles(v), ["notes.txt"]);
  v.findWide(false, mkcx());
  v.findWide(true, mkcx());
  await settle();
  assert.equal(gitCalls().length, 3 * 2);
});

test("no scope: no git call, «Файлы» says to open a project session and «Всё» has no files", async () => {
  const v = await open({ scope: null, tab: "files" });
  assert.equal(gitCalls().length, 0);
  assert.equal(v.findEmpty(), t("ru", "find.noProject"));
  v.findTab("all", mkcx());
  await type(v, "loacon");
  assert.ok(shown(v).every((r) => r.kind !== "files"));
});

test("the rows shown are capped after matching, the whole list stays in memory", async () => {
  LISTS["/w/many"] = { tracked: Array.from({ length: MAX_FILE_ROWS + 50 }, (_, i) => `f/Item${i}.js`), others: [], ignored: [] };
  const v = await open({ tab: "files", scope: { ...SCOPE, folders: [{ dir: "/w/many", label: "many" }] } });
  assert.equal(v.fd.byKind.files.length, MAX_FILE_ROWS + 50);
  assert.equal(shown(v).length, MAX_FILE_ROWS);
  await type(v, "item249");
  assert.deepEqual(titles(v), ["Item249.js"]);
  delete LISTS["/w/many"];
});

test("Enter on a file selects Files in the panel and asks it for the full path with the focused session, then closes", async () => {
  const v = await open({ tab: "files" });
  await type(v, "loacon");
  v.fd.input.fire("submit", mkcx());
  const req = H.shared[FILES_OPEN];
  assert.deepEqual({ path: req.path, sessionId: req.sessionId }, { path: "/w/patrons/src/main/java/LoanController.java", sessionId: "s1" });
  assert.equal(typeof req.at, "number");
  assert.deepEqual(H.runs, [["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }], ["patchbay-files.take-open", undefined]]);
  assert.deepEqual(H.closed, ["ovF"]);
});

test("Enter on a file with no Files panel in the layout says so in the footer and the window stays", async () => {
  H.tree = { id: "root", children: [{ id: "main" }] };
  const v = await open({ tab: "files" });
  await type(v, "loacon");
  v.fd.input.fire("submit", mkcx());
  assert.equal(H.shared[FILES_OPEN] ?? null, null);
  assert.deepEqual(H.closed, []);
  assert.equal(v.fd.note, t("ru", "settings.nopanel"));
  await type(v, "dalco");
  assert.equal(v.fd.note, null);
});

test("history: recent conversations at once; typing waits for a pause; one scan at a time, a stale answer is dropped and the newest runs next", async () => {
  fake.recent = async () => result([conv(1), conv(2)]);
  const answers = {};
  fake.search = (words) => new Promise((resolve) => { answers[words.join(" ")] = resolve; });
  const v = await open({ tab: "history" });
  assert.deepEqual(titles(v), ["talk 1", "talk 2"]);
  await type(v, "alpha");
  assert.equal(fake.calls.filter((c) => c[0] === "search").length, 0, "nothing searched before the pause");
  await runAfters(HISTORY_TYPING_MS);
  await type(v, "beta");
  await runAfters(HISTORY_TYPING_MS);
  await type(v, "gamma");
  await runAfters(HISTORY_TYPING_MS);
  const searched = () => fake.calls.filter((c) => c[0] === "search").map((c) => c[1].join(" "));
  assert.deepEqual(searched(), ["alpha"], "the later pauses wait for the running scan");
  const alphaAsk = fake.calls.find((c) => c[0] === "search" && c[1][0] === "alpha");
  assert.equal(alphaAsk[2].stale(), true);
  answers.alpha(result([conv(4, { title: "alpha talk" })]));
  await settle();
  assert.deepEqual(searched(), ["alpha", "gamma"], "only the newest pending query runs");
  assert.deepEqual(titles(v), [], "the stale alpha answer never shows");
  answers.gamma(result([conv(5, { title: "gamma talk" })]));
  await settle();
  assert.deepEqual(titles(v), ["gamma talk"]);
});

test("switching tabs does not restart a history scan already running for the same text", async () => {
  fake.search = () => new Promise(() => {});
  const v = await open({ tab: "history" });
  await type(v, "retry");
  await runAfters(HISTORY_TYPING_MS);
  v.findTab("all", mkcx());
  v.findTab("sessions", mkcx());
  v.findTab("history", mkcx());
  await settle();
  assert.equal(fake.calls.filter((c) => c[0] === "search").length, 1);
});

test("a conversation found by its log text shows though its title lacks the word; Enter asks History for it", async () => {
  const hit = conv(3, { title: "something else" });
  fake.search = async () => ({ ...result([hit]), hits: new Map([[hit.path, { text: "the retry fails" }]]) });
  const v = await open({ tab: "history" });
  await type(v, "retry");
  await runAfters(HISTORY_TYPING_MS);
  const rows = shown(v);
  assert.deepEqual(rows.map((r) => [r.kind, r.title, r.meta]), [["history", "something else", rows[0].meta]]);
  assert.match(rows[0].meta, /patrons/);
  assert.notEqual(rows[0].id, ID(3), "a history row's id never collides with its live session's id");
  v.fd.input.fire("submit", mkcx());
  const req = H.shared[HISTORY_REQ];
  assert.deepEqual({ query: req.query, id: req.id }, { query: "retry", id: ID(3) });
  assert.deepEqual(H.closed, ["ovF"]);
});

test("history rows joining «Всё» keep the selected row", async () => {
  let answer;
  fake.search = () => new Promise((resolve) => { answer = resolve; });
  const v = await open({ rows: [{ id: "s1", name: "smalltalk", state: "idle", tab: "tb1", project: "patrons" }] });
  await type(v, "talk");
  await runAfters(HISTORY_TYPING_MS);
  assert.deepEqual(shown(v).map((r) => r.id), ["s1"]);
  answer(result([conv(6, { title: "talk" })]));
  await settle();
  const rows = shown(v);
  assert.equal(rows.length, 2);
  assert.equal(v.findCurrent().id, "s1");
});

const waiting = (from, n) => Array.from({ length: n }, (_, i) => ({ path: `/h/w/${from + i}.jsonl` }));
const paged = (convs, rest, words = []) => ({ ...result(convs), rest, words });
const convsFrom = (from, n, over = {}) => Array.from({ length: n }, (_, i) => conv(from + i, { title: `${over.title ?? "talk"} ${from + i}` }));
const mores = () => fake.calls.filter((c) => c[0] === "more");

test("history beyond the first page: stepping or scrolling near the end of the list reads the next page of found conversations", async () => {
  fake.search = async (words) => paged(convsFrom(1, 50, { title: "retry" }), waiting(500, 70), words);
  fake.more = async (held) => paged(convsFrom(100 + held.convs.length, Math.min(50, held.rest.length), { title: "retry" }),
    held.rest.slice(50), held.words);
  const v = await open({ tab: "history" });
  await type(v, "retry");
  await runAfters(HISTORY_TYPING_MS);
  assert.equal(shown(v).length, 50);
  const h = v.findHandlers();
  h.seen(20);
  h.wheel(mkcx());
  await settle();
  assert.equal(mores().length, 0, "far from the end reads nothing");
  h.seen(45);
  h.wheel(mkcx());
  await settle();
  assert.deepEqual([mores().length, shown(v).length], [1, 100]);
  assert.deepEqual(mores()[0][1].words, ["retry"]);
  for (let i = 0; i < 95; i++) v.findMove(1, mkcx());
  await settle();
  assert.deepEqual([mores().length, shown(v).length], [2, 120]);
  for (let i = 0; i < 30; i++) v.findMove(1, mkcx());
  await settle();
  assert.equal(mores().length, 2, "nothing waits any more");
});

test("a next page of an old query never lands after the text changed", async () => {
  let answer;
  fake.recent = async () => paged(convsFrom(1, 50), waiting(500, 70));
  fake.more = () => new Promise((resolve) => { answer = resolve; });
  const v = await open({ tab: "history" });
  v.findHandlers().seen(48);
  v.findHandlers().wheel(mkcx());
  await type(v, "zeta");
  answer(paged(convsFrom(300, 50), []));
  await settle();
  assert.ok(!shown(v).some((r) => r.title === "talk 300"));
});

test("tasks come from the board of tasks.json: matched on key and title; Enter asks the Tasks window for the card", async () => {
  const v = await open({ tab: "tasks" });
  assert.equal(H.shared[TASKS_REFRESH] ?? null, null, "a fresh board asks no refresh");
  assert.deepEqual(titles(v).sort(), ["Book loan limits", "Dalford prints posters"]);
  await type(v, "ab-2040");
  const rows = shown(v);
  assert.deepEqual(rows.map((r) => [r.kind, r.key, r.title]), [["tasks", "AB-2040", "Dalford prints posters"]]);
  v.fd.input.fire("submit", mkcx());
  assert.deepEqual({ card: H.shared[TASKS_REQ].card, key: H.shared[TASKS_REQ].key }, { card: "issue:AB-2040", key: "AB-2040" });
  assert.deepEqual(H.closed, ["ovF"]);
});

test("a missing task board asks TASKS_REFRESH once and fills in when the new state lands", async () => {
  delete H.shared[TASKS_STATE];
  writeFileSync(join(data, "tasks.json"), JSON.stringify({ ...SNAP, at: 0, issues: [] }));
  const v = await open({ tab: "tasks" });
  assert.equal(typeof H.shared[TASKS_REFRESH]?.at, "number");
  assert.deepEqual(titles(v), []);
  await tick();
  await tick();
  assert.equal(H.events.filter(([, k]) => k === TASKS_REFRESH).length, 1);
  writeFileSync(join(data, "tasks.json"), JSON.stringify(SNAP));
  H.shared[TASKS_STATE] = { boot: NOW, at: Date.now(), busy: false, sources: {}, badge: 0 };
  await tick();
  await until(() => titles(v).length === 2, "the new board state reads tasks.json again");
});

test("a board older than its refresh interval asks a refresh too", async () => {
  H.shared[TASKS_STATE] = { boot: NOW, at: NOW - 16 * MIN, busy: false, sources: {}, badge: 0 };
  await open({ tab: "tasks" });
  assert.equal(H.events.filter(([, k]) => k === TASKS_REFRESH).length, 1);
});

const refreshes = () => H.events.filter(([, k]) => k === TASKS_REFRESH).length;
const historyScans = () => fake.calls.filter((c) => c[0] === "recent" || c[0] === "search").length;

for (const tab of ["sessions", "settings"]) {
  test(`opening on «${tab}» reads no files, scans no history and asks no task refresh, even with an old board`, async () => {
    H.shared[TASKS_STATE] = { boot: NOW, at: NOW - 16 * MIN, busy: false, sources: {}, badge: 0 };
    const v = await open({ tab });
    await type(v, "dal");
    await runAfters(HISTORY_TYPING_MS);
    assert.deepEqual([gitCalls().length, historyScans(), refreshes(), v.fd.hist], [0, 0, 0, null]);
  });
}

test("an empty «Всё» reads no files and asks no refresh; the first typed letter reads the files once and asks the refresh", async () => {
  H.shared[TASKS_STATE] = { boot: NOW, at: NOW - 16 * MIN, busy: false, sources: {}, badge: 0 };
  const v = await open({ tab: "all" });
  assert.deepEqual([gitCalls().length, refreshes()], [0, 0]);
  await type(v, "l");
  await type(v, "lo");
  assert.deepEqual([gitCalls().length, refreshes()], [2, 1]);
  assert.ok(titles(v).includes("LoanController.java"));
});

test("history waits for the config, so the first recent rows already carry their project", async () => {
  const seen = [];
  let view = null;
  fake.recent = async () => { seen.push(Boolean(view?.config)); return result([conv(1)]); };
  H.props = { role: "find", rows: [], scope: SCOPE, sessionId: "s1", lang: "ru", dark: true, overlay: "ovF", boot: NOW, tab: "history" };
  view = new Patchbay();
  view.init({}, mkcx());
  await until(() => shown(view).length === 1, "the recent conversation shows");
  assert.deepEqual(seen, [true]);
  assert.match(shown(view)[0].meta, /patrons/);
});

test("«История» reads its context only when shown", async () => {
  const v = await open({ tab: "tasks" });
  assert.equal(v.fd.hist, null);
  v.findTab("history", mkcx());
  await until(() => v.fd.hist, "the history context is read on the tab");
  assert.equal(historyScans(), 1);
});

test("a second window within a minute reuses the file lists instead of running git again", async () => {
  await open({ tab: "files" });
  await open({ tab: "files" });
  assert.equal(gitCalls().length, 2);
});

test("a closed window starts no file read", async () => {
  const v = await open({ tab: "all" });
  v.close();
  await type(v, "dal");
  assert.equal(gitCalls().length, 0);
});

test("ideas come from ideas.json, matched on title and text; Enter asks the Ideas window for the idea", async () => {
  const v = await open({ tab: "ideas" });
  assert.deepEqual(titles(v), ["Density per project", "Limits in the status line"]);
  await type(v, "whole app");
  const rows = shown(v);
  assert.deepEqual(rows.map((r) => [r.kind, r.title, r.meta, r.hue]), [["ideas", "Density per project", "patrons", 305]]);
  v.fd.input.fire("submit", mkcx());
  assert.equal(H.shared[IDEAS_REQ].idea, "i1");
  assert.deepEqual(H.closed, ["ovF"]);
});

test("a closed window drops the results that arrive after it", async () => {
  let answer;
  fake.recent = () => new Promise((resolve) => { answer = resolve; });
  const v = await open({ tab: "history" });
  v.close();
  answer(result([conv(1)]));
  await settle();
  assert.deepEqual(v.fd.byKind.history, []);
});

test("the keys role's start (boot) long before the opening: old FIND_FLIP and FIND_SHOW do nothing, a fresh board asks no refresh", async () => {
  const boot = NOW - 3600000;
  H.shared[FIND_FLIP] = { at: NOW - 60000 };
  H.shared[FIND_SHOW] = { at: NOW - 60000, tab: "settings" };
  H.shared[TASKS_STATE] = { boot, at: NOW - MIN, busy: false, sources: {}, badge: 0 };
  const v = await open({ boot, openedAt: NOW, tab: "tasks" });
  await tick();
  assert.deepEqual([v.fd.wide, v.fd.tab], [false, "tasks"]);
  assert.equal(H.shared[TASKS_REFRESH] ?? null, null);
  assert.equal(titles(v).length, 2);
  H.shared[FIND_FLIP] = { at: NOW + 1 };
  await tick();
  assert.deepEqual([v.fd.wide, v.fd.tab], [false, "files"], "a fresh flip on a tab without the toggle switches to «Файлы»");
});
