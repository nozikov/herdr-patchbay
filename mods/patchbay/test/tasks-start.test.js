import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseConfig } from "../lib/config.js";
import { MESSAGES, fillMessage } from "../lib/trackers.js";
import { buildBoard, repoIndex } from "../lib/tasks.js";
import { prefillFor, cleanPrefill, lastProjectOfWorld, lookupKey, branchFor, findTask, collapse, githubRepoOf } from "../lib/tasks-start.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, language: "ru", defaultAgent: "claude", worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/w/patrons-OPC", repos: ["~/w/patrons-SVC"] } ] },
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "backend", name: "backend", type: "code-product", folder: "~/w/backend" },
    { id: "web", name: "web", type: "code-product", folder: "~/w/web" } ] } ] }), HOME);
const OPC = `${HOME}/w/patrons-OPC`, SVC = `${HOME}/w/patrons-SVC`;
const card = (o) => ({ id: "issue:AB-2046", kind: "issue", key: "AB-2046", taskKey: "AB-2046", title: "Обращение читателя: каталог, абонемент",
  url: "https://jira.x/browse/AB-2046", projectId: null, repoFolder: null, branch: null, worldId: "sh", ...o });
const opts = (o = {}) => ({ config: CFG, lang: "ru", lastProjectOfWorld: () => null, ...o });

test("prefill start: Jira task with no project leaves the project empty and puts the branch in the message for a main-folder project", () => {
  const p = prefillFor(card({ title: "[Support] Loan limits" }), "start", opts());
  assert.equal(p.name, "Loan limits", "a leading [TAG] is cut");
  assert.equal(p.projectId, null);
  assert.equal(p.repo, null);
  assert.equal(p.task, "AB-2046");
  assert.equal(p.branch, "feature/AB-2046-loan-limits");
  assert.equal(p.where, "project");
  assert.equal(p.existing, false);
  assert.equal(p.review, null);
  assert.equal(p.message, "https://jira.x/browse/AB-2046");
  assert.equal(prefillFor(card(), "start", opts()).branch, "feature/AB-2046", "a Russian title: no letters for the slug, the branch is the key alone");
  const own = { ...CFG, trackers: { ...CFG.trackers, messages: { ...CFG.trackers.messages, start: "Do {key} on {branch}" } } };
  assert.equal(prefillFor(card({ title: "X" }), "start", opts({ config: own })).message, "Do AB-2046 on feature/AB-2046-x", "the owner's own message wins over the default");
  const gh = prefillFor(card({ id: "issue:fw/backend#553", key: "#553", taskKey: "Eastley/backend#553", title: "CSV export", projectId: "backend",
    repoFolder: `${HOME}/w/backend`, worldId: "fw", url: "https://github.com/Eastley/backend/issues/553" }), "start", opts());
  assert.equal(gh.branch, "553-csv-export", "a GitHub issue: <number>-<slug>");
  assert.equal(gh.where, "worktree", "a worktree project's issue: the project's own where");
  assert.equal(gh.task, "#553");
  assert.equal(gh.projectId, "backend");
  assert.equal(gh.repo, `${HOME}/w/backend`);
  assert.equal(gh.existing, false);
  assert.equal(gh.message, "https://github.com/Eastley/backend/issues/553");
  assert.equal("messages" in gh, false);
  const mine = prefillFor(card({ id: "task:AB-12", kind: "task-mrs", key: "AB-12", taskKey: "AB-12", title: "Limits", projectId: "patrons",
    repoFolder: OPC, branch: "feature/AB-12-limits" }), "start", opts());
  assert.equal(mine.branch, "feature/AB-12-limits", "own MRs of one task: their branch");
  assert.equal(mine.projectId, "patrons");
  assert.equal(mine.where, "project");
  assert.equal(mine.existing, true, "own MRs of one task: the branch checked out as it is");
});

test("prefill review: worktree on the author's branch from the MR's repo, review id set, no new branch", () => {
  const p = prefillFor(card({ id: "gitlab:shop/svc!1236", kind: "mr", key: "!1236 SVC", taskKey: "AB-2038", title: "AB-2038: add due_date_hold support",
    url: "https://gl.x/shop/svc/-/merge_requests/1236", projectId: "patrons", repoFolder: SVC, branch: "feature/AB-2038-ident" }), "review", opts({ lang: "en" }));
  assert.equal(p.name, "Review !1236: add due_date_hold support");
  assert.equal(p.projectId, "patrons");
  assert.equal(p.repo, SVC);
  assert.equal(p.where, "worktree");
  assert.equal(p.branch, "feature/AB-2038-ident");
  assert.equal(p.existing, true);
  assert.equal(p.review, "gitlab:shop/svc!1236");
  assert.equal(p.task, "AB-2038");
  assert.equal(p.message, fillMessage(CFG.trackers.messages.review, { key: "!1236", title: "AB-2038: add due_date_hold support",
    url: "https://gl.x/shop/svc/-/merge_requests/1236", branch: "feature/AB-2038-ident" }));
  const far = prefillFor(card({ id: "github:x/y!7", kind: "mr", key: "!7 y", taskKey: null, title: "Fix", projectId: null, repoFolder: null,
    branch: "fix-it", worldId: null }), "review", opts());
  assert.equal(far.projectId, null, "a repo not on this machine: no project"); assert.equal(far.repo, null, "a repo not on this machine: no repo");
  assert.equal(far.existing, true, "a repo not on this machine: the review stays a checkout of the author's branch"); assert.equal(far.where, "worktree");
  assert.equal(far.name, "Ревью !7: Fix");
  for (const branch of [null, "-rf", "a..b"]) {
    const nb = prefillFor(card({ id: "gitlab:p!8", kind: "mr", key: "!8 OPC", title: "X", projectId: "patrons", repoFolder: OPC, branch }), "review", opts());
    assert.equal(nb.existing, true, `${branch}: the author's branch unknown or not one git takes is still a checkout, never a new branch`);
    assert.equal(nb.branch, null, `${branch}: the branch left to the owner`); assert.equal(nb.where, "worktree");
  }
  assert.equal(p.messages, undefined, "a review has one text");
  const fmr = { source: "gitlab", id: "gitlab:shop/opc!9", iid: 9, repo: "shop/opc", title: "AB-91 fork", url: "https://gl.x/9", author: "eve", mine: false,
    draft: false, fork: true, branch: "feature/AB-91", updatedAt: 1, notes: 0, head: "h", headAt: null, reviewedAt: null, reviewedHead: null };
  const fcfg = { ...CFG, trackers: { ...CFG.trackers, gitlab: { url: "https://gl.x" } } };
  const fcard = buildBoard({ mrs: [fmr] }, { config: fcfg, index: repoIndex(fcfg, { [OPC]: "gl.x/shop/opc" }), sessions: [], now: 2 }).columns.find((c) => c.id === "review").cards[0];
  const fp = prefillFor(fcard, "review", opts({ config: fcfg }));
  assert.equal(fp.branch, null, "a fork MR's card has no branch, so the owner types it (the window's no-branch error until then)"); assert.equal(fp.existing, true); assert.equal(fp.where, "worktree"); assert.equal(fp.repo, OPC);
});

test("prefill estimate: main folder, no branch, last project of the world", () => {
  const p = prefillFor(card({ id: "issue:AB-2051", key: "AB-2051", taskKey: "AB-2051", title: "Формуляры читателей", url: "https://jira.x/browse/AB-2051" }), "estimate",
    opts({ lastProjectOfWorld: (w) => (w === "sh" ? "patrons" : null) }));
  assert.equal(p.name, "Оценка: Формуляры читателей");
  assert.equal(p.projectId, "patrons");
  assert.equal(p.where, "project");
  assert.equal(p.branch, null);
  assert.equal(p.existing, false);
  assert.equal(p.task, "AB-2051");
  assert.equal(p.message, fillMessage(MESSAGES.ru.estimate, { key: "AB-2051", title: "Формуляры читателей", url: "https://jira.x/browse/AB-2051" }));
  assert.equal(prefillFor(card({ projectId: "backend" }), "estimate", opts({ lastProjectOfWorld: () => "patrons" })).projectId, "backend", "the card's own project wins");
  assert.equal(prefillFor(card(), "estimate", opts()).projectId, null, "no project anywhere: none");
  const store = { records: {
    a: { projectId: "backend", shownAt: 500 }, b: { projectId: "patrons", liveAt: 100 }, c: { projectId: "patrons", shownAt: 300 },
    d: { projectId: "gone", shownAt: 900 }, e: { shownAt: 999 } } };
  assert.equal(lastProjectOfWorld(store, CFG, "sh"), "patrons", "lastProjectOfWorld over the store: the most recently seen record whose project is in that world");
  assert.equal(lastProjectOfWorld(store, CFG, "fw"), "backend");
  assert.equal(lastProjectOfWorld(store, CFG, "nope"), null);
  assert.equal(lastProjectOfWorld(null, CFG, "sh"), null);
});

test("cleanPrefill: everything from outside is checked field by field", () => {
  const good = { name: "n", projectId: "patrons", where: "worktree", task: "AB-1", branch: "feature/AB-1", message: "a\nb", repo: SVC, existing: true, review: "gitlab:p!1", dropIdea: "i1", idea: "i1",
  };
  assert.deepEqual(cleanPrefill(good, CFG), good);
  assert.equal("messages" in cleanPrefill({ ...good, messages: { project: "p", worktree: "w" } }, CFG), false);
  assert.equal(cleanPrefill(null, CFG), null);
  assert.equal(cleanPrefill("x", CFG), null);
  const bad = cleanPrefill({ name: "x".repeat(300), projectId: "nope", where: "elsewhere", task: 5, branch: "-rf", message: "m".repeat(5000),
    repo: "/etc", existing: "yes", review: "r".repeat(500) }, CFG);
  assert.equal(bad.name.length, 200);
  assert.equal(bad.projectId, null, "an unknown project is no project");
  assert.equal(bad.where, "project");
  assert.equal(bad.task, "");
  assert.equal(bad.branch, null, "not a branch git takes");
  assert.equal(bad.message.length, 4000);
  assert.equal(bad.repo, null);
  assert.equal(bad.existing, false);
  assert.equal(bad.review, null);
  assert.equal(bad.idea, null);
  assert.equal(cleanPrefill({ ...good, idea: "i".repeat(65) }, CFG).idea, null, "an idea id over 64 chars is dropped");
  assert.equal(cleanPrefill({ ...good, idea: "" }, CFG).idea, null);
  assert.equal(cleanPrefill({ ...good, repo: `${HOME}/w/backend` }, CFG).repo, null, "a folder of another project is dropped");
});

test("lookupKey, branchFor, findTask, collapse", () => {
  assert.deepEqual(lookupKey("ab-2046 "), { kind: "jira", key: "AB-2046" });
  assert.deepEqual(lookupKey("#553"), { kind: "github", n: 553 });
  assert.equal(lookupKey("hello"), null);
  assert.equal(lookupKey("A-1"), null);
  assert.equal(branchFor("AB-7", "Ship out"), "feature/AB-7-ship-out");
  assert.equal(branchFor("#12", "Ship out"), "12-ship-out");
  assert.ok(branchFor("AB-7", "word ".repeat(40)).length <= 60, "a long title is cut");
  assert.ok(!branchFor("AB-7", "word ".repeat(40)).endsWith("-"));
  const snap = { issues: [{ key: "AB-7", title: "Seven", url: "https://j/AB-7" }, { key: "Eastley/backend#553", title: "CSV", url: "https://g/553" }],
    mrs: [{ id: "gitlab:p!3", title: "AB-90: Nine", url: "https://gl/3", branch: "feature/AB-90-x" }], remotes: { map: { [`${HOME}/w/backend`]: "github.com/eastley/backend" } } };
  assert.deepEqual(findTask(snap, { kind: "jira", key: "AB-7" }), { title: "Seven", url: "https://j/AB-7" });
  assert.deepEqual(findTask(snap, { kind: "jira", key: "AB-90" }), { title: "Nine", url: "https://gl/3" });
  assert.deepEqual(findTask(snap, { kind: "github", n: 553 }, "eastley/backend"), { title: "CSV", url: "https://g/553" });
  assert.equal(findTask(snap, { kind: "jira", key: "AB-1" }), null);
  assert.equal(collapse("a\n\nb\n"), "a b");
  assert.equal(githubRepoOf(CFG, "backend", { [`${HOME}/w/backend`]: "github.com/Eastley/backend" }), "Eastley/backend");
  assert.equal(githubRepoOf(CFG, "backend", { [`${HOME}/w/backend`]: "github.com/../x" }), null);
  assert.equal(githubRepoOf(CFG, "backend", { [`${HOME}/w/backend`]: "gitlab.x/a/b" }), null);
});

test("prefillFor and cleanPrefill is byte-equal to the base over its seeded inputs", async () => {
  const { snapshot } = await import("./tasks-start-snapshot.mjs");
  const base = JSON.parse(readFileSync(new URL("./fixtures/tasks-prefill-json.json", import.meta.url), "utf8"));
  const now = snapshot();
  for (const k of Object.keys(base)) {
    assert.equal(now[k].length, base[k].length, k);
    now[k].forEach((v, i) => assert.equal(v, base[k][i], `${k} case ${i}`));
  }
});

test("start, review and estimate: the first message is the card's link; one text for both places", () => {
  const cards = { start: card(), review: card({ id: "gitlab:shop/svc!1236", kind: "mr", key: "!1236 SVC", taskKey: "AB-2038", title: "AB-2038: x",
    url: "https://gl.x/shop/svc/-/merge_requests/1236", projectId: "patrons", repoFolder: SVC, branch: "feature/AB-2038-ident" }), estimate: card() };
  for (const action of ["start", "review", "estimate"]) {
    const p = prefillFor(cards[action], action, opts());
    assert.equal(p.message, cards[action].url, action);
    assert.equal("messages" in p, false, action);
  }
});

test("an empty template gives an empty first message, not the built-in text", () => {
  const own = { ...CFG, trackers: { ...CFG.trackers, messages: { ...CFG.trackers.messages, start: "" } } };
  assert.equal(prefillFor(card(), "start", opts({ config: own })).message, "");
});

test("a card without a link and the default template: an empty first message", () => {
  assert.equal(prefillFor(card({ url: "" }), "start", opts()).message, "");
});

test("the owner's own start text serves the project folder and the worktree alike", () => {
  const own = { ...CFG, trackers: { ...CFG.trackers, messages: { ...CFG.trackers.messages, start: "Do {key} on {branch}" } } };
  for (const projectId of ["patrons", "backend"]) {
    const p = prefillFor(card({ projectId }), "start", opts({ config: own }));
    assert.equal(p.message, `Do ${p.task} on ${p.branch}`, projectId);
  }
});

test("branchFor: the title's part is at most 40 characters, cut at a dash; a title without Latin letters or digits gives the key alone", () => {
  assert.equal(branchFor("AB-7", "a".repeat(40)), `feature/AB-7-${"a".repeat(40)}`);
  assert.equal(branchFor("AB-7", "a".repeat(41)), `feature/AB-7-${"a".repeat(40)}`);
  assert.equal(branchFor("AB-7", `${"a".repeat(20)} ${"b".repeat(25)}`), `feature/AB-7-${"a".repeat(20)}`);
  assert.equal(branchFor("#553", "Отчёт"), "553");
  assert.equal(branchFor("AB-7", "Отчёт"), "feature/AB-7");
});

test("githubRepoOf: an owner or name of dots alone is refused, as it would climb the API path", () => {
  for (const remote of ["github.com/./x", "github.com/o/..", "github.com/.../x"]) {
    assert.equal(githubRepoOf(CFG, "backend", { [`${HOME}/w/backend`]: remote }), null, remote);
  }
  assert.equal(githubRepoOf(CFG, "backend", { [`${HOME}/w/backend`]: "github.com/o/.x" }), "o/.x");
});

test("findTask: a GitHub number is the issue of the repo, else its PR", () => {
  const snap = { issues: [{ key: "o/other#5", title: "Elsewhere", url: "u0" }], mrs: [{ id: "github:O/N!5", title: "The PR", url: "u1" }] };
  assert.deepEqual(findTask(snap, { kind: "github", n: 5 }, "o/n"), { title: "The PR", url: "u1" });
  assert.equal(findTask(snap, { kind: "github", n: 5 }, null), null);
  const both = { issues: [{ key: "o/n#5", title: "The issue", url: "u2" }], mrs: snap.mrs };
  assert.deepEqual(findTask(both, { kind: "github", n: 5 }, "O/N"), { title: "The issue", url: "u2" });
});

test("cleanPrefill keeps a resume only with an agent the history resumes and a session id; otherwise the prefill has none", () => {
  const id = "0b6e4f1a-2c3d-4e5f-8a9b-1c2d3e4f5a6b";
  assert.deepEqual(cleanPrefill({ resume: { agent: "codex", id, extra: 1 } }, CFG).resume, { agent: "codex", id });
  for (const resume of [{ agent: "gemini", id }, { agent: "claude", id: "-x" }, { agent: "claude" }, "claude", null]) {
    assert.equal("resume" in cleanPrefill({ resume }, CFG), false, JSON.stringify(resume));
  }
});
