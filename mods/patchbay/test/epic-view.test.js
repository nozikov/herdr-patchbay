import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost, clickCx } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { epicView } = await import("../ui/epic.js");
const { default: Patchbay } = await import("../main.js");

const tk = tokens(true);
const tr = (k, p) => t("en", k, p);
const recorder = () => {
  const ev = [];
  const h = new Proxy({}, { get: (_o, k) => (...a) => ev.push([k, ...a.filter((x) => typeof x === "string" || x?.id != null).map((x) => x?.id ?? x)]) });
  return { ev, h };
};

const PR = { label: "PR #12", checks: [{ name: "build", outcome: "ok" }, { name: "lint", outcome: "fail" }], approval: { state: "approved", have: 1, need: 1 } };
const row = (id, over = {}) => ({ id: `o/r#${id}`, key: `r#${id}`, title: `Task ${id}`, chip: "repo", state: null, program: null, session: null,
  words: { kind: "ready", text: "", pr: null }, waits: 0, action: "start", url: "u", prUrl: null, card: { id: `issue:o/r#${id}` }, ...over });
const ASK = row(1, { state: "waiting", session: { id: "s1", tab: "t1" }, words: { kind: "ask", text: "Count per card?", pr: null }, waits: 2, action: "open" });
const REVIEW = row(2, { words: { kind: "pr", text: "", pr: PR }, action: "review", prUrl: "https://github.com/o/r/pull/12" });
const RUN = row(3, { state: "working", session: { id: "s3", tab: "t3" }, words: { kind: "working", text: "", pr: null }, action: "open" });
const GH = {
  ref: "github:o/r#5", source: "github", key: "r#5", title: "Loans", url: "https://x", hue: 200, error: null, loaded: true, done: 1, all: 6,
  groups: { need: [ASK, REVIEW], auto: [RUN], ready: [] },
  queue: { count: 1, top: { key: "r#1", n: 2 }, repos: [{ name: "Backend", done: 1, all: 6, rows: [{ id: "o/r#4", key: "r#4", title: "Task 4", reason: { after: ["#1", "#3"] } }] }] },
  stories: [], doneRows: [{ id: "o/r#9", key: "r#9", title: "Task 9" }],
};
const JIRA = {
  ref: "jira:AB-1", source: "jira", key: "AB-1", title: "Integration", url: "u", hue: null, error: null, loaded: true, done: 1, all: 3,
  groups: { need: [], auto: [], ready: [] }, queue: { count: 0, top: null, repos: [] }, doneRows: [],
  stories: [{ key: "AB-10", title: "Story ten", status: "In Progress", done: 1, all: 3,
    rows: [{ id: "AB-11", key: "AB-11", title: "Sub eleven", person: "me", mine: true, status: "To Do" },
      { id: "AB-12", key: "AB-12", title: "Sub twelve", person: "Ann", mine: false, status: "Ready to Dev" }] }],
};
const draw = (m, opts) => { reset(); const r = recorder(); epicView(m, tk, tr, r.h, opts); return r; };
const after1 = (s) => state.texts[state.texts.indexOf(s) + 1];

test("the three group heads carry their counts, an empty group is only its dimmed head", () => {
  draw(GH);
  assert.deepEqual([after1(tr("epic.need")), after1(tr("epic.auto")), after1(tr("epic.ready"))], ["2", "1", "0"]);
  assert.ok(!state.texts.includes("Empty"), "no separate empty line");
  const head = state.calls.findIndex((c) => c[0] === "child" && c[1] === tr("epic.ready"));
  assert.ok(state.calls.slice(0, head).reverse().find((c) => c[0] === "text_color")[1] === tk.color.fg3, "the empty head is dimmed");
});

test("a row without a session shows the quiet not-started ring; a GitHub row has no chip, an idle one says the agent stopped", () => {
  const idle = row(5, { session: { id: "s5", tab: "t5" }, program: null, words: { kind: "idle", text: "", pr: null }, action: "open", chip: null });
  draw({ ...GH, groups: { need: [idle], auto: [], ready: [row(6, { chip: null })] } });
  assert.equal(state.svgs.filter((p) => p.endsWith("/ring.svg")).length, 1);
  assert.ok(state.texts.includes(tr("epic.idle")));
  assert.ok(!state.texts.includes("repo"));
});

test("every queue row of a block keeps the same right column for its after words, even when empty", () => {
  draw({ ...GH, queue: { ...GH.queue, repos: [{ ...GH.queue.repos[0], rows: [...GH.queue.repos[0].rows, { id: "o/r#8", key: "r#8", title: "Task 8", reason: { after: [] } }] }] } });
  const afterW = tr("epic.after", { keys: "#1 · #3" }).length * 7;
  assert.equal(state.calls.filter((c) => c[0] === "w" && c[1] === afterW).length, 2);
});

test("the words of a row: the question in fg, waits, the build by checks and approval, working, the queue reason and its top", () => {
  draw(GH);
  for (const s of ["Count per card? · waited on by 2", "PR #12 · ", `${tr("epic.build.fail", { name: "lint" })} · approved`, tr("epic.working"),
    tr("epic.after", { keys: "#1 · #3" }), tr("epic.top", { key: "r#1", n: 2 }), tr("epic.doneOf", { done: 1, all: 6 })]) assert.ok(state.texts.includes(s), s);
  assert.ok(state.calls.some((c) => c[0] === "bg" && c[1] === tk.tint.wait), "the need block is on tint.wait");
  for (const id of ["pb-epic-act-o/r#1", "pb-epic-act-o/r#2"]) assert.ok(state.ids.includes(id), id);
  assert.ok(state.ids.includes("pb-epic-act-o/r#3"), "a working row with a session still opens it");
  assert.ok(!state.ids.includes("pb-epic-act-o/r#4"), "a queued row has no button");
});

test("a waiting row without the question still says the agent waits for you", () => {
  draw({ ...GH, groups: { need: [{ ...ASK, words: { kind: "ask", text: "", pr: null } }], auto: [], ready: [] } });
  assert.ok(state.texts.includes(`${tr("epic.asks")} · waited on by 2`));
});

test("the build words: passed, running, none", () => {
  const ok = { ...REVIEW, words: { kind: "pr", text: "", pr: { ...PR, checks: [{ name: "b", outcome: "ok" }], approval: null } } };
  draw({ ...GH, groups: { need: [ok], auto: [], ready: [] } });
  assert.ok(state.texts.includes(tr("epic.build.ok")));
  assert.ok(!state.texts.some((s) => s.includes(tr("epic.approved"))));
  const run = { ...ok, words: { kind: "pr", text: "", pr: { ...PR, checks: [{ name: "b", outcome: "run" }], approval: null } } };
  draw({ ...GH, groups: { need: [], auto: [run], ready: [] } });
  assert.ok(state.texts.includes(tr("epic.build.run")));
  const none = { ...ok, words: { kind: "pr", text: "", pr: { label: "PR #12", checks: [], approval: null } } };
  draw({ ...GH, groups: { need: [none], auto: [], ready: [] } });
  assert.ok(state.texts.includes("PR #12"));
  draw({ ...GH, groups: { need: [{ ...none, waits: 3 }], auto: [], ready: [] } });
  assert.ok(state.texts.includes("PR #12 · waited on by 3"));
});

test("a row's button fires act and stops the click; the row itself fires row", () => {
  const { ev } = draw(GH);
  const cx = clickCx();
  state.clicks["pb-epic-act-o/r#2"]({}, cx);
  assert.deepEqual(ev, [["act", "o/r#2"]]);
  assert.equal(cx.stopped, 1);
  state.clicks["pb-epic-row-o/r#2"]({}, clickCx());
  assert.deepEqual(ev.at(-1), ["row", "o/r#2"]);
});

test("done is collapsed under the queue; its line toggles; open it lists key and title", () => {
  const { ev } = draw(GH);
  assert.equal(after1(tr("epic.done")), "1");
  assert.ok(!state.ids.includes("pb-epic-done-o/r#9"));
  state.clicks["pb-epic-done"]({}, clickCx());
  assert.deepEqual(ev, [["doneToggle"]]);
  draw(GH, { doneOpen: true });
  assert.ok(state.ids.includes("pb-epic-done-o/r#9"));
  assert.ok(state.texts.includes("Task 9"));
});

test("not read yet: the reading line; with an error the text, and the items still drawn", () => {
  draw(null);
  assert.ok(state.texts.includes(tr("epic.loading")));
  draw({ ...GH, loaded: false, all: 0, groups: { need: [], auto: [], ready: [] } });
  assert.ok(state.texts.includes(tr("epic.loading")));
  draw({ ...GH, loaded: false, error: "gh: timed out" });
  assert.ok(state.texts.includes("gh: timed out"));
  assert.ok(!state.texts.includes(tr("epic.loading")));
  draw({ ...GH, error: "HTTP 502" });
  assert.ok(state.texts.includes("HTTP 502"));
  assert.ok(state.ids.includes("pb-epic-row-o/r#1"));
  draw({ ...GH, all: 0, groups: { need: [], auto: [], ready: [] } });
  assert.ok(state.texts.includes(tr("epic.noItems")));
});

test("Jira: stories with status and done of all, each open task with its person (you for me) and status", () => {
  draw(JIRA);
  for (const s of [tr("epic.stories"), "AB-10", "Story ten", "In Progress", tr("epic.doneOf", { done: 1, all: 3 }), "Sub twelve", "Ann", "Ready to Dev", tr("epic.you"), "To Do"])
    {assert.ok(state.texts.includes(s), s);}
  assert.equal(after1(tr("epic.stories")), "2");
  assert.ok(!state.texts.includes("me"));
  assert.ok(!state.texts.includes(tr("epic.queue")));
  assert.ok(!state.ids.includes("pb-epic-done"));
});

const dir = mkdtempSync(join(tmpdir(), "pb-epicview-"));
after(() => rmSync(dir, { recursive: true }));
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }
const NOW = Date.now();
const REF = "github:o/r#5";
const item = (n, over = {}) => ({ key: `o/r#${n}`, repo: "o/r", title: `Task ${n}`, url: `https://github.com/o/r/issues/${n}`, done: false, status: "open",
  type: "", parent: null, assignee: null, deps: [], updatedAt: 1, ...over });
const EPIC = { ref: REF, source: "github", key: "o/r#5", title: "Loans", url: "https://github.com/o/r/issues/5", at: NOW, error: null,
  items: [item(6, { done: true }), item(7), item(8), item(9, { deps: [{ key: "o/r#7", done: false }] }), item(10)] };
const MR = { source: "github", id: "github:o/r!21", iid: 21, repo: "o/r", title: "Fix (#8)", url: "https://github.com/o/r/pull/21", mine: true, draft: false,
  branch: "8-fix", updatedAt: 1, checks: [{ name: "ci", outcome: "ok" }], approval: null };
const SNAP = { version: 1, at: NOW, sources: { github: { at: NOW, error: null, connected: true, okAt: NOW } }, issues: [], mrs: [MR],
  remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: { [REF]: EPIC } };
const ROWS = [{ id: "s7", tab: "t7", task: "o/r#7", state: "waiting", line: "Which table?", projectId: null }];

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify({ language: "en", worlds: [], trackers: { epics: [REF] } }));
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.tasks.state": { boot: Date.now(), at: SNAP.at, busy: false, sources: { github: { connected: true, error: null } } },
      "patchbay.sessions": { boot: Date.now(), rows: ROWS } } });
});

async function openEpic() {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  state.clicks[`pb-tasks-view-${REF}`]({}, mkcx());
  reset(); v.render();
  return v;
}

test("the window draws the open epic: the waiting question from the sidebar rows, review opens the PR, start starts, open picks the session", async () => {
  await openEpic();
  assert.ok(state.texts.includes("Which table? · waited on by 1"), "the session's line reaches the row");
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  state.clicks["pb-epic-act-o/r#8"]({}, clickCx());
  await settle();
  assert.deepEqual(H.execs.at(-1), ["open", [MR.url]]);
  state.clicks["pb-epic-act-o/r#10"]({}, clickCx());
  assert.equal(H.shared["patchbay.tasks.start"].card.taskKey, "o/r#10");
  assert.equal(H.shared["patchbay.tasks.start"].action, "start");
  state.clicks["pb-epic-act-o/r#7"]({}, clickCx());
  assert.deepEqual(H.runs.at(-1), ["tab.select", { id: "t7" }]);
});

test("the window: Done opens per epic and the search narrows the rows", async () => {
  const v = await openEpic();
  assert.ok(!state.ids.includes("pb-epic-done-o/r#6"));
  state.clicks["pb-epic-done"]({}, mkcx());
  reset(); v.render();
  assert.ok(state.ids.includes("pb-epic-done-o/r#6"));
  assert.deepEqual([...v.tw.doneOpen], [REF]);
  v.tw.find.set_value("Task 10");
  reset(); v.render();
  assert.ok(state.ids.includes("pb-epic-row-o/r#10"));
  assert.ok(!state.ids.includes("pb-epic-row-o/r#8"));
});

test("a queue block's key and «after» columns are as wide as its longest text needs, never wider than the caps, so titles get the rest", async () => {
  const { queueWidths } = await import("../ui/epic-rows.js");
  const queued = (key, keys) => ({ key, reason: { after: keys } });
  const short = queueWidths([queued("web#77", ["#5"]), queued("web#8", [])], tr);
  const long = queueWidths([queued("management#211", ["backend#561", "backend#563", "backend#564"])], tr);
  assert.ok(short.keyW < long.keyW && short.afterW < long.afterW);
  assert.deepEqual(long, { keyW: 106, afterW: 200 });
  assert.deepEqual(queueWidths([], tr), { keyW: 8, afterW: 0 });
});

test("the left rows share one key column as wide as the longest key of the three groups, so titles start on one vertical", async () => {
  const { keyWidth } = await import("../ui/epic-rows.js");
  assert.equal(keyWidth([{ key: "web#76" }, { key: "management#210" }]), 98);
  assert.equal(keyWidth([{ key: "a-very-long-repository#12345" }]), 118);
  draw(GH);
  const all = [...GH.groups.need, ...GH.groups.auto, ...GH.groups.ready];
  assert.ok(state.calls.filter((c) => c[0] === "w" && c[1] === keyWidth(all)).length >= all.length);
});
