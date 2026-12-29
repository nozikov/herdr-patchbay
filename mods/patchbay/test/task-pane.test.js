import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost, clickCx } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { paneFacts, CHECKS_SHOWN } from "../lib/task-detail.js";
import { epicSubject, cardSubject } from "../lib/task-subject.js";

const { taskPane } = await import("../ui/task-pane.js");
const { default: Patchbay } = await import("../main.js");

const tk = tokens(true);
const tr = (k, p) => t("en", k, p);
const NOW = Date.now();
const H1 = 3600000;
const check = (name, outcome) => ({ name, outcome });
const ghMr = (over = {}) => ({ source: "github", id: "github:o/r!21", iid: 21, repo: "o/r", title: "Fix (#8)", url: "https://github.com/o/r/pull/21",
  mine: true, draft: false, branch: "8-fix", author: "ann", updatedAt: NOW - H1, checks: [check("ci", "ok")], approval: { state: "none", have: null, need: null }, ...over });

test("paneFacts: a GitHub task gives PR, build, approval, depends on and waited on by, in that order", () => {
  const facts = paneFacts({ kind: "issue", mr: ghMr(), deps: [{ key: "#7", done: true }], waits: [{ key: "#9", done: false }] });
  assert.deepEqual(facts.map((f) => f.id), ["pr", "build", "approval", "deps", "waits"]);
  assert.deepEqual(facts[0].parts, ["PR #21", "8-fix"]);
  assert.deepEqual(facts[2].parts, [{ key: "task.approval.none" }]);
  assert.deepEqual(facts[3].keys, [{ key: "#7", done: true }]);
});

test("paneFacts: rows without data are left out; a Jira task and an MR have their own facts", () => {
  assert.deepEqual(paneFacts({ kind: "issue", mr: null, deps: [], waits: [] }), []);
  const jira = paneFacts({ kind: "jira", story: { key: "AB-6", title: "Story" }, person: { name: "", me: true },
    mr: ghMr({ source: "gitlab", iid: 4, checks: [], approval: { state: "none", have: 1, need: 2 } }) });
  assert.deepEqual(jira.map((f) => f.id), ["story", "person", "mr", "approval"]);
  assert.deepEqual(jira[1].parts, [{ key: "epic.you" }]);
  assert.deepEqual(jira[2].parts, ["MR !4", "8-fix"]);
  assert.equal(tr(jira[3].parts[0].key, jira[3].parts[0].params), "1 of 2");
  const mr = paneFacts({ kind: "mr", mr: ghMr({ approval: { state: "approved", have: 2, need: 2 } }) });
  assert.deepEqual(mr.map((f) => f.id), ["branch", "build", "approval", "author"]);
  assert.deepEqual(mr[2].parts, [{ key: "task.approval.approved" }]);
  assert.deepEqual(paneFacts(null), []);
});

test("paneFacts: more than six checks show failed and running first, then the count of the rest", () => {
  const checks = ["a", "b", "c", "d", "e"].map((n) => check(n, "ok")).concat([check("slow", "run"), check("lint", "fail"), check("f", "ok")]);
  const build = paneFacts({ kind: "mr", mr: ghMr({ checks }) }).find((f) => f.id === "build");
  assert.equal(build.checks.length, CHECKS_SHOWN);
  assert.deepEqual(build.checks.slice(0, 2).map((x) => x.name), ["lint", "slow"]);
  assert.equal(build.more, 2);
  assert.equal(paneFacts({ kind: "mr", mr: ghMr() }).find((f) => f.id === "build").more, 0);
});

test("epicSubject: deps and waits in short keys, the PR by its url, Jira story and person; a missing item gives null", () => {
  const items = [{ key: "o/x-back#7", repo: "o/x-back", done: true, deps: [] }, { key: "o/x-back#8", repo: "o/x-back", done: false, deps: [{ key: "o/x-back#7", done: false }, { key: "o/x-web#2", done: false }] },
    { key: "o/x-back#9", repo: "o/x-back", done: false, deps: [{ key: "o/x-back#8", done: false }] }, { key: "o/x-web#2", repo: "o/x-web", done: false, deps: [] }];
  const s = epicSubject({ source: "github", items }, "o/x-back#8", { mrs: [ghMr()], prUrl: ghMr().url });
  assert.equal(s.kind, "issue");
  assert.deepEqual(s.deps, [{ key: "#7", done: true }, { key: "web#2", done: false }]);
  assert.deepEqual(s.waits, [{ key: "#9", done: false }]);
  assert.equal(s.mr.id, "github:o/r!21");
  assert.equal(epicSubject({ source: "github", items }, "o/x-back#99"), null);
  const jira = epicSubject({ source: "jira", items: [{ key: "AB-6", title: "Story" }, { key: "AB-7", parent: "AB-6", assignee: { name: "Ann", me: false } }] }, "AB-7");
  assert.deepEqual([jira.kind, jira.story, jira.person], ["jira", { key: "AB-6", title: "Story" }, { name: "Ann", me: false }]);
});

test("cardSubject: an MR card by its row, an issue by its key with my MR; gone from the snapshot gives null", () => {
  const mine = ghMr({ source: "gitlab", id: "gl:3", title: "AB-55 mine" });
  const snap = { mrs: [mine], issues: [{ source: "jira", key: "AB-55", title: "Five", parent: "AB-4" }, { source: "jira", key: "AB-4", title: "Story" }] };
  assert.equal(cardSubject({ kind: "mr", id: "gl:3" }, snap).mr, mine);
  const issue = cardSubject({ kind: "issue", taskKey: "AB-55" }, snap);
  assert.deepEqual([issue.kind, issue.mr, issue.story], ["jira", mine, { key: "AB-4", title: "Story" }]);
  assert.equal(cardSubject({ kind: "task-mrs", taskKey: "AB-55" }, snap).mr, mine);
  assert.equal(cardSubject({ kind: "mr", id: "gl:9" }, snap), null);
  assert.equal(cardSubject({ kind: "issue", taskKey: "AB-9" }, snap), null);
});

const recorder = () => {
  const ev = [];
  return { ev, h: new Proxy({}, { get: (_o, k) => (...a) => ev.push([k, ...a.filter((x) => typeof x === "string")]) }) };
};
const PANE = { id: "o/r#8", column: null, ref: "o/r#8", key: "r#8", title: "Task 8", url: "https://x/8", status: "open", updatedAt: NOW - H1,
  facts: paneFacts({ kind: "issue", mr: ghMr(), deps: [], waits: [] }), lang: "en", now: NOW };
const drawPane = (over) => { reset(); const r = recorder(); taskPane({ ...PANE, ...over }, tk, tr, r.h); return r; };

test("the pane: head, facts, the markdown body and comments; the body scrolls; links and head icons go to their handlers", () => {
  const r = drawPane({ detail: { body: "## Why\ntext", comments: [{ author: "ann", at: NOW - 2 * H1, body: "a *note*" }], error: null } });
  for (const s of ["r#8", "open", "Task 8", tr("task.fact.pr"), "PR #21 · 8-fix", "ci", tr("task.comments"), "1", "ann"]) assert.ok(state.texts.includes(s), s);
  assert.deepEqual(state.markdown.map((x) => x.text), ["## Why\ntext", "a *note*"]);
  assert.ok(state.calls.some((c) => c[0] === "overflow_y_scrollbar"));
  state.on["pb-task-md-o/r#8"].on_link_click("https://x/doc", clickCx());
  state.clicks["pb-task-pane-url"]({}, clickCx());
  state.clicks["pb-task-pane-x"]({}, clickCx());
  assert.deepEqual(r.ev.map((e) => e[0]), ["link", "paneUrl", "paneClose"]);
  assert.equal(r.ev[0][1], "https://x/doc");
});

test("the pane: reading, and an error shows its text instead of the body", () => {
  drawPane({ detail: null });
  assert.ok(state.texts.includes(tr("task.loading")));
  assert.equal(state.markdown.length, 0);
  drawPane({ detail: { body: "", comments: [], error: "not connected" } });
  assert.ok(state.texts.includes("not connected"));
  assert.ok(!state.texts.includes(tr("task.loading")));
  assert.equal(state.markdown.length, 0);
});

const dir = mkdtempSync(join(tmpdir(), "pb-taskpane-"));
after(() => rmSync(dir, { recursive: true }));
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }

const glMr = (o) => ({ source: "gitlab", repo: "shop/patrons", title: "MR", branch: "b", author: "Ann", updatedAt: NOW - H1, head: "h1", notes: 0,
  mine: false, draft: false, reviewedAt: null, reviewedHead: null, url: "https://gl.x/mr", ...o });
const issue = (o) => ({ source: "jira", title: "Task", status: "In Progress", type: "Task", updatedAt: NOW - H1, url: "https://jira.x/i", ...o });
const BOARD_SNAP = { version: 1, at: NOW, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW }, gitlab: { at: NOW, error: null, connected: true, okAt: NOW } },
  issues: [issue({ key: "AB-1", title: "Doing one" }), issue({ key: "AB-2", title: "Todo two", status: "Ready to Dev" })],
  mrs: [glMr({ id: "gl:1", iid: 1, title: "AB-9 review" })], remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] } };
const BOARD_CONFIG = { language: "en", worlds: [], trackers: { jira: { url: "https://jira.x" }, gitlab: { url: "https://gl.x" } } };
const REF = "github:o/r#5";
const item = (n, over = {}) => ({ key: `o/r#${n}`, repo: "o/r", title: `Task ${n}`, url: `https://github.com/o/r/issues/${n}`, done: false, status: "open",
  type: "", parent: null, assignee: null, deps: [], updatedAt: 1, ...over });
const EPIC = { ref: REF, source: "github", key: "o/r#5", title: "Loans", url: "https://github.com/o/r/issues/5", at: NOW, error: null,
  items: [item(7), item(8, { deps: [{ key: "o/r#7", done: false }] })] };
const EPIC_SNAP = { ...BOARD_SNAP, sources: { github: { at: NOW, error: null, connected: true, okAt: NOW } }, issues: [], mrs: [], epics: { [REF]: EPIC } };
const SOURCES = { jira: { connected: true, error: null }, gitlab: { connected: true, error: null }, github: { connected: true, error: null } };

function writeData(config, snap) {
  writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify(config));
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(snap));
}

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeData(BOARD_CONFIG, BOARD_SNAP);
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.tasks.state": { boot: Date.now(), at: NOW, busy: false, sources: SOURCES }, "patchbay.sessions": { boot: Date.now(), rows: [] } } });
});

async function openWindow(detail = { body: "the text", comments: [], status: "To Do", updatedAt: NOW, error: null }) {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  v.asked = [];
  v.tasksDetailFn = async (target) => { v.asked.push(target.key); return typeof detail === "function" ? detail(target) : detail; };
  reset(); v.render();
  return v;
}
const click = async (v, id) => { state.clicks[id]({}, mkcx()); await settle(); reset(); v.render(); };

test("board: a card click opens the pane and asks the task once; the same card again closes it; the card is drawn picked", async () => {
  const v = await openWindow();
  await click(v, "pb-tasks-card-issue:AB-1");
  assert.deepEqual(v.asked, ["AB-1"]);
  assert.ok(state.ids.includes("pb-task-pane"));
  assert.ok(state.texts.includes("Doing one"));
  assert.deepEqual(state.markdown.map((x) => x.text), ["the text"]);
  assert.ok(state.calls.some((c) => c[0] === "bg" && c[1] === tk.color.sel), "the picked card is on sel");
  assert.equal(H.shared["patchbay.tasks.start"], undefined, "nothing started");
  await click(v, "pb-tasks-card-issue:AB-1");
  assert.ok(!state.ids.includes("pb-task-pane"));
  assert.equal(v.tw.details.get("AB-1").body, "the text", "the answer is kept while the window is open");
});

test("board: the pane covers the left two columns for a review or in-review card and the right two for a todo or doing card", async () => {
  const v = await openWindow();
  await click(v, "pb-tasks-card-gl:1");
  assert.ok(state.ids.includes("pb-tasks-col-mine") && state.ids.includes("pb-tasks-col-review"), "review card: the right half stays");
  assert.ok(!state.ids.includes("pb-tasks-col-todo") && !state.ids.includes("pb-tasks-col-doing"), "review card: the pane covers the left half");
  await click(v, "pb-task-pane-x");
  await click(v, "pb-tasks-card-issue:AB-2");
  assert.ok(state.ids.includes("pb-tasks-col-todo") && state.ids.includes("pb-tasks-col-doing"), "todo card: the left half stays");
  assert.ok(!state.ids.includes("pb-tasks-col-mine") && !state.ids.includes("pb-tasks-col-review"), "todo card: the pane covers the right half");
});

test("Esc closes the pane first, then clears the search, then closes the window", async () => {
  const v = await openWindow();
  await click(v, "pb-tasks-card-issue:AB-1");
  v.tw.find.set_value("AL");
  state.actions.pb_tasks_find_clear({}, mkcx());
  reset(); v.render();
  assert.ok(!state.ids.includes("pb-task-pane"));
  assert.equal(v.tw.find.value(), "AL");
  assert.deepEqual(H.closed, []);
  state.actions.pb_tasks_find_clear({}, mkcx());
  assert.equal(v.tw.find.value(), "");
  assert.deepEqual(H.closed, []);
  state.actions.pb_tasks_find_clear({}, mkcx());
  assert.deepEqual(H.closed, ["ov1"]);
});

test("the pane closes when a refresh takes its task out of the snapshot", async () => {
  const v = await openWindow();
  await click(v, "pb-tasks-card-issue:AB-2");
  assert.ok(state.ids.includes("pb-task-pane"));
  v.tw.snap = { ...v.tw.snap, issues: v.tw.snap.issues.filter((i) => i.key !== "AB-2") };
  reset(); v.render();
  assert.ok(!state.ids.includes("pb-task-pane"));
  assert.equal(v.tw.pane, null);
});

test("an error from the read shows in words for a known code and as is otherwise", async () => {
  const v = await openWindow((target) => ({ body: "", comments: [], status: "", updatedAt: 0, error: target.key === "AB-1" ? "not connected" : "HTTP 502" }));
  await click(v, "pb-tasks-card-issue:AB-1");
  assert.ok(state.texts.includes(tr("task.error.connected")));
  assert.ok(!state.texts.includes("not connected"));
  assert.equal(state.markdown.length, 0);
  await click(v, "pb-task-pane-x");
  await click(v, "pb-tasks-card-issue:AB-2");
  assert.ok(state.texts.includes("HTTP 502"));
});

test("a late answer for one task does not touch the pane of another", async () => {
  const waiting = {};
  const v = await openWindow((target) => new Promise((done) => { waiting[target.key] = done; }));
  state.clicks["pb-tasks-card-issue:AB-1"]({}, mkcx());
  reset(); v.render();
  state.clicks["pb-tasks-card-issue:AB-2"]({}, mkcx());
  waiting["AB-2"]({ body: "two", comments: [], status: "", updatedAt: 0, error: null });
  waiting["AB-1"]({ body: "one", comments: [], status: "", updatedAt: 0, error: null });
  await settle();
  reset(); v.render();
  assert.equal(v.tw.pane.id, "issue:AB-2");
  assert.deepEqual(state.markdown.map((x) => x.text), ["two"]);
  assert.equal(v.tw.details.get("AB-1").body, "one", "the late answer is only kept for later");
});

test("the pane's side follows the task's column now: a todo task that gets my own MR moves to in review and the pane moves left", async () => {
  const v = await openWindow();
  v.tw.snap = { ...v.tw.snap, issues: [...v.tw.snap.issues, issue({ key: "AB-20", title: "Todo twenty", status: "Ready to Dev" })] };
  reset(); v.render();
  await click(v, "pb-tasks-card-issue:AB-20");
  assert.ok(state.ids.includes("pb-tasks-col-todo") && !state.ids.includes("pb-tasks-col-review"), "todo: the pane on the right");
  v.tw.snap = { ...v.tw.snap, mrs: [...v.tw.snap.mrs, glMr({ id: "gl:2", iid: 2, title: "AB-20 fix", mine: true })] };
  reset(); v.render();
  assert.ok(state.ids.includes("pb-task-pane"));
  assert.ok(state.ids.includes("pb-tasks-col-review") && !state.ids.includes("pb-tasks-col-todo"), "now in review: the pane on the left");
});

test("epic: a row click puts the pane in place of the right column; a link in the text opens through openUrl only for http(s)", async () => {
  writeData({ language: "en", worlds: [], trackers: { epics: [REF] } }, EPIC_SNAP);
  const v = await openWindow({ body: "[doc](https://x.y/doc)", comments: [], status: "open", updatedAt: NOW, error: null });
  await click(v, `pb-tasks-view-${REF}`);
  assert.ok(state.ids.includes("pb-epic-right"));
  await click(v, "pb-epic-q-o/r#8");
  assert.deepEqual(v.asked, ["o/r#8"]);
  assert.ok(state.ids.includes("pb-task-pane") && !state.ids.includes("pb-epic-right"));
  assert.ok(state.texts.includes(tr("task.fact.deps")) && state.texts.includes("#7"), "depends on #7");
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  state.on["pb-task-md-o/r#8"].on_link_click("https://x.y/doc", mkcx());
  state.on["pb-task-md-o/r#8"].on_link_click("javascript:alert(1)", mkcx());
  await settle();
  assert.deepEqual(H.execs.filter((e) => e[0] === "open"), [["open", ["https://x.y/doc"]]]);
  await click(v, "pb-tasks-view-board");
  assert.ok(!state.ids.includes("pb-task-pane"), "another tab closes the pane");
});

test("closing the tab of the open epic while its pane is open closes the pane and shows the board", async () => {
  writeData({ language: "en", worlds: [], trackers: { epics: [REF] } }, EPIC_SNAP);
  const v = await openWindow();
  await click(v, `pb-tasks-view-${REF}`);
  await click(v, "pb-epic-q-o/r#8");
  assert.ok(state.ids.includes("pb-task-pane"));
  state.on[`pb-tasks-view-${REF}`].on_hover(true, mkcx());
  reset(); v.render();
  await click(v, `pb-tasks-view-${REF}-close`);
  assert.equal(v.tw.tab, "board");
  assert.equal(v.tw.pane, null);
  assert.ok(!state.ids.includes("pb-task-pane") && !state.ids.includes("pb-epic-right"));
  assert.ok(state.ids.includes("pb-tasks-col-todo") && state.ids.includes("pb-tasks-col-review"), "the board's columns are drawn");
  assert.ok(!state.ids.includes(`pb-tasks-view-${REF}`), "the epic's tab is gone");
});

test("opened by Search everywhere with a card's id: the board opens with that card's pane and asks the task once; an unknown id opens the plain board", async () => {
  H.props = { ...H.props, card: "issue:AB-2" };
  const v = new Patchbay();
  v.asked = [];
  v.tasksDetailFn = async (target) => { v.asked.push(target.key); return { body: "the text", comments: [], status: "To Do", updatedAt: NOW, error: null }; };
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  assert.equal(v.tw.pane?.id, "issue:AB-2");
  assert.ok(state.ids.includes("pb-task-pane") && state.texts.includes("Todo two"));
  assert.deepEqual(v.asked, ["AB-2"]);
  H.props = { ...H.props, card: "issue:NOPE-1" };
  const w = new Patchbay();
  w.tasksDetailFn = async () => ({ body: "", comments: [], error: null });
  w.init({}, mkcx());
  await settle();
  reset(); w.render();
  assert.equal(w.tw.pane, null);
  assert.ok(!state.ids.includes("pb-task-pane"));
});
