import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-io-epics-"));
after(() => rmSync(dir, { recursive: true }));
const realFetch = globalThis.fetch;
const never = () => new Promise(() => {});
const instant = async () => {};
const reply = (status, body) => ({ status, ok: status < 300, text: async () => JSON.stringify(body), json: async () => body });
const TOKEN = "tok-jira-secret-1";
const BASE = "https://jira.x.com";
let token, fetched, jiraAnswer, ghAnswer;

beforeEach(() => {
  resetHost({ appHome: dir, home: "/Users/me" });
  token = TOKEN; fetched = [];
  jiraAnswer = () => reply(404, {});
  ghAnswer = () => ({ code: 1, stdout: "", stderr: "boom" });
  globalThis.fetch = async (url, init) => { fetched.push([url, init]); return jiraAnswer(url); };
  H.exec = (cmd, args) => {
    if (cmd === "security") return token === null ? { code: 44, stdout: "", stderr: "" } : { code: 0, stdout: `${token}\n`, stderr: "" };
    if (cmd === "gh") return ghAnswer(args);
    return { code: 1, stdout: "", stderr: "" };
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const config = (epics, jira = { url: `${BASE}/` }) => ({ trackers: { jira, epics } });
const ghIssue = (n, o = {}) => ({ number: n, title: `t${n}`, url: `https://github.com/o/r/issues/${n}`, state: "OPEN", updatedAt: "2026-11-01T00:00:00Z",
  body: "", repository: { nameWithOwner: "o/r" }, assignees: { nodes: [] }, blockedBy: { nodes: [] }, ...o });
const ghEpic = (nodes) => ({ code: 0, stderr: "", stdout: JSON.stringify({ data: { viewer: { login: "me" },
  repository: { issue: { title: "Epic: big", url: "https://github.com/o/r/issues/4", state: "OPEN", subIssues: { nodes } } } } }) });
const jiraIssue = (key, o = {}) => ({ key, fields: { summary: `s ${key}`, status: { name: "Open", statusCategory: { key: "new" } },
  issuetype: { name: "Story" }, assignee: { name: "me" }, updated: "2026-11-01T00:00:00.000+0000", issuelinks: [], ...o } });
const prevEpic = (ref, key, source) => ({ ref, source, key, title: "old", url: "old-url", at: 1, error: null, items: [{ key: "X-1", title: "kept" }] });
const routeJira = (routes) => (url) => {
  for (const [part, body] of routes) if (url.includes(part)) return typeof body === "function" ? body() : reply(200, body);
  return reply(404, {});
};

test("fetchEpics: no sleep is refused, no pinned epics ask nothing", async () => {
  await assert.rejects(() => io.fetchEpics(config(["jira:AB-1"]), { now: 5 }), TypeError);
  assert.deepEqual(await io.fetchEpics(config([]), { now: 5, sleep: never }), {});
  assert.deepEqual(await io.fetchEpics({}, { now: 5, sleep: never }), {});
  assert.deepEqual([fetched.length, H.execs.length], [0, 0]);
});

test("fetchEpics: one epic fails and another succeeds, the failed one keeps its previous items with the error, never the token", async () => {
  ghAnswer = () => ghEpic([ghIssue(5), ghIssue(6, { state: "CLOSED" })]);
  jiraAnswer = () => reply(401, { message: `bad token ${TOKEN}` });
  const prev = { "jira:AB-1": prevEpic("jira:AB-1", "AB-1", "jira") };
  const out = await io.fetchEpics(config(["github:o/r#4", "jira:AB-1"]), { now: 9, sleep: never, prev });
  assert.deepEqual(Object.keys(out).sort(), ["github:o/r#4", "jira:AB-1"]);
  const gh = out["github:o/r#4"];
  assert.deepEqual([gh.source, gh.key, gh.title, gh.at, gh.error], ["github", "o/r#4", "Epic: big", 9, null]);
  assert.deepEqual(gh.items.map((i) => [i.key, i.done]), [["o/r#5", false], ["o/r#6", true]]);
  const jr = out["jira:AB-1"];
  assert.deepEqual([jr.title, jr.url, jr.at, jr.items], ["old", "old-url", 9, prev["jira:AB-1"].items]);
  assert.match(jr.error, /token rejected \(401\)/);
  assert.ok(!JSON.stringify(out).includes(TOKEN), "the token never reaches the result");
  const ghCall = H.execs.find(([c]) => c === "gh");
  assert.match(ghCall[1].at(-1), /owner: "o", name: "r"\) \{ issue\(number: 4\)/);
});

test("fetchEpics: a failure without a cached epic gives an empty epic with the error", async () => {
  ghAnswer = () => ({ code: 1, stdout: "", stderr: "To get started with GitHub CLI, please run: gh auth login" });
  const out = await io.fetchEpics(config(["github:o/r#4"]), { now: 9, sleep: never });
  assert.deepEqual(out["github:o/r#4"], { ref: "github:o/r#4", source: "github", key: "o/r#4", title: "", url: "", items: [], at: 9,
    error: "gh is not signed in" });
});

test("fetchEpics: an answer without the issue keeps the cached items instead of emptying them", async () => {
  ghAnswer = () => ({ code: 0, stderr: "", stdout: JSON.stringify({ data: { viewer: { login: "me" }, repository: { issue: null } } }) });
  const prev = { "github:o/r#4": prevEpic("github:o/r#4", "o/r#4", "github") };
  const out = await io.fetchEpics(config(["github:o/r#4"]), { now: 9, sleep: never, prev });
  assert.deepEqual(out["github:o/r#4"].items, prev["github:o/r#4"].items);
  assert.equal(out["github:o/r#4"].error, "not found");
});

test("fetchEpics: a Jira epic reads its stories and their subtasks; the token and the user are asked once per call", async () => {
  jiraAnswer = routeJira([
    ["/myself", { name: "me" }],
    ["/issue/AB-1?", { fields: { summary: "Epic one" } }],
    ["/issue/AB-2?", { fields: { summary: "Epic two" } }],
    [encodeURIComponent("parent in (AB-10)"), { issues: [jiraIssue("AB-11", { parent: { key: "AB-10" }, assignee: { name: "bob" } })] }],
    [encodeURIComponent('"Epic Link"=AB-1'), { issues: [jiraIssue("AB-10")] }],
    [encodeURIComponent('"Epic Link"=AB-2'), { issues: [] }],
  ]);
  const out = await io.fetchEpics(config(["jira:AB-1", "jira:AB-2"]), { now: 9, sleep: never });
  const one = out["jira:AB-1"];
  assert.deepEqual([one.title, one.url, one.error, one.at], ["Epic one", `${BASE}/browse/AB-1`, null, 9]);
  assert.deepEqual(one.items.map((i) => [i.key, i.parent, i.assignee]), [["AB-10", null, { name: "me", me: true }], ["AB-11", "AB-10", { name: "bob", me: false }]]);
  assert.deepEqual([out["jira:AB-2"].title, out["jira:AB-2"].items], ["Epic two", []]);
  assert.equal(fetched.filter(([u]) => u.includes("/myself")).length, 1);
  assert.equal(H.execs.filter(([c]) => c === "security").length, 1);
  assert.ok(fetched.every(([, init]) => init.headers.Authorization === `Bearer ${TOKEN}`));
  assert.ok(!fetched.some(([u]) => u.includes("parent%20in%20()")), "no subtask request for an epic without stories");
});

test("fetchEpics: the Epic Link field is found by its type, asked once per call, and the stories are searched by its number", async () => {
  jiraAnswer = routeJira([
    ["/field", [{ id: "customfield_10101", name: "Ссылка на эпик", schema: { custom: "com.pyxis.greenhopper.jira:gh-epic-link" } }]],
    ["/myself", { name: "me" }],
    ["/issue/AB-1?", { fields: { summary: "Epic one" } }],
    ["/issue/AB-2?", { fields: { summary: "Epic two" } }],
    [encodeURIComponent("parent in (AB-10)"), { issues: [] }],
    [encodeURIComponent("cf[10101]=AB-1"), { issues: [jiraIssue("AB-10")] }],
    [encodeURIComponent("cf[10101]=AB-2"), { issues: [] }],
  ]);
  const out = await io.fetchEpics(config(["jira:AB-1", "jira:AB-2"]), { now: 9, sleep: never });
  assert.deepEqual(out["jira:AB-1"].items.map((i) => i.key), ["AB-10"]);
  assert.equal(out["jira:AB-2"].error, null);
  assert.equal(fetched.filter(([u]) => u.endsWith("/field")).length, 1);
  assert.ok(!fetched.some(([u]) => u.includes(encodeURIComponent('"Epic Link"'))));
});

test("fetchEpics: when the field list cannot be read the stories are searched by the field's English name", async () => {
  jiraAnswer = routeJira([
    ["/field", () => reply(500, {})],
    ["/issue/AB-1?", { fields: { summary: "Epic one" } }],
    [encodeURIComponent("parent in (AB-10)"), { issues: [] }],
    [encodeURIComponent('"Epic Link"=AB-1'), { issues: [jiraIssue("AB-10")] }],
  ]);
  const out = await io.fetchEpics(config(["jira:AB-1"]), { now: 9, sleep: never });
  assert.deepEqual([out["jira:AB-1"].error, out["jira:AB-1"].items.map((i) => i.key)], [null, ["AB-10"]]);
});

test("fetchEpics: a Jira epic without a token or a Jira url is an error, and nothing is asked", async () => {
  token = null;
  const out = await io.fetchEpics(config(["jira:AB-1"]), { now: 9, sleep: never });
  assert.equal(out["jira:AB-1"].error, "not connected");
  token = TOKEN;
  const noUrl = await io.fetchEpics(config(["jira:AB-1"], {}), { now: 9, sleep: never });
  assert.equal(noUrl["jira:AB-1"].error, "not connected");
  assert.equal(fetched.length, 0);
});

test("fetchEpics: a request that never answers is cut and reported as timed out", async () => {
  globalThis.fetch = never;
  ghAnswer = never;
  const out = await io.fetchEpics(config(["jira:AB-1", "github:o/r#4"]), { now: 9, sleep: instant });
  assert.deepEqual([out["jira:AB-1"].error, out["github:o/r#4"].error], ["timed out", "timed out"]);
});

const ghList = (nodes) => ({ code: 0, stderr: "", stdout: JSON.stringify({ data: { search: { nodes } } }) });
const listRoutes = (o = {}) => routeJira([
  ["/field", o.field ?? [{ id: "customfield_1", name: "Epic Link" }]],
  [encodeURIComponent("key in (AB-1,AB-2)"), { issues: [{ key: "AB-1", fields: { summary: "Jira one" } }, { key: "AB-2", fields: { summary: "Jira two" } }] }],
  [encodeURIComponent("assignee=currentUser()"), o.mine ?? { issues: [{ key: "AB-5", fields: { customfield_1: "AB-1" } }, { key: "AB-6", fields: { customfield_1: "AB-2" } }] }],
]);

test("fetchEpicList: GitHub and Jira lists are merged", async () => {
  ghAnswer = () => ghList([{ number: 4, title: "Gh epic", url: "https://github.com/o/r/issues/4", repository: { nameWithOwner: "o/r" } }]);
  jiraAnswer = listRoutes();
  const out = await io.fetchEpicList(config([]), { sleep: never });
  assert.equal(out.error, null);
  assert.deepEqual(out.items.map((i) => [i.ref, i.title]), [["github:o/r#4", "Gh epic"], ["jira:AB-1", "Jira one"], ["jira:AB-2", "Jira two"]]);
  assert.match(fetched.find(([u]) => u.includes("currentUser"))[0], /fields=customfield_1/);
});

test("fetchEpicList: a source without connection contributes nothing and no error", async () => {
  ghAnswer = () => ({ code: 1, stdout: "", stderr: "please run: gh auth login" });
  token = null;
  assert.deepEqual(await io.fetchEpicList(config([]), { sleep: never }), { items: [], error: null });
  assert.equal(fetched.length, 0);
  assert.deepEqual(await io.fetchEpicList({}, { sleep: never }), { items: [], error: null });
});

test("fetchEpicList: a failing source gives its error, the other one its items", async () => {
  ghAnswer = () => ghList([{ number: 4, title: "Gh epic", url: "u", repository: { nameWithOwner: "o/r" } }]);
  jiraAnswer = () => reply(500, { message: `oops ${TOKEN}` });
  const out = await io.fetchEpicList(config([]), { sleep: never });
  assert.deepEqual(out.items.map((i) => i.ref), ["github:o/r#4"]);
  assert.match(out.error, /server error \(500\)/);
  assert.ok(!out.error.includes(TOKEN));
  jiraAnswer = listRoutes({ field: [] });
  assert.match((await io.fetchEpicList(config([]), { sleep: never })).error, /Epic Link/);
});
