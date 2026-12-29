import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost, clickCx } from "./stubs/ui.mjs";
import { until } from "./until.mjs";
import { tokens } from "../lib/tokens.js";
import { t, formatWhen } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";
import { buildBoard, repoIndex } from "../lib/tasks.js";

const { tasksView, taskCard } = await import("../ui/tasks.js");
const { BUTTON_PX } = await import("../ui/controls.js");
const { default: Patchbay } = await import("../main.js");

const NOW = new Date(2026, 10, 11, 12, 0).getTime();
const CLOCK_ZERO = performance.now();
Date.now = () => NOW + Math.round(performance.now() - CLOCK_ZERO);
const H1 = 3600000;
const CONFIG_JSON = { language: "en", worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", folder: "/w/patrons-OPC" }] }],
  trackers: { jira: { url: "https://jira.x" }, gitlab: { url: "https://gl.x" } } };
const CONFIG = parseConfig(JSON.stringify(CONFIG_JSON), "/h");
const REMOTES = { "/w/patrons-OPC": "gl.x/shop/patrons" };
const mr = (o) => ({ source: "gitlab", repo: "shop/patrons", title: "MR", branch: "b", author: "Ann", updatedAt: NOW - H1, head: "h1", notes: 0,
  mine: false, draft: false, reviewedAt: null, reviewedHead: null, url: "https://gl.x/mr", ...o });
const issue = (o) => ({ source: "jira", title: "Task", status: "In Progress", type: "Task", updatedAt: NOW - H1, url: "https://jira.x/i", ...o });
const SNAP = {
  version: 1, at: NOW - 60000, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW - 60000 }, gitlab: { at: NOW, error: null, connected: true, okAt: NOW - 60000 } },
  issues: [issue({ key: "AB-1", title: "Doing one" }), issue({ key: "AB-2", title: "Fresh todo", status: "Ready to Dev" })],
  mrs: [mr({ id: "gl:1", iid: 1, title: "AB-9 New review" }), mr({ id: "gl:2", iid: 2, title: "AB-8 Seen review", reviewedAt: NOW - H1, reviewedHead: "h1" }),
    mr({ id: "gl:3", iid: 3, title: "AB-5 mine", mine: true, notes: 3 })],
  remotes: { at: NOW, map: REMOTES, key: "" },
  seen: { at: new Date(2026, 10, 10, 19, 10).getTime(), mrs: { "gl:2": { head: "h1", notes: 0 }, "gl:3": { head: "h1", notes: 0 } }, issues: ["AB-1"] },
};
const SESSIONS = [{ id: "s1", tab: "tab1", task: "AB-1", review: undefined, state: "waiting", projectId: "patrons", lastAt: 1 }];
const board = (o = {}) => buildBoard(SNAP, { config: CONFIG, index: repoIndex(CONFIG, REMOTES), sessions: SESSIONS, now: NOW, ...o });
const SOURCES_OK = { jira: { connected: true, error: null }, gitlab: { connected: true, error: null }, github: { connected: false, error: null } };
const tk = tokens(true);
const cx = { stop_propagation() {}, notify() {} };

function draw(over = {}, lang = "en") {
  reset();
  const ev = [];
  const find = { input: { value: () => over.q ?? "" }, query: over.q ?? "", focused: false };
  const m = { lang, now: NOW, board: board(), worlds: [{ id: "sh", name: "Ashdown" }], world: null, expanded: new Set(),
    state: { sources: SOURCES_OK, busy: false, at: NOW - 60000 }, updated: NOW - 60000, busy: false, find, ...over };
  const rec = (name) => (x, _cx) => ev.push([name, x?.id ?? x]);
  tasksView(m, tk, (k, p) => t(lang, k, p), { card: rec("card"), action: rec("action"), url: rec("url"), world: rec("world"),
    more: rec("more"), connect: rec("connect"), close: () => ev.push(["close"]), refresh: () => ev.push(["refresh"]),
    clear: () => ev.push(["clear"]), focusFind: () => ev.push(["focusFind"]) });
  return ev;
}
const callsOf = (name) => state.calls.filter((c) => c[0] === name);

test("the window draws four columns with counts and the since line", () => {
  draw();
  for (const k of ["tasks.title", "tasks.col.review", "tasks.col.doing", "tasks.col.mine", "tasks.col.todo"]) assert.ok(state.texts.includes(t("en", k)), k);
  const b = board();
  assert.deepEqual(b.columns.map((c) => [c.id, c.count]), [["todo", 1], ["doing", 1], ["mine", 1], ["review", 2]]);
  for (const c of b.columns) assert.ok(state.texts.includes(String(c.count)), `count ${c.id}`);
  const when = formatWhen("en", SNAP.seen.at, NOW);
  assert.equal(when, "yesterday 19:10");
  const since = t("en", "tasks.since", { when, parts: [t("en", "tasks.since.mrs", { n: 1 }), t("en", "tasks.since.comments", { n: 3 }),
    t("en", "tasks.since.tasks", { n: 1 })].join(t("en", "sep")) });
  assert.ok(state.texts.includes(since), since);
  for (const c of b.columns) for (const card of c.cards) assert.ok(state.ids.includes(`pb-tasks-card-${card.id}`), card.id);
  assert.ok(state.ids.includes("pb-tasks-world-all") && state.ids.includes("pb-tasks-world-sh"));
  state.clicks["pb-tasks-world-sh"]({}, cx);
  state.clicks["pb-tasks-x"]({}, cx);
  draw({ board: { ...b, summary: { mrs: 0, comments: 0, tasks: 0 } } });
  assert.ok(state.texts.includes(t("en", "tasks.since.none", { when })), "nothing new: the none line");
  draw({ board: { ...b, since: null } });
  assert.ok(!state.texts.some((x) => x.startsWith(t("en", "tasks.since", { when: "", parts: "" }).trim())), "a first snapshot: no since line");
});

test("a fresh card is bold with a dot; a seen review is not dimmed and keeps its button, with marks that explain themselves on hover", () => {
  draw();
  const b = board();
  const review = b.columns.find((c) => c.id === "review");
  const fresh = review.cards.find((c) => c.fresh), dim = review.cards.find((c) => c.dim);
  assert.ok(fresh && dim);
  assert.ok(state.ids.includes(`pb-tasks-act-${fresh.id}`));
  assert.ok(state.ids.includes(`pb-tasks-act-${dim.id}`), "seen: the button stays (drawn quiet), so the card never looks blocked");
  assert.ok(state.clicks[`pb-tasks-card-${dim.id}`], "but the card takes a click");
  assert.ok(callsOf("font_weight").some((c) => c[1] === 600));
  assert.ok(!callsOf("opacity").some((c) => c[1] === 0.55), "no card is dimmed (the old 0.55)");
  assert.ok(!/opacity\(\s*\d/.test(readFileSync(new URL("../ui/tasks.js", import.meta.url), "utf8")),
    "the stand-ins run no hover callbacks, so the file is read: no literal opacity in ui/tasks.js, only named tokens");
  assert.equal(tk.board.hover, 0.7);
  assert.ok(callsOf("bg").some((c) => c[1] === tk.color.unread), "the fresh dot is unread");
  assert.equal(callsOf("border_color").filter((c) => c[1] === tk.color.acc).length, 1, "no accent stripes or rings: the only acc line is the open tab's");
});

test("only the review button is primary, and only on a review with something new (a seen one is ghost)", () => {
  const ev = draw();
  const b = board();
  const fills = callsOf("bg").filter((c) => c[1] === (tk.color.btn ?? tk.color.acc));
  const reviews = b.columns.flatMap((c) => c.cards).filter((c) => c.action === "review");
  assert.ok(reviews.some((c) => c.dim), "the sample has a seen review");
  assert.equal(fills.length, reviews.filter((c) => !c.dim).length);
  for (const c of b.columns.flatMap((x) => x.cards)) {
    if (c.action) {
      assert.ok(state.texts.includes(t("en", `tasks.act.${c.action}`)), c.action);
      state.clicks[`pb-tasks-act-${c.id}`]({}, cx);
    }
  }
  state.clicks[`pb-tasks-url-${reviews[0].id}`]({}, cx);
  state.clicks["pb-tasks-more-review"]?.({}, cx);
  assert.deepEqual(ev.filter((e) => e[0] === "url"), [["url", reviews[0].id]]);
  assert.ok(ev.filter((e) => e[0] === "action").length >= 3);
});

test("nothing connected: connect lines instead of the board; GitHub goes through gh, so its line has no Connect and only says why it is off; the first load with no snapshot: a quiet line, no board", () => {
  const off = { jira: { connected: false, error: null }, gitlab: { connected: false, error: null }, github: { connected: false, error: null } };
  const ev = draw({ state: { sources: off, busy: false, at: 0 } }, "ru");
  for (const k of ["jira", "gitlab", "github"]) {
    assert.ok(state.texts.includes(t("ru", `tasks.connect.${k}`)), k);
    assert.equal(Boolean(state.clicks[`pb-tasks-connect-${k}`]), k !== "github", `${k}: GitHub has nothing to connect in settings`);
  }
  assert.ok(!state.texts.includes(t("ru", "tasks.col.review")), "no board");
  state.clicks["pb-tasks-connect-gitlab"]({}, cx);
  assert.deepEqual(ev, [["connect", "gitlab"]]);
  draw({ board: null });
  assert.ok(state.texts.includes(t("en", "tasks.loading")), "the first load with no snapshot: a quiet line");
  assert.ok(!state.texts.includes(t("en", "tasks.col.review")));
});

test("a ghost's text, not its invisible box, lines up with the filled buttons' right edge: Start and Estimate move right by the button's padding", () => {
  const card = (action) => ({ id: action, key: "AB-1", hue: 305, title: "T", action, meta: {}, note: null, fresh: false, dim: false });
  const shift = (action) => {
    reset();
    taskCard(card(action), tk, (k) => t("en", k), { card() {}, action() {}, url() {} }, { lang: "en", now: NOW });
    return state.calls.some((c) => c[0] === "mr" && c[1] === -BUTTON_PX);
  };
  assert.deepEqual(["start", "estimate", "open", "review"].map(shift), [true, true, false, false]);
});

test("a failing source is named next to updated; an empty column says so", () => {
  draw({ state: { sources: { ...SOURCES_OK, jira: { connected: true, error: "HTTP 502" } }, busy: false, at: NOW } });
  const updated = t("en", "tasks.updated", { time: "11:59" });
  const failed = t("en", "tasks.failed.jira");
  const i = state.texts.indexOf(updated), j = state.texts.indexOf(failed);
  assert.ok(i >= 0, updated); assert.ok(j > i, failed);
  assert.ok(callsOf("tooltip").some((c) => c[1] === "HTTP 502"));
  const b = board();
  draw({ board: { ...b, columns: b.columns.map((c) => (c.id === "todo" ? { ...c, count: 0, cards: [] } : c)) } });
  assert.ok(state.texts.includes(t("en", "tasks.empty")), "an empty column says so");
});

test("no review repositories: the empty review column says where to add them and opens Settings", () => {
  const b = board();
  const empty = { ...b, columns: b.columns.map((c) => (c.id === "review" ? { ...c, count: 0, cards: [] } : c)) };
  draw({ board: empty });
  assert.ok(!state.texts.includes(t("en", "tasks.empty.review")));
  draw({ board: empty, noRepos: true });
  assert.ok(state.texts.includes(t("en", "tasks.empty.review")));
});

test("a click on a button, the url icon, the more line, a chip or Connect stops there (the card under it is not clicked)", () => {
  const b = board();
  const reviewCard = b.columns.find((c) => c.id === "review").cards.find((c) => c.action === "review");
  const off = { ...SOURCES_OK, gitlab: { connected: false, error: null } };
  const ev = draw({ board: { ...b, columns: b.columns.map((c) => (c.id === "todo" ? { ...c, more: { fresh: 2, old: 0, blocked: 0, rest: 0 } } : c)) },
    state: { sources: off, busy: false, at: NOW } });
  for (const id of [`pb-tasks-act-${reviewCard.id}`, `pb-tasks-url-${reviewCard.id}`, "pb-tasks-more-todo", "pb-tasks-world-sh",
    "pb-tasks-connect-gitlab", "pb-tasks-x", `pb-tasks-card-${reviewCard.id}`]) {
    const c = clickCx();
    assert.ok(state.clicks[id], id);
    state.clicks[id]({}, c);
    assert.equal(c.stopped, 1, `${id} stops the click`);
  }
  assert.deepEqual(ev.map((e) => e[0]), ["action", "url", "more", "world", "connect", "close", "card"], "each handler once, its own");
});

const dir = mkdtempSync(join(tmpdir(), "pb-tasksw-"));
after(() => rmSync(dir, { recursive: true }));
let spawned = [];
const handles = [];
const focusHandle = () => { const h = { focused: 0, released: 0, focus() { h.focused++; }, release() { h.released++; return true; } }; handles.push(h); return h; };
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: focusHandle, notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify(CONFIG_JSON));
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.sessions": { boot: Date.now(), rows: [{ id: "s1", tab: "tab1", task: "AB-1", state: "waiting", projectId: "patrons" }] },
      "patchbay.tasks.state": { boot: Date.now(), at: SNAP.at, busy: false, sources: SOURCES_OK, badge: 3 } } });
});
async function openWindow() {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  v.tasksDetailFn = async () => ({ body: "", comments: [], error: null });
  reset(); v.render();
  return v;
}

test("opening asks for a refresh (fresh data whether ⌘⇧K or the panel column opened it); a card click opens the task pane and neither jumps nor starts; the button of a card with a session selects its tab and closes; one without asks the keys copy for New session and closes; the close marks the board seen", async (tc) => {
  const realNow = Date.now;
  Date.now = () => NOW;
  tc.after(() => { Date.now = realNow; });
  const v = await openWindow();
  assert.ok(Number.isFinite(H.shared["patchbay.tasks.refresh"]?.at), "opening asks for a refresh");
  state.clicks["pb-tasks-card-issue:AB-1"]({}, mkcx());
  await settle();
  assert.deepEqual([H.runs, H.closed], [[], []], "a card click neither jumps nor closes the window");
  reset(); v.render();
  assert.ok(state.ids.includes("pb-task-pane"), "a card click opens the pane");
  state.clicks["pb-tasks-act-issue:AB-1"]({}, mkcx());
  assert.deepEqual(H.runs, [["tab.select", { id: "tab1" }]]);
  state.clicks["pb-task-pane-x"]({}, mkcx());
  assert.deepEqual(H.closed, ["ov1"]);
  reset(); v.render();
  state.clicks["pb-tasks-act-issue:AB-2"]({}, mkcx());
  assert.equal(H.shared["patchbay.tasks.start"].card.id, "issue:AB-2", "a card without a session: the request for New session, which the keys copy opens");
  assert.equal(H.shared["patchbay.tasks.start"].action, "start");
  assert.deepEqual(H.closed, ["ov1", "ov1"], "a card without a session: the window closes");
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  reset(); v.render();
  state.clicks["pb-tasks-url-gl:1"]({}, mkcx());
  await settle();
  assert.deepEqual(H.execs.at(-1), ["open", ["https://gl.x/mr"]], "the url icon opens the browser");
  assert.deepEqual(H.closed, ["ov1", "ov1"], "the url icon leaves the window open");
  state.clicks["pb-tasks-world-sh"]({}, mkcx());
  assert.equal(v.tw.world, "sh", "a world chip sets the filter to that world");
  v.close();
  assert.ok(Number.isFinite(H.shared["patchbay.tasks.seen"]?.at), "close says the board was seen");
  assert.equal(H.shared["patchbay.tasks.seen"].id, "ov1");
});

test("a card without a button (my own MR without a task) opens the pane and gets no new button; nothing is started or opened", async () => {
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify({ ...SNAP,
    mrs: [...SNAP.mrs, mr({ id: "gl:7", iid: 7, title: "cleanup", branch: "chore", mine: true, url: "https://gl.x/mr7" })] }));
  const v = await openWindow();
  for (const id of ["gl:7"]) {
    reset(); v.render();
    assert.ok(!state.ids.includes(`pb-tasks-act-${id}`), `${id}: no button`);
    state.clicks[`pb-tasks-card-${id}`]({}, mkcx());
    await settle();
    reset(); v.render();
    assert.ok(state.ids.includes("pb-task-pane") && state.ids.includes("pb-task-pane-url"), `${id}: the pane, with the page in the browser`);
    assert.ok(!state.ids.includes(`pb-tasks-act-${id}`), `${id}: still no button`);
    state.clicks["pb-task-pane-x"]({}, mkcx());
  }
  assert.equal(H.shared["patchbay.tasks.start"], undefined, "nothing started");
  assert.ok(!H.execs.some((e) => e[0] === "open") && H.closed.length === 0, "no page opened, the window stays");
});

test("the more line opens a column and says how to close it; Connect asks for settings at Trackers", async () => {
  const extra = Array.from({ length: 9 }, (_, i) => issue({ key: `AB-${100 + i}`, title: `Todo ${i}`, status: "Ready to Dev" }));
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify({ ...SNAP, issues: [...SNAP.issues, ...extra],
    sources: { ...SNAP.sources, gitlab: { at: NOW, error: null, connected: false } } }));
  H.shared["patchbay.tasks.state"] = { boot: Date.now(), at: SNAP.at, busy: false, sources: { ...SOURCES_OK, gitlab: { connected: false, error: null } }, badge: 0 };
  const v = await openWindow();
  const todoCards = () => state.ids.filter((id) => /^pb-tasks-card-issue:AB-1\d\d$|^pb-tasks-card-issue:AB-2$/.test(id)).length;
  assert.equal(todoCards(), 8, "the cap");
  assert.ok(state.texts.includes(t("en", "tasks.more.fresh", { n: 2 })));
  state.clicks["pb-tasks-more-todo"]({}, mkcx());
  assert.ok(v.tw.expanded.has("todo"));
  reset(); v.render();
  assert.equal(todoCards(), 10, "expanded: all of them");
  assert.ok(state.texts.includes(t("en", "tasks.more.less")));
  state.clicks["pb-tasks-more-todo"]({}, mkcx());
  assert.ok(!v.tw.expanded.has("todo"));
  reset(); v.render();
  state.clicks["pb-tasks-connect-gitlab"]({}, mkcx());
  const req = H.shared["patchbay.settings.request"];
  assert.equal(req.section, "trackers", "GitLab not connected: its Connect writes the settings request at Trackers");
  assert.ok(Math.abs(req.at - Date.now()) < 1000);
});

test("state and rows from an earlier run are not used: the snapshot's state, no session to jump to", async () => {
  const old = Date.now() - 3600000;
  H.shared["patchbay.tasks.state"] = { boot: old, at: 1, busy: true, sources: { jira: { connected: true, error: "old error" } }, badge: 9 };
  H.shared["patchbay.sessions"] = { boot: old, rows: [{ id: "s1", tab: "tab1", task: "AB-1", state: "waiting", projectId: "patrons" }] };
  H.props = { ...H.props, boot: Date.now() };
  const v = await openWindow();
  assert.equal(v.tasksState(), null);
  assert.ok(!state.texts.includes(t("en", "tasks.failed.jira")), "the old error is not shown");
  assert.ok(state.texts.includes(t("en", "tasks.col.review")), "the snapshot says sources are connected: the board");
  state.clicks["pb-tasks-act-issue:AB-1"]({}, mkcx());
  assert.deepEqual(H.runs, [], "no dead tab is selected");
  assert.equal(H.shared["patchbay.tasks.start"].card.id, "issue:AB-1");
});

function keysCopyPublishingSnap(startedAt) {
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: CONFIG, tasks: SNAP, keysStart: startedAt, tasksBusy: false, tasksConn: { jira: true, gitlab: true, github: false },
    published: {}, tasksHelloAt: 0, tasksPub: null });
  return k;
}

test("a hello (the panel column starting long after the keys copy) is answered once by publishing the state again, stamped not older than the hello", async () => {
  const startedAnHourAgo = Date.now() - 3600000;
  const k = keysCopyPublishingSnap(startedAnHourAgo);
  delete H.shared["patchbay.tasks.state"];
  k.publishTasks();
  const badge = H.shared["patchbay.tasks.state"].badge;
  assert.ok(badge > 0);
  assert.equal(H.shared["patchbay.tasks.state"].pub, undefined, "not stamped before a hello");
  const hello = { at: Date.now() };
  H.shared["patchbay.tasks.hello"] = hello;
  k.tasksHelloTick();
  assert.ok(H.shared["patchbay.tasks.state"].pub >= hello.at, "answered: published again, stamped");
  assert.equal(H.shared["patchbay.tasks.state"].badge, badge);
  const pub = H.shared["patchbay.tasks.state"].pub;
  k.tasksHelloTick();
  assert.equal(H.shared["patchbay.tasks.state"].pub, pub, "a hello is answered once: the next hello tick keeps the stamp");
  k.publishTasks();
  assert.equal(H.shared["patchbay.tasks.state"].pub, pub, "later publications keep the stamp");
});

test("an empty snapshot that never fetched draws no board; a chosen world gone from the board is forgotten; a new TASKS_STATE.at reads tasks.json again; the live rows count lastAt down, most recent first", async () => {
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify({ ...SNAP, at: 0, issues: [], mrs: [] }));
  H.shared["patchbay.sessions"] = { boot: Date.now(), rows: [{ id: "s1", tab: "tab1", state: "waiting" }, { id: "s2", tab: "tab2", state: "idle" }] };
  const ticks = [];
  const timed = () => ({ ...mkcx(), timer: { every(_ms, f) { ticks.push(f); }, after() {} } });
  const v = new Patchbay();
  v.init({}, timed());
  await settle();
  reset(); v.render();
  assert.ok(!state.texts.includes(t("en", "tasks.col.review")), "no board yet");
  assert.deepEqual(v.tasksSessions().map((r) => [r.id, r.lastAt]), [["s1", 2], ["s2", 1]]);
  writeFileSync(join(dir, "data", "patchbay", "tasks.json"), JSON.stringify(SNAP));
  for (const f of ticks) f(timed());
  await settle();
  reset(); v.render();
  assert.ok(!state.texts.includes(t("en", "tasks.col.review")), "the same TASKS_STATE.at: not read again");
  H.shared["patchbay.tasks.state"] = { ...H.shared["patchbay.tasks.state"], at: SNAP.at + 1 };
  for (const f of ticks) f(timed());
  await settle();
  v.tw.world = "gone";
  reset(); v.render();
  assert.ok(state.texts.includes(t("en", "tasks.col.review")), "read again: the board");
  assert.equal(v.tw.world, null);
});

test("⌘⇧K opens the window on the board and a second press closes it", async () => {
  H.commands = ["tasks"];
  H.props = { role: "keys" };
  const k = new Patchbay();
  k.init({}, { ...mkcx(), spawn: (f) => f(mkcx()) });
  await until(() => H.opened.length, "nextCommand's tasks opened it");
  assert.equal(H.opened.length, 1, "nextCommand's tasks opened it");
  assert.equal(H.opened[0].props.boot, k.keysStart, "the window knows which run opened it");
  H.opened.length = 0;
  k.tasksId = null;
  k.config = CONFIG;
  k.openTasks();
  assert.equal(H.opened.length, 1);
  const o = H.opened[0];
  assert.deepEqual({ ...o, props: undefined }, { mod: "patchbay", kind: "dialog", modal: false, frame: "none", width: 1132, height: 0.86, props: undefined });
  assert.equal(o.props.role, "tasks");
  assert.equal(o.props.lang, "en");
  assert.equal(o.props.tab, "board");
  k.openTasks();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.opened.length, 1);
  k.openTasks();
  H.shared["patchbay.tasks.seen"] = { at: Date.now(), id: "ov2" };
  k.openTasks();
  assert.equal(H.opened.length, 3, "closed by Esc: the key opens it again");
  await until(() => k.keysReady, "the async keys load, which a command can outrun, finished before the next test removes the data folder");
  assert.equal(k.keysReady, true);
  await settle();
  await k.tasksWrite;
});

test("a Tasks request (the panel column's Tasks button) makes the keys copy open the window, and a request while it is open keeps it open (no toggle, unlike ⌘⇧K)", async () => {
  H.shared["patchbay.tasks.request"] = { at: Date.now() };
  const req = H.shared["patchbay.tasks.request"];
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { tasksId: null, config: CONFIG, tasksOpenAt: 0 });
  k.tasksRequestTick();
  assert.equal(H.opened.length, 1);
  k.tasksRequestTick();
  assert.equal(H.opened.length, 1, "the same request: nothing");
  H.shared["patchbay.tasks.request"] = { at: req.at + 1 };
  k.tasksRequestTick();
  assert.deepEqual(H.closed, [], "a request while it is open does not close it");
  const late = Object.create(Patchbay.prototype);
  Object.assign(late, { tasksId: null, config: CONFIG, tasksOpenAt: 0 });
  H.shared["patchbay.tasks.request"] = { at: Date.now() - 2500 };
  late.tasksRequestTick();
  assert.equal(H.opened.length, 1, "a request older than LATE is not acted on");
});

test("a settings request with a section: opens there, and an open window is opened again at it", () => {
  const s = Object.create(Patchbay.prototype);
  Object.assign(s, { settingsId: null, config: CONFIG, settingsReqAt: 0 });
  H.shared["patchbay.settings.request"] = { at: Date.now(), section: "trackers" };
  s.settingsRequestTick();
  assert.equal(H.opened.at(-1).props.section, "trackers");
  H.shared["patchbay.settings.request"] = { at: Date.now() + 1 };
  s.settingsRequestTick();
  assert.equal(H.opened.length, 1, "no section while open: it stays");
  H.shared["patchbay.settings.request"] = { at: Date.now() + 2, section: "general" };
  s.settingsRequestTick();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.opened.length, 2);
  assert.equal(H.opened[1].props.section, "general");
});

test("the head has the find field and the refresh button; refresh calls h.refresh", () => {
  const ev = draw();
  assert.ok(state.ids.includes("pb-tasks-find") && state.ids.includes("pb-tasks-refresh"));
  state.clicks["pb-tasks-refresh"]({}, cx);
  assert.deepEqual(ev, [["refresh"]]);
});

test("while busy the status says refreshing and the button does nothing", () => {
  const ev = draw({ busy: true });
  assert.ok(state.texts.includes(t("en", "tasks.updating")));
  assert.ok(state.calls.some((c) => c[0] === "opacity" && c[1] === tk.board.busy), "the button is dimmed");
  assert.equal(state.clicks["pb-tasks-refresh"], undefined);
  assert.deepEqual(ev, []);
});

test("a typed field shows a clear cross that calls h.clear, then gives the keyboard back to the field", () => {
  const ev = draw({ q: "link" });
  state.clicks["pb-tasks-find-clear"]({}, cx);
  assert.deepEqual(ev, [["clear"], ["focusFind"]]);
  draw();
  assert.equal(state.clicks["pb-tasks-find-clear"], undefined);
});

test("a search with no match shows one quiet line instead of the columns", () => {
  const empty = { ...board(), searching: true, columns: board().columns.map((c) => ({ ...c, cards: [], count: 0, more: {} })) };
  draw({ board: empty, q: " link " }, "ru");
  assert.ok(!state.ids.some((id) => id.startsWith("pb-tasks-col-")));
  assert.ok(state.texts.includes(t("ru", "tasks.nothing", { q: "link" })));
  assert.equal(t("ru", "tasks.nothing", { q: "линк" }), "Ничего не нашлось по «линк»");
  draw({ board: { ...board(), searching: true }, q: "x" });
  assert.ok(state.ids.some((id) => id.startsWith("pb-tasks-col-")), "with matches the columns stay");
});

test("the root registers the find actions and the pb_tasks key context", () => {
  const ev = draw();
  assert.ok(state.calls.some((c) => c[0] === "key_context" && c[1] === "pb_tasks"));
  state.actions.pb_tasks_find({}, cx);
  state.actions.pb_tasks_find_clear({}, cx);
  assert.deepEqual(ev, [["focusFind"], ["clear"]]);
});

test("without m.find no field is drawn", () => {
  draw({ find: undefined });
  assert.ok(!state.ids.includes("pb-tasks-find"));
  assert.ok(state.ids.includes("pb-tasks-refresh"));
});

const cards = () => state.ids.filter((id) => id.startsWith("pb-tasks-card-"));

test("typing in the find field filters the board", async () => {
  const v = await openWindow();
  assert.ok(cards().length > 1);
  v.tw.find.set_value("fresh");
  v.tw.find.fire("change");
  reset(); v.render();
  assert.deepEqual(cards(), ["pb-tasks-card-issue:AB-2"]);
  assert.ok(state.ids.includes("pb-tasks-find"), "the field is drawn");
});

test("refresh writes the refresh request once and shows refreshing until the snapshot is newer", async () => {
  const v = await openWindow();
  assert.ok(!state.texts.includes(t("en", "tasks.updating")), "not refreshing at first");
  const click = state.clicks["pb-tasks-refresh"];
  click({}, mkcx());
  const asked = H.shared["patchbay.tasks.refresh"].at;
  assert.equal(v.tw.askedAt, asked);
  reset(); v.render();
  assert.ok(state.texts.includes(t("en", "tasks.updating")), "refreshing after the click");
  assert.ok(!state.clicks["pb-tasks-refresh"], "the busy button takes no click");
  const realNow = Date.now;
  try {
    Date.now = () => asked + 5;
    click({}, mkcx());
  } finally { Date.now = realNow; }
  assert.equal(H.shared["patchbay.tasks.refresh"].at, asked, "no second request while busy");
  H.shared["patchbay.tasks.state"] = { ...H.shared["patchbay.tasks.state"], at: asked + 1 };
  reset(); v.render();
  assert.ok(!state.texts.includes(t("en", "tasks.updating")), "a newer snapshot: refreshing is over");
});

test("refreshing does not stick when nothing starts", async () => {
  const v = await openWindow();
  state.clicks["pb-tasks-refresh"]({}, mkcx());
  const asked = v.tw.askedAt;
  reset(); v.render();
  assert.ok(state.texts.includes(t("en", "tasks.updating")));
  const realNow = Date.now;
  try {
    Date.now = () => asked + 30000;
    reset(); v.render();
  } finally { Date.now = realNow; }
  assert.ok(!state.texts.includes(t("en", "tasks.updating")), "after the grace the status is back");
});

test("the world switch lists every world with tasks while searching", async () => {
  const v = await openWindow();
  const worlds = state.ids.filter((id) => id.startsWith("pb-tasks-world-"));
  assert.ok(worlds.includes("pb-tasks-world-sh"));
  v.tw.find.set_value("nothing-matches-this");
  reset(); v.render();
  assert.deepEqual(state.ids.filter((id) => id.startsWith("pb-tasks-world-")), worlds);
  assert.ok(state.texts.includes(t("en", "tasks.nothing", { q: "nothing-matches-this" })));
});

test("cmd-f and escape are bound once with the pb_tasks contexts (this test binds first: the other tests' cx has no bind_keys, so their call throws and nothing is bound)", async () => {
  const bound = [];
  const v = new Patchbay();
  v.init({}, { ...mkcx(), bind_keys: (b) => { bound.push(...b); return b.length; } });
  await settle();
  reset(); v.render();
  assert.deepEqual(bound, [{ keystroke: "cmd-f", action: "pb_tasks_find", context: "pb_tasks" },
    { keystroke: "escape", action: "pb_tasks_find_clear", context: "pb_tasks" },
    ...["Input", "TextArea", "Textarea"].map((c) => ({ keystroke: "escape", action: "pb_tasks_find_clear", context: `pb_tasks > ${c}` }))]);
  assert.ok(state.actions.pb_tasks_find && state.actions.pb_tasks_find_clear);
  const again = new Patchbay();
  again.init({}, { ...mkcx(), bind_keys: (b) => { bound.push(...b); return b.length; } });
  await settle();
  assert.equal(bound.length, 5, "a second window binds nothing: the keymap is the application's");
});

test("cmd-f focuses the field; escape with text clears it, and escape on an empty field closes the window as escape did before", async () => {
  const v = await openWindow();
  const before = v.tw.find.focusAsked;
  state.actions.pb_tasks_find({}, mkcx());
  assert.equal(v.tw.find.focusAsked, before + 1);
  v.tw.find.set_value("fresh");
  state.actions.pb_tasks_find_clear({}, mkcx());
  assert.equal(v.tw.find.value(), "");
  assert.deepEqual(H.closed, [], "clearing keeps the window");
  reset(); v.render();
  assert.ok(cards().length > 1, "the whole board is back");
  state.actions.pb_tasks_find_clear({}, mkcx());
  assert.deepEqual(H.closed, ["ov1"]);
});

test("the window opens with the keyboard in the find field, at once and again after the first frame, so typing searches right away; the root still tracks the window's handle", async () => {
  const afters = [];
  const v = new Patchbay();
  v.init({}, { ...mkcx(), timer: { every() {}, after(ms, f) { afters.push([ms, f]); } } });
  await settle();
  const find = v.tw.find;
  assert.equal(find.focusAsked, 1, "focused in init");
  for (const [, f] of afters.filter(([ms]) => ms === 0)) f(mkcx());
  assert.equal(find.focusAsked, 2, "and again after the first frame");
  assert.equal(v.tw.handle.focused, 0, "the root handle is not focused over the field");
  reset(); v.render();
  const tracks = callsOf("track_focus");
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0][1], v.tw.handle, "the root tracks the window's handle");
});

test("without m.handle the root tracks nothing", () => {
  draw();
  assert.equal(callsOf("track_focus").length, 0);
});

test("closing the window releases the find field and the focus handle", async () => {
  const v = await openWindow();
  const { find, handle } = v.tw;
  v.close();
  assert.equal(find.released, 1);
  assert.equal(handle.released, 1);
});

test("while searching no column draws its more line, not even Show less for a column opened before", () => {
  const b = board();
  const withMore = { ...b, columns: b.columns.map((c) => (c.id === "todo" ? { ...c, more: { fresh: 2, old: 0, blocked: 0, rest: 0 } } : c)) };
  draw({ board: withMore, expanded: new Set(["review", "todo"]) });
  assert.ok(state.ids.includes("pb-tasks-more-review") && state.ids.includes("pb-tasks-more-todo"), "not searching: the lines are there");
  draw({ board: { ...withMore, searching: true }, expanded: new Set(["review", "todo"]), q: "AL" });
  assert.ok(!state.ids.some((id) => id.startsWith("pb-tasks-more-")), "searching: no more line");
  assert.ok(!state.texts.includes(t("en", "tasks.more.less")));
});
