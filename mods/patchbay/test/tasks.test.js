import { test } from "node:test";
import assert from "node:assert/strict";
import { TRACKER_DEFAULTS, repoIndex, buildBoard, markSeen, OTHER } from "../lib/tasks.js";
import { taskKeyOf, mrShort } from "../lib/board-base.js";

const DAY = 86400000;
const NOW = 100 * DAY;
const CFG = { trackers: { gitlab: { url: "https://git.x.com" } }, worlds: [
  { id: "work", name: "Work", hue: 305, projects: [{ id: "shop", name: "shop", type: "code-work", folder: "/r/shop-OPC", repos: ["/r/shop-SVC"] }] },
  { id: "prod", name: "Prod", hue: 250, projects: [{ id: "app", name: "app", type: "code-product", folder: "/r/app" }] } ] };
const REMOTES = { "/r/shop-OPC": "git.x.com/grp/opc", "/r/shop-SVC": "git.x.com/grp/svc", "/r/app": "github.com/me/app" };
const INDEX = () => repoIndex(CFG, REMOTES);

const issue = (key, status, o = {}) => ({ source: "jira", key, title: `t ${key}`, url: `u/${key}`, status, type: "Task", parent: null, repo: null, updatedAt: NOW - DAY, createdAt: NOW - 5 * DAY, ...o });
const mr = (iid, o = {}) => ({ source: "gitlab", id: `gitlab:grp/opc!${iid}`, iid, repo: "grp/opc", title: `m${iid}`, url: `u/!${iid}`, author: "bob", mine: false,
  draft: false, branch: `b${iid}`, updatedAt: NOW - DAY, notes: 0, head: `h${iid}`, headAt: NOW - DAY, reviewedAt: null, reviewedHead: null, ...o });
const SEEN0 = { at: null, mrs: {}, issues: [] };
const run = (issues, mrs, o = {}) => buildBoard({ issues, mrs, seen: o.seen ?? SEEN0 }, { config: CFG, index: INDEX(), sessions: [], now: NOW, world: null, expanded: new Set(), ...o });
const col = (b, id) => b.columns.find((c) => c.id === id);
const keys = (b, id) => col(b, id).cards.map((c) => c.key);

test("a jira status maps to its column; unknown statuses are dropped", () => {
  const b = run([issue("AB-1", "В работе"), issue("AB-2", "Ready to Dev"), issue("AB-3", "Готово к тестированию"), issue("AB-4", "in progress")], []);
  assert.deepEqual(b.columns.map((c) => c.id), ["todo", "doing", "mine", "review"], "the columns follow a task's life: todo, doing, in review, then others' MRs");
  assert.deepEqual(keys(b, "doing").sort(), ["AB-1", "AB-4"]);
  assert.deepEqual(keys(b, "todo"), ["AB-2"]);
  assert.equal(TRACKER_DEFAULTS.cap, 8);
});

test("my MRs of one task in two repos are one card in mine, and the task leaves doing/todo", () => {
  const a = mr(1, { mine: true, title: "AB-77 fix" });
  const c = mr(2, { mine: true, repo: "grp/svc", id: "gitlab:grp/svc!2", title: "AB-77 fix svc" });
  const b = run([issue("AB-77", "В работе"), issue("AB-8", "Backlog")], [a, c]);
  assert.equal(col(b, "mine").cards.length, 1);
  const card = col(b, "mine").cards[0];
  assert.equal(card.kind, "task-mrs"); assert.equal(card.key, "AB-77");
  assert.deepEqual(card.mrs.map((m) => m.label), ["!1 OPC", "!2 SVC"]);
  assert.deepEqual(card.meta, { mrs: ["!1 OPC", "!2 SVC"] });
  assert.equal(card.projectId, "shop"); assert.equal(card.repoFolder, "/r/shop-OPC"); assert.equal(card.worldId, "work");
  assert.deepEqual(keys(b, "doing"), []); assert.deepEqual(keys(b, "todo"), ["AB-8"]);
});

test("an MR with no task key is its own card", () => {
  const b = run([], [mr(5, { mine: true, title: "cleanup", branch: "chore" }), mr(6, { mine: true, title: "other", branch: "chore2" })]);
  assert.deepEqual(keys(b, "mine").sort(), ["!5 OPC", "!6 OPC"]);
  assert.equal(taskKeyOf(mr(1, { title: "AB-12 x" })), "AB-12");
  assert.equal(taskKeyOf(mr(1, { title: "x", branch: "feature/ab-13-y" })), "AB-13");
  assert.equal(taskKeyOf(mr(1, { title: "x", branch: "bugfix-153" })), null);
});

test("others' MRs: drafts dropped, old ones only counted, reviewed ones dim and last", () => {
  const b = run([], [mr(1, { draft: true }), mr(2, { updatedAt: NOW - 20 * DAY }), mr(3, { reviewedAt: NOW - 2 * DAY, reviewedHead: "h3", headAt: NOW - 3 * DAY, updatedAt: NOW - 1 }), mr(4, { updatedAt: NOW - 3 * DAY }), mr(5)]);
  const r = col(b, "review");
  assert.deepEqual(r.cards.map((c) => c.key), ["!5 OPC", "!4 OPC", "!3 OPC"]);
  assert.equal(r.more.old, 1);
  const dim = r.cards[2];
  assert.equal(dim.dim, true); assert.equal(dim.action, "review", "a seen MR keeps its button, drawn quiet"); assert.equal(dim.note, null); assert.deepEqual(dim.marks, []);
  assert.equal(r.cards[0].action, "review");
  assert.deepEqual(r.cards[0].meta, { author: "bob", at: NOW - DAY });
});

test("new commits after my review undim the card and show the commit mark", () => {
  const b = run([], [mr(3, { reviewedAt: NOW - 2 * DAY, reviewedHead: "old", head: "new" })]);
  const c = col(b, "review").cards[0];
  assert.equal(c.dim, false); assert.equal(c.action, "review"); assert.equal(c.note, null);
  assert.deepEqual(c.marks, [{ icon: "commit", tone: "acc", tip: "tasks.mark.commits" }]);
});

test("a reviewed MR whose head changed is fresh-sorted above older ones and shows the commit mark", () => {
  const seen = { at: NOW - DAY, mrs: { "gitlab:grp/opc!1": { head: "h1", notes: 0 }, "gitlab:grp/opc!2": { head: "h2", notes: 0 } }, issues: [] };
  const b = run([], [mr(1, { updatedAt: NOW - 1 }), mr(2, { head: "h2b", reviewedAt: 1, reviewedHead: "h2", updatedAt: NOW - 9 * DAY })], { seen });
  const [a, c] = col(b, "review").cards;
  assert.equal(a.key, "!2 OPC"); assert.equal(a.fresh, true); assert.equal(a.dim, false); assert.equal(a.marks.at(-1).icon, "commit"); assert.equal(a.note, null, "a reviewed MR does not say «new»: the mark says what is new");
  assert.equal(c.fresh, false);
});

test("review marks: my approval, my comments, replies after them; replies make a seen MR new again", () => {
  const seenMr = (n, o) => mr(n, { reviewedAt: NOW - DAY, reviewedHead: `h${n}`, headAt: NOW - 2 * DAY, ...o });
  const [quiet, replied] = ["approved", "replied"].map((_, i) => col(run([], [i ? seenMr(2, { commentedByMe: true, replies: 2 }) : seenMr(1, { approvedByMe: true, commentedByMe: true })]), "review").cards[0]);
  assert.deepEqual(quiet.marks, [{ icon: "check", tone: "done", tip: "tasks.mark.approved" }, { icon: "comment", tone: "fg3", tip: "tasks.mark.commented" }]);
  assert.equal(quiet.dim, true);
  assert.deepEqual(replied.marks, [{ icon: "comment", tone: "acc", n: 2, tip: "tasks.mark.replies" }]);
  assert.equal(replied.dim, false, "replies after my comment: my move again, the card is not last and its Review is primary");
  const order = col(run([], [seenMr(1, { updatedAt: NOW - 1 }), seenMr(2, { commentedByMe: true, replies: 1, updatedAt: NOW - 3 * DAY })]), "review").cards.map((c) => c.key);
  assert.deepEqual(order, ["!2 OPC", "!1 OPC"]);
});

test("reviewed with no recorded head is dim and seen, never fresh", () => {
  const seen = { at: NOW - DAY, mrs: {}, issues: [] };
  const b = run([], [mr(1, { reviewedAt: 5, reviewedHead: null, headAt: null })], { seen });
  const c = col(b, "review").cards[0];
  assert.equal(c.dim, true); assert.equal(c.fresh, false); assert.equal(c.note, null); assert.equal(b.badge, 0);
});

test("own MR idle over staleDays goes to more.old; a shorter idle says so in the note", () => {
  const b = run([], [mr(1, { mine: true, title: "AB-11 a", updatedAt: NOW - 31 * DAY }), mr(2, { mine: true, title: "AB-12 b", updatedAt: NOW - 15 * DAY }), mr(3, { mine: true, title: "AB-13 c", updatedAt: NOW - DAY })]);
  const m = col(b, "mine");
  assert.equal(m.more.old, 1); assert.deepEqual(m.cards.map((c) => c.key), ["AB-13", "AB-12"]);
  assert.deepEqual(m.cards[1].note, { key: "tasks.note.idle", params: { days: 15 }, tone: null });
  assert.equal(m.cards[0].note.key, "tasks.note.none");
});

test("config.trackers overrides freshDays and cap", () => {
  const mrs = [mr(1, { updatedAt: NOW - 10 * DAY }), mr(2, { updatedAt: NOW - 2 * DAY })];
  const cfg = { ...CFG, trackers: { ...CFG.trackers, freshDays: 7, cap: 1 } };
  const b = buildBoard({ issues: [], mrs, seen: SEEN0 }, { config: cfg, index: INDEX(), sessions: [], now: NOW });
  assert.equal(col(b, "review").more.old, 1); assert.equal(col(b, "review").cards.length, 1);
  assert.equal(col(run([], mrs), "review").more.old, 0);
});

test("empty config, null status and missing seen do not crash", () => {
  const b = buildBoard({ issues: [issue("AB-1", null)], mrs: [mr(1)] }, { config: {}, index: repoIndex({}, {}), sessions: undefined, now: NOW });
  assert.deepEqual(b.columns.map((c) => c.cards.length), [0, 0, 0, 1]);
  assert.equal(b.since, null);
  const e = buildBoard({}, { config: null, index: null, sessions: [], now: NOW });
  assert.equal(e.columns.length, 4);
});

test("the cap counts only visible cards; hidden ones stay in more, and expanded shows everything", () => {
  const mrs = Array.from({ length: 9 }, (_, i) => mr(i + 1, { updatedAt: NOW - (i + 1) * 1000 })).concat(mr(20, { updatedAt: NOW - 40 * DAY }), mr(21, { updatedAt: NOW - 50 * DAY }));
  const b = run([], mrs);
  const r = col(b, "review");
  assert.equal(r.cards.length, 8); assert.deepEqual(r.more, { fresh: 1, old: 2, blocked: 0, rest: 0 });
  const e = col(run([], mrs, { expanded: new Set(["review"]) }), "review");
  assert.deepEqual(e.cards.map((c) => c.key), ["!1", "!2", "!3", "!4", "!5", "!6", "!7", "!8", "!9", "!20", "!21"].map((k) => `${k} OPC`));
  assert.deepEqual(e.more, { fresh: 0, old: 2, blocked: 0, rest: 0 });
});

test("an expanded todo/doing column also shows blocked and parent stories", () => {
  const issues = [issue("AB-1", "Blocked"), issue("AB-2", "В работе", { type: "Epic" }), issue("AB-3", "В работе", { parent: "AB-2" }), issue("AB-4", "Backlog")];
  const b = run(issues, [], { expanded: new Set(["doing", "todo"]) });
  assert.deepEqual(keys(b, "doing"), ["AB-3", "AB-2"]); assert.equal(col(b, "doing").more.rest, 1);
  assert.deepEqual(keys(b, "todo"), ["AB-4", "AB-1"]); assert.equal(col(b, "todo").more.blocked, 1);
});

test("an expanded column marks the cards the board hides", () => {
  const issues = [issue("AB-1", "Blocked"), issue("AB-2", "В работе", { type: "Epic" }), issue("AB-3", "В работе", { parent: "AB-2" }), issue("AB-4", "Backlog")];
  const b = run(issues, [], { expanded: new Set(["doing", "todo"]) });
  const byKey = (id) => Object.fromEntries(col(b, id).cards.map((c) => [c.key, c]));
  assert.equal("hidden" in byKey("doing")["AB-3"], false);
  assert.equal(byKey("doing")["AB-2"].hidden, "rest");
  assert.equal("hidden" in byKey("todo")["AB-4"], false);
  assert.equal(byKey("todo")["AB-1"].hidden, "blocked");
});

test("blocked and parent stories are counted in more, not shown", () => {
  const b = run([issue("AB-1", "Blocked"), issue("AB-2", "В работе", { type: "Story" }), issue("AB-3", "В работе", { parent: "AB-2" }), issue("AB-4", "Backlog", { type: "Epic" })], []);
  assert.deepEqual(keys(b, "doing"), ["AB-3"]); assert.equal(col(b, "doing").more.rest, 1);
  assert.deepEqual(keys(b, "todo"), ["AB-4"]); assert.equal(col(b, "todo").more.blocked, 1);
});

test("a card takes the loudest session state and the action open; without a session start or estimate", () => {
  const sessions = [
    { id: "s1", tab: "t1", task: "AB-1", review: null, state: "working", projectId: "shop", lastAt: 5 },
    { id: "s2", tab: "t2", task: "AB-1", review: null, state: "waiting", projectId: "shop", lastAt: 1 },
    { id: "s3", tab: "t3", task: null, review: "gitlab:grp/opc!9", state: "done", projectId: "shop", lastAt: 1 },
    { id: "s4", tab: null, task: "AB-3", review: null, state: "waiting", projectId: "shop", lastAt: 1 } ];
  const b = run([issue("AB-1", "В работе"), issue("AB-2", "Backlog"), issue("AB-3", "Ready to Dev")], [mr(9)], { sessions });
  const [one] = col(b, "doing").cards;
  assert.equal(one.state, "waiting"); assert.deepEqual(one.session, { id: "s2", tab: "t2" }); assert.equal(one.action, "open");
  assert.deepEqual(one.note, { key: "tasks.note.waiting", params: null, tone: "wait" });
  const todo = Object.fromEntries(col(b, "todo").cards.map((c) => [c.key, c]));
  assert.equal(todo["AB-2"].action, "estimate"); assert.equal(todo["AB-2"].note.key, "tasks.note.none");
  assert.equal(todo["AB-3"].action, "start"); assert.equal(todo["AB-3"].session, null);
  const rv = col(b, "review").cards[0];
  assert.equal(rv.state, "done"); assert.equal(rv.session.id, "s3"); assert.equal(rv.action, "open", "a review with its session opens it");
  const dim = col(run([], [mr(9, { reviewedAt: NOW, reviewedHead: "h9" })], { sessions }), "review").cards[0];
  assert.equal(dim.dim, true); assert.equal(dim.action, "open", "a seen review with its session still opens it"); assert.equal(dim.session.id, "s3");
});

test("fresh: a new MR, more comments on mine, a newly assigned task; nothing is fresh on the first snapshot", () => {
  const issues = [issue("AB-1", "В работе"), issue("AB-2", "Backlog")];
  const mrs = [mr(1), mr(2, { head: "h2b" }), mr(3, { mine: true, title: "AB-99 x", notes: 5 })];
  const first = run(issues, mrs);
  assert.equal(first.since, null); assert.equal(first.badge, 0);
  assert.ok([...first.columns.flatMap((c) => c.cards)].every((c) => !c.fresh));
  const seen = { at: NOW - DAY, mrs: { "gitlab:grp/opc!2": { head: "h2", notes: 0 }, "gitlab:grp/opc!3": { head: "h3", notes: 2 } }, issues: ["AB-1"] };
  const b = run(issues, mrs.concat(mr(4, { id: "gitlab:grp/opc!4", head: "h4" })), { seen });
  assert.equal(b.since, NOW - DAY);
  const f = (id) => col(b, id).cards.filter((c) => c.fresh).map((c) => c.key);
  assert.deepEqual(f("review").sort(), ["!1 OPC", "!2 OPC", "!4 OPC"]);
  assert.deepEqual(f("mine"), ["AB-99"]); assert.deepEqual(col(b, "mine").cards[0].note, { key: "tasks.note.comments", params: { n: 3 }, tone: null });
  assert.deepEqual(f("todo"), ["AB-2"]); assert.equal(col(b, "todo").cards[0].note.key, "tasks.note.newTask");
  assert.deepEqual(b.summary, { mrs: 3, comments: 3, tasks: 1 }); assert.equal(b.badge, 5);
  assert.deepEqual(col(b, "review").cards.slice(0, 3).map((c) => c.fresh), [true, true, true]);
  const s = markSeen({ issues, mrs }, NOW);
  assert.equal(s.at, NOW); assert.deepEqual(s.issues, ["AB-1", "AB-2"]); assert.deepEqual(s.mrs["gitlab:grp/opc!3"], { head: "h3", notes: 5 });
});

test("the cap keeps 8 cards and expanded shows all", () => {
  const mrs = Array.from({ length: 11 }, (_, i) => mr(i + 1, { updatedAt: NOW - (i + 1) * 1000 }));
  const b = run([], mrs);
  assert.equal(col(b, "review").cards.length, 8); assert.equal(col(b, "review").more.fresh, 3); assert.equal(col(b, "review").count, 11);
  const e = run([], mrs, { expanded: new Set(["review"]) });
  assert.equal(col(e, "review").cards.length, 11); assert.equal(col(e, "review").more.fresh, 0);
});

test("world filter and the Other world for an unknown prefix", () => {
  const sessions = [{ id: "s", tab: "t", task: "AB-1", review: null, state: "idle", projectId: "shop", lastAt: 1 },
    { id: "g", tab: "t", task: "#7", review: null, state: "idle", projectId: "app", lastAt: 1 }];
  const issues = [issue("AB-5", "В работе"), issue("ZZ-1", "В работе"), issue("me/app#7", "x", { source: "github", repo: "me/app" })];
  const all = run(issues, [mr(1, { mine: true, title: "QQ-3 x" })], { sessions });
  const w = (b, id) => col(b, id).cards.map((c) => [c.key, c.worldId]);
  const byKey = (a, b) => a[0].localeCompare(b[0]);
  assert.deepEqual(w(all, "doing").sort(byKey), [["#7", "prod"], ["AB-5", "work"], ["ZZ-1", null]]);
  assert.equal(col(all, "doing").cards.find((c) => c.key === "AB-5").hue, 305);
  assert.equal(col(all, "mine").cards[0].worldId, "work");
  assert.deepEqual(w(run(issues, [], { sessions, world: "work" }), "doing"), [["AB-5", "work"]]);
  assert.deepEqual(w(run(issues, [], { sessions, world: OTHER }), "doing"), [["ZZ-1", null]]);
  assert.equal(col(run(issues, [], { sessions }), "todo").cards.length, 0);
});

test("repoIndex: folder wins over repos, a shared remote goes to the first project, a missing remote is skipped", () => {
  const cfg = { worlds: [{ id: "w", projects: [
    { id: "a", folder: "/r/a", repos: ["/r/shared", "/r/gone"] }, { id: "b", folder: "/r/b", repos: ["/r/c"] }, { id: "c", folder: "/r/shared2" }] }] };
  const idx = repoIndex(cfg, { "/r/a": "H/G/A", "/r/shared": "H/G/B", "/r/b": "H/G/Shared", "/r/c": "h/g/shared", "/r/shared2": "H/G/Shared.git" });
  assert.deepEqual(idx.byRemote.get("h/g/a"), { projectId: "a", worldId: "w", folder: "/r/a" });
  assert.deepEqual(idx.byRemote.get("h/g/b"), { projectId: "a", worldId: "w", folder: "/r/shared" });
  assert.equal(idx.byRemote.get("h/g/shared").projectId, "b"); assert.equal(idx.byRemote.get("h/g/shared").folder, "/r/b");
  assert.equal(idx.byRemote.size, 3); assert.ok(idx.prefixWorld instanceof Map);
});

test("mrShort: an upper-case suffix after the folder name's last dash (patrons-OPC is OPC), else the repo's last segment", () => {
  assert.equal(mrShort("/r/patrons-OPC", "grp/opc"), "OPC");
  assert.equal(mrShort("/r/Eastley-backend", "me/fw-backend"), "fw-backend");
  assert.equal(mrShort("/r/app", "me/app"), "app");
  assert.equal(mrShort(null, "grp/svc"), "svc");
});

test("github issues with the same number in two repos stay two cards; a session matches by project", () => {
  const a = issue("me/app#7", "", { source: "github", repo: "me/app" });
  const b = issue("me/other#7", "", { source: "github", repo: "me/other" });
  const sessions = [{ id: "g", tab: "t", task: "#7", review: null, state: "idle", projectId: "app", lastAt: 1 }];
  const board = run([a, b], [], { sessions });
  const cards = [...col(board, "doing").cards, ...col(board, "todo").cards];
  assert.deepEqual(cards.map((c) => c.id).sort(), ["issue:me/app#7", "issue:me/other#7"]);
  assert.ok(cards.every((c) => c.key === "#7"));
  const [doing] = col(board, "doing").cards;
  assert.equal(doing.taskKey, "me/app#7"); assert.equal(doing.session.id, "g");
  assert.equal(col(board, "todo").cards[0].taskKey, "me/other#7"); assert.equal(col(board, "todo").cards[0].session, null);
  const full = run([b], [], { sessions: [{ ...sessions[0], task: "me/other#7", projectId: "zzz" }] });
  assert.equal(col(full, "doing").cards.length, 1);
  assert.deepEqual(markSeen({ issues: [a, b], mrs: [] }, 1).issues, ["me/app#7", "me/other#7"]);
});

test("an own task's card title loses a leading task key; others' MR titles stay as they are", async () => {
  const titles = ["AB-12 Loans", "AB-12: Loans", "[AB-12] Loans", "ab-12 - Loans", "(AB-12) — Loans", "Loans AB-12"];
  for (const title of titles) {
    const b = run([], [mr(1, { mine: true, title }), mr(2, { title: "AB-12 Someone's" })]);
    assert.equal(col(b, "mine").cards[0].title, title === "Loans AB-12" ? title : "Loans", title);
    assert.equal(col(b, "review").cards[0].title, "AB-12 Someone's");
  }
  const bare = run([], [mr(1, { mine: true, title: "AB-12" })]);
  assert.equal(col(bare, "mine").cards[0].title, "AB-12", "nothing left after the key: the title stays");
  const { stripKey } = await import("../lib/board-base.js");
  assert.equal(stripKey("AB-123 Other", "AB-12"), "AB-123 Other", "a longer key is not this one");
});

test("reviewed by time: commits after my last look undim, a later comment of mine dims again; without the head's time the heads are compared, with neither it is seen", () => {
  const commented = mr(1, { source: "github", reviewedAt: NOW - 3 * DAY, reviewedHead: null, headAt: NOW - DAY });
  let c = col(run([], [commented]), "review").cards[0];
  assert.equal(c.dim, false, "GitHub: a comment-only review has no head; new commits after it undim the card"); assert.equal(c.action, "review"); assert.equal(c.marks.at(-1).icon, "commit");
  const later = mr(2, { reviewedAt: NOW - DAY / 2, reviewedHead: "old", head: "new", headAt: NOW - DAY });
  c = col(run([], [later]), "review").cards[0];
  assert.equal(c.dim, true, "a review on an older head, new commits, then my comment after them: seen"); assert.deepEqual(c.marks, []);
  assert.equal(col(run([], [mr(3, { reviewedAt: NOW - DAY, reviewedHead: "x", head: "y", headAt: null })]), "review").cards[0].dim, false,
    "no head time: the heads are compared, and another head undims");
  assert.equal(col(run([], [mr(4, { reviewedAt: NOW - DAY, reviewedHead: "h4", headAt: null })]), "review").cards[0].dim, true,
    "no head time and the reviewed head is the head: seen");
  assert.equal(col(run([], [mr(5, { reviewedAt: NOW - DAY, reviewedHead: null, headAt: null })]), "review").cards[0].dim, true,
    "neither a head time nor a reviewed head: seen");
});

test("repos match by host and full path: a GitLab path is not a GitHub repo, a shorter path is not a longer one", () => {
  const cfg = { trackers: { gitlab: { url: "https://git.x.com/" } }, worlds: [{ id: "w", projects: [
    { id: "gh", folder: "/r/gh" }, { id: "deep", folder: "/r/deep" }, { id: "gl", folder: "/r/gl" }] }] };
  const idx = repoIndex(cfg, { "/r/gh": "github.com/nozikov/x", "/r/deep": "git.x.com/other/sub/p", "/r/gl": "git.x.com/grp/q" });
  const b = buildBoard({ issues: [issue("Me/X#1", "", { source: "github", repo: "NOZIKOV/x" })], mrs: [
    mr(1, { id: "gitlab:nozikov/x!1", repo: "nozikov/x" }), mr(2, { id: "gitlab:sub/p!2", repo: "sub/p" }), mr(3, { id: "gitlab:grp/q!3", repo: "Grp/Q" }),
    mr(4, { source: "github", id: "github:grp/q!4", repo: "grp/q" })] }, { config: cfg, index: idx, sessions: [], now: NOW });
  const by = Object.fromEntries(col(b, "review").cards.map((c) => [c.id, c.projectId]));
  assert.deepEqual(by, { "gitlab:nozikov/x!1": null, "gitlab:sub/p!2": null, "gitlab:grp/q!3": "gl", "github:grp/q!4": null });
  assert.equal(col(b, "todo").cards[0].projectId, "gh", "a GitHub repo matches github.com, any case");
  const none = buildBoard({ mrs: [mr(3, { repo: "grp/q" })] }, { config: { worlds: cfg.worlds }, index: repoIndex({ worlds: cfg.worlds }, { "/r/gl": "git.x.com/grp/q" }), sessions: [], now: NOW });
  assert.equal(col(none, "review").cards[0].projectId, "gl", "no GitLab address: a unique whole path under one host still matches");
});

test("no host match: a path under exactly one other host is taken (an ssh alias); two or more: none", () => {
  const cfg = { trackers: { gitlab: { url: "https://git.x.com" } }, worlds: [{ id: "w", projects: [
    { id: "alias", folder: "/r/alias" }, { id: "real", folder: "/r/real" }, { id: "a1", folder: "/r/a1" }, { id: "a2", folder: "/r/a2" }] }] };
  const board = (remotes, repo) => col(buildBoard({ mrs: [mr(1, { repo: repo ?? "Grp/P" })] }, { config: cfg, index: repoIndex(cfg, remotes), sessions: [], now: NOW }), "review").cards[0].projectId;
  assert.equal(board({ "/r/alias": "gitlab-work/grp/p" }), "alias", "an ssh host alias with a unique path");
  assert.equal(board({ "/r/alias": "gitlab-work/grp/p", "/r/real": "git.x.com/grp/p" }), "real", "the host-matching remote wins");
  assert.equal(board({ "/r/a1": "work1/grp/p", "/r/a2": "work2/grp/p" }), null, "two hosts, same path: no project");
  assert.equal(board({ "/r/a1": "work1/other/grp/p" }), null, "a whole path, not a tail of a longer one");
});

test("an own MR without a task key has no button when it has no session; a click on it opens the MR's page", () => {
  const b = run([], [mr(5, { mine: true, title: "cleanup", branch: "chore" })]);
  const c = col(b, "mine").cards[0];
  assert.equal(c.kind, "mr"); assert.equal(c.action, null);
  const page = "https://git.x.com/grp/opc/-/merge_requests/5";
  const keyed = mr(6, { mine: true, title: "AB-44 y", url: "https://git.x.com/grp/opc/-/merge_requests/6" });
  const [plain, task] = ["mr", "task-mrs"].map((kind) => col(run([], [mr(5, { mine: true, title: "cleanup", url: page }), keyed]), "mine").cards.find((x) => x.kind === kind));
  assert.deepEqual([plain.url, plain.action], [page, null]);
  assert.equal(task.action, "start");
  const s = [{ id: "s", tab: "t", task: null, review: null, state: "idle", projectId: "shop", lastAt: 1 }];
  assert.equal(col(run([], [mr(6, { mine: true, title: "AB-33 x" })], { sessions: [{ ...s[0], task: "AB-33" }] }), "mine").cards[0].action, "open");
});

test("Start on a task with MRs in two repos takes the repo and branch of one MR, the main folder's first", () => {
  const svc = mr(2, { mine: true, repo: "grp/svc", id: "gitlab:grp/svc!2", title: "AB-77 svc", branch: "feature/svc" });
  const opc = mr(1, { mine: true, title: "AB-77 opc", branch: "feature/opc" });
  let c = col(run([], [svc, opc]), "mine").cards[0];
  assert.equal(c.repoFolder, "/r/shop-OPC"); assert.equal(c.branch, "feature/opc"); assert.equal(c.projectId, "shop");
  const other = mr(3, { mine: true, repo: "grp/zzz", id: "gitlab:grp/zzz!3", title: "AB-77 zzz", branch: "feature/zzz" });
  c = col(run([], [svc, other]), "mine").cards[0];
  assert.equal(c.repoFolder, "/r/shop-SVC"); assert.equal(c.branch, "feature/svc", "none in the main folder: the first MR, its repo and its branch");
});

test("a fork MR's card has no branch: a fork's branch is not on origin, so the owner types it", () => {
  const b = run([], [mr(1, { fork: true, branch: "feature/AB-55-x" })]);
  const c = col(b, "review").cards[0];
  assert.equal(c.branch, null); assert.equal(c.taskKey, "AB-55", "the key still comes from the branch");
});

test("taskKeyOf: the MR title's key wins over its branch's", () => {
  assert.equal(taskKeyOf(mr(1, { title: "AB-11 x", branch: "feature/AB-22-y" })), "AB-11");
});

test("an own task idle 7 days or more (but not stale) says how long; 6 days says nothing", () => {
  const b = run([], [mr(1, { mine: true, title: "AB-21 a", updatedAt: NOW - 7 * DAY }), mr(2, { mine: true, title: "AB-22 b", updatedAt: NOW - 6 * DAY })]);
  const notes = Object.fromEntries(col(b, "mine").cards.map((c) => [c.key, c.note.key]));
  assert.deepEqual(notes, { "AB-21": "tasks.note.idle", "AB-22": "tasks.note.none" });
});

test("a GitLab under a sub-path: an https remote carries the path, an ssh remote names the host alone; both are its repos", () => {
  const cfg = { trackers: { gitlab: { url: "https://x.com/gitlab/" } }, worlds: [{ id: "w", projects: [
    { id: "https", folder: "/r/https" }, { id: "ssh", folder: "/r/ssh" }, { id: "alias", folder: "/r/alias" }] }] };
  const idx = repoIndex(cfg, { "/r/https": "x.com/gitlab/grp/p", "/r/ssh": "x.com/grp/q", "/r/alias": "work/grp/q" });
  const mrs = [mr(1, { id: "gitlab:grp/p!1", repo: "grp/p" }), mr(2, { id: "gitlab:grp/q!2", repo: "grp/q" })];
  const b = buildBoard({ mrs }, { config: cfg, index: idx, sessions: [], now: NOW });
  assert.deepEqual(Object.fromEntries(col(b, "review").cards.map((c) => [c.id, c.projectId])), { "gitlab:grp/p!1": "https", "gitlab:grp/q!2": "ssh" });
});

test("the summary and the badge count every world; only the columns follow the world filter", () => {
  const seen = { at: NOW - 2 * DAY, mrs: {}, issues: [] };
  const issues = [issue("AB-1", "В работе"), issue("me/app#3", "", { source: "github", repo: "me/app" })];
  const all = run(issues, [mr(1)], { seen });
  const prod = run(issues, [mr(1)], { seen, world: "prod" });
  assert.deepEqual([prod.summary, prod.badge], [all.summary, all.badge]);
  assert.deepEqual(all.summary, { mrs: 1, comments: 0, tasks: 2 });
  assert.notDeepEqual(prod.columns, all.columns);
});

test("a key prefix's world: a session's task first, then an own MR's key; the first one learnt wins", () => {
  const sessions = [{ id: "s", tab: "t", task: "AB-1", review: null, state: "idle", projectId: "app", lastAt: 1 }];
  const mine = mr(1, { mine: true, title: "AB-22 x" });
  const worldOf = (o) => col(run([issue("AB-5", "В работе")], [mine], o), "doing").cards[0].worldId;
  assert.equal(worldOf({ sessions }), "prod");
  assert.equal(worldOf({ sessions: [] }), "work");
});

test("of equally loud sessions the most recent one is opened", () => {
  const s = (id, lastAt) => ({ id, tab: `t${id}`, task: "AB-1", review: null, state: "working", projectId: "shop", lastAt });
  const c = col(run([issue("AB-1", "В работе")], [], { sessions: [s("a", 1), s("b", 9), s("c", 5)] }), "doing").cards[0];
  assert.deepEqual(c.session, { id: "b", tab: "tb" });
});
