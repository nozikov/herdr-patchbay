import { test } from "node:test";
import assert from "node:assert/strict";
import { repoIndex, buildBoard, queryWords, cardMatches } from "../lib/tasks.js";

const DAY = 86400000;
const NOW = 100 * DAY;
const CFG = { trackers: { gitlab: { url: "https://git.x.com" } }, worlds: [
  { id: "work", name: "Work", hue: 305, projects: [{ id: "shop", name: "shop", type: "code-work", folder: "/r/shop-OPC" }] },
  { id: "prod", name: "Prod", hue: 250, projects: [{ id: "app", name: "app", type: "code-product", folder: "/r/app" }] } ] };
const REMOTES = { "/r/shop-OPC": "git.x.com/grp/opc", "/r/app": "github.com/me/app" };
const issue = (key, status, o = {}) => ({ source: "jira", key, title: `t ${key}`, url: `u/${key}`, status, type: "Task", parent: null, repo: null, updatedAt: NOW - DAY, createdAt: NOW - 5 * DAY, ...o });
const mr = (iid, o = {}) => ({ source: "gitlab", id: `gitlab:grp/opc!${iid}`, iid, repo: "grp/opc", title: `m${iid}`, url: `u/!${iid}`, author: "bob", mine: false,
  draft: false, branch: `b${iid}`, updatedAt: NOW - DAY, notes: 0, head: `h${iid}`, headAt: NOW - DAY, reviewedAt: null, reviewedHead: null, ...o });
const run = (issues, mrs, o = {}) => buildBoard({ issues, mrs, seen: o.seen ?? { at: null, mrs: {}, issues: [] } }, { config: CFG, index: repoIndex(CFG, REMOTES), sessions: [], now: NOW, world: null, expanded: new Set(), ...o });
const col = (b, id) => b.columns.find((c) => c.id === id);
const keys = (b, id) => col(b, id).cards.map((c) => c.key);
const backlog = (n) => Array.from({ length: n }, (_, i) => issue(`AB-${i + 1}`, "Backlog"));

test("a query keeps only matching cards, hidden ones included, and counts the matches", () => {
  const issues = backlog(10);
  issues[4] = issue("AB-5", "Backlog", { title: "Выдача: поэзи" });
  const old = mr(1, { title: "поэзи старый", updatedAt: NOW - 20 * DAY });
  const b = run(issues, [old], { query: "поэзи" });
  assert.deepEqual(keys(b, "todo"), ["AB-5"]);
  assert.equal(col(b, "todo").count, 1);
  assert.deepEqual(col(b, "todo").more, { fresh: 0, old: 0, blocked: 0, rest: 0 });
  assert.deepEqual(keys(b, "review"), ["!1 OPC"]);
  assert.equal(b.searching, true);
});

test("case and keys: ПОЭЗИ finds Поэзию, ab-202 finds AB-2027, a status and an MR label match", () => {
  const issues = [issue("AB-2027", "Backlog", { title: "Полка под Поэзию" }), issue("AB-1", "Ready to Dev")];
  const mine = mr(3, { mine: true, title: "AB-99 something" });
  const found = (query) => {
    const b = run(issues, [mine], { query });
    return [...col(b, "todo").cards, ...col(b, "mine").cards].map((c) => c.key);
  };
  assert.deepEqual(found("ПОЭЗИ"), ["AB-2027"]);
  assert.deepEqual(found("ab-202"), ["AB-2027"]);
  assert.deepEqual(found("ready"), ["AB-1"]);
  assert.deepEqual(found("!3 opc"), ["AB-99"]);
});

test("all words must match", () => {
  const issues = [issue("AB-1", "Backlog", { title: "Поэзия лимит" }), issue("AB-2", "Backlog", { title: "Поэзия" }), issue("AB-3", "Backlog", { title: "лимит" })];
  assert.deepEqual(keys(run(issues, [], { query: "поэзи лимит" }), "todo"), ["AB-1"]);
});

test("a task in a status outside the columns is found in todo, and gone again without a query", () => {
  const issues = [issue("AB-1", "Готово к тестированию", { title: "Готовность" }), issue("AB-2", "Backlog")];
  assert.deepEqual(keys(run(issues, [], { query: "готов" }), "todo"), ["AB-1"]);
  assert.deepEqual(keys(run(issues, []), "todo"), ["AB-2"]);
});

test("summary and badge while searching equal the plain board's, unmapped statuses and parent hiding included", () => {
  const seen = { at: NOW - 2 * DAY, mrs: {}, issues: [] };
  const issues = [issue("AB-1", "Backlog"), issue("AB-2", "Готово к тестированию"),
    issue("AB-3", "Backlog", { type: "Epic" }), issue("AB-4", "Готово к тестированию", { parent: "AB-3" })];
  const plain = run(issues, [], { seen });
  const searched = run(issues, [], { seen, query: "ab" });
  assert.ok(plain.badge > 0 && plain.summary.tasks > 0);
  assert.deepEqual(searched.summary, plain.summary);
  assert.equal(searched.badge, plain.badge);
  assert.deepEqual(keys(searched, "todo").sort(), ["AB-1", "AB-2", "AB-3", "AB-4"]);
});

test("a blank query is the ordinary board", () => {
  const issues = backlog(12);
  const plain = run(issues, [mr(1)]);
  const blank = run(issues, [mr(1)], { query: "   " });
  assert.equal(blank.searching, false);
  assert.deepEqual(blank, { ...plain, searching: false });
});

test("the world filter still applies while searching", () => {
  const gh = { source: "github", key: "me/app#4", title: "поэзи app", url: "u", status: null, type: "issue", parent: null, repo: "me/app", updatedAt: NOW - DAY };
  const issues = [issue("AB-1", "Backlog", { title: "поэзи jira" }), gh];
  const b = run(issues, [], { query: "поэзи", world: "prod" });
  assert.deepEqual(keys(b, "todo"), ["#4"]);
});

test("queryWords lowercases and drops blanks; cardMatches reads key, taskKey, title, status and MR labels", () => {
  assert.deepEqual(queryWords("  Поэзи   ЛИМИТ "), ["поэзи", "лимит"]);
  assert.deepEqual(queryWords(undefined), []);
  const card = { key: "#4", taskKey: "me/app#4", title: "T", meta: { status: "Backlog" }, mrs: [{ label: "!1 OPC" }] };
  assert.equal(cardMatches(card, ["me/app", "opc"]), true);
  assert.equal(cardMatches(card, ["nope"]), false);
});
