import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-io-detail-"));
after(() => rmSync(dir, { recursive: true }));
const realFetch = globalThis.fetch;
const never = () => new Promise(() => {});
const instant = async () => {};
const reply = (status, body) => ({ status, ok: status < 300, text: async () => JSON.stringify(body), json: async () => body });
const TOKEN = "tok-secret-detail-9";
let tokens, fetched, answer, ghAnswer;

beforeEach(() => {
  resetHost({ appHome: dir, home: "/Users/me" });
  tokens = { jira: TOKEN, gitlab: TOKEN }; fetched = [];
  answer = () => reply(404, {});
  ghAnswer = () => ({ code: 1, stdout: "", stderr: "boom" });
  globalThis.fetch = async (url, init) => { fetched.push([url, init]); return answer(url); };
  H.exec = (cmd, args) => {
    if (cmd === "security") {
      const t = tokens[args[args.indexOf("-a") + 1]];
      return t == null ? { code: 44, stdout: "", stderr: "" } : { code: 0, stdout: `${t}\n`, stderr: "" };
    }
    if (cmd === "gh") return ghAnswer(args);
    return { code: 1, stdout: "", stderr: "" };
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const config = { trackers: { jira: { url: "https://jira.x.com/" }, gitlab: { url: "https://gl.x.com" } } };
const ISSUE = { source: "github", kind: "issue", key: "o/r#5", repo: "o/r", n: 5 };
const JIRA = { source: "jira", kind: "issue", key: "AB-1" };
const GITLAB = { source: "gitlab", kind: "mr", key: "g/p!4", repo: "g/p", n: 4 };
const ghOk = (node) => ({ code: 0, stderr: "", stdout: JSON.stringify({ data: { repository: { issue: node } } }) });
const EMPTY = { body: "", comments: [], status: "", updatedAt: 0 };

test("fetchTaskDetail: no sleep is refused", async () => {
  await assert.rejects(() => io.fetchTaskDetail(ISSUE, { config }), TypeError);
});

test("fetchTaskDetail: a GitHub issue is one gh graphql call and gives body, comments, status", async () => {
  ghAnswer = () => ghOk({ body: "text", state: "CLOSED", updatedAt: "2026-11-01T00:00:00Z", comments: { nodes: [{ author: { login: "ann" }, createdAt: "2026-11-02T00:00:00Z", body: "hi" }] } });
  const out = await io.fetchTaskDetail(ISSUE, { config, sleep: never });
  assert.deepEqual(out, { body: "text", comments: [{ author: "ann", at: Date.parse("2026-11-02T00:00:00Z"), body: "hi" }], status: "closed", updatedAt: Date.parse("2026-11-01T00:00:00Z"), error: null });
  const calls = H.execs.filter(([c]) => c === "gh");
  assert.equal(calls.length, 1);
  assert.match(calls[0][1].at(-1), /issue\(number: 5\)/);
  assert.equal(fetched.length, 0);
});

test("fetchTaskDetail: a GitHub failure and a missing issue come back as error text", async () => {
  ghAnswer = () => ({ code: 1, stdout: "", stderr: "To get started with GitHub CLI, please run: gh auth login" });
  assert.deepEqual(await io.fetchTaskDetail(ISSUE, { config, sleep: never }), { ...EMPTY, error: "gh is not signed in" });
  ghAnswer = () => ghOk(null);
  assert.deepEqual(await io.fetchTaskDetail(ISSUE, { config, sleep: never }), { ...EMPTY, error: "not found" });
});

test("fetchTaskDetail: Jira reads the issue with the keychain token and converts the markup", async () => {
  answer = () => reply(200, { fields: { description: "h1. Hi\n*bold*", status: { name: "Open" }, updated: "2026-11-01T00:00:00.000+0000", comment: { comments: [{ author: { displayName: "Ann" }, created: "2026-11-02T00:00:00.000+0000", body: "{{x}}" }] } } });
  const out = await io.fetchTaskDetail(JIRA, { config, sleep: never });
  assert.deepEqual([out.body, out.status, out.error, out.comments.map((c) => [c.author, c.body])], ["# Hi\n**bold**", "Open", null, [["Ann", "`x`"]]]);
  assert.equal(fetched[0][0], "https://jira.x.com/rest/api/2/issue/AB-1?fields=description,comment,status,updated");
  assert.equal(fetched[0][1].headers.Authorization, `Bearer ${TOKEN}`);
});

test("fetchTaskDetail: Jira without a token or a url is not connected and asks nothing", async () => {
  tokens.jira = null;
  assert.deepEqual(await io.fetchTaskDetail(JIRA, { config, sleep: never }), { ...EMPTY, error: "not connected" });
  assert.deepEqual(await io.fetchTaskDetail(JIRA, { config: {}, sleep: never }), { ...EMPTY, error: "not found" });
  assert.equal(fetched.length, 0);
});

test("fetchTaskDetail: a rejected token gives an error that never holds the token", async () => {
  answer = () => reply(401, { message: `bad token ${TOKEN}` });
  const out = await io.fetchTaskDetail(JIRA, { config, sleep: never });
  assert.match(out.error, /token rejected \(401\)/);
  assert.ok(!JSON.stringify(out).includes(TOKEN));
});

test("fetchTaskDetail: a GitLab MR reads the MR and its notes without system notes", async () => {
  answer = (url) => (url.includes("/notes")
    ? reply(200, [{ system: true, author: { name: "s" }, created_at: "2026-11-03T00:00:00Z", body: "sys" }, { author: { name: "Kim" }, created_at: "2026-11-02T00:00:00Z", body: "note" }])
    : reply(200, { description: "desc", state: "opened", updated_at: "2026-11-01T00:00:00Z" }));
  const out = await io.fetchTaskDetail(GITLAB, { config, sleep: never });
  assert.deepEqual([out.body, out.status, out.comments.map((c) => c.body), out.error], ["desc", "opened", ["note"], null]);
  assert.ok(fetched.some(([u]) => u === "https://gl.x.com/api/v4/projects/g%2Fp/merge_requests/4"));
  assert.equal(fetched[0][1].headers["PRIVATE-TOKEN"], TOKEN);
});

test("fetchTaskDetail: GitLab notes failing still gives the description; the MR failing gives the error without the token", async () => {
  answer = (url) => (url.includes("/notes") ? reply(500, {}) : reply(200, { description: "desc", state: "opened" }));
  const partial = await io.fetchTaskDetail(GITLAB, { config, sleep: never });
  assert.deepEqual([partial.body, partial.comments, partial.error], ["desc", [], null]);
  answer = () => reply(403, { message: `no ${TOKEN}` });
  const out = await io.fetchTaskDetail(GITLAB, { config, sleep: never });
  assert.match(out.error, /access denied \(403\)/);
  assert.ok(!JSON.stringify(out).includes(TOKEN));
  tokens.gitlab = null;
  assert.equal((await io.fetchTaskDetail(GITLAB, { config, sleep: never })).error, "not connected");
});

test("fetchTaskDetail: a request that hangs is cut and the result says so", async () => {
  H.exec = (cmd) => (cmd === "gh" ? never() : { code: 1, stdout: "", stderr: "" });
  assert.deepEqual(await io.fetchTaskDetail(ISSUE, { config, sleep: instant }), { ...EMPTY, error: "timed out" });
});

test("fetchTaskDetail: no target or an unknown source gives not found, an odd throw gives failed", async () => {
  assert.equal((await io.fetchTaskDetail(null, { config, sleep: never })).error, "not found");
  assert.equal((await io.fetchTaskDetail({ source: "svn" }, { config, sleep: never })).error, "not found");
  globalThis.fetch = async () => { throw new TypeError(`boom ${TOKEN}`); };
  const out = await io.fetchTaskDetail(JIRA, { config, sleep: never });
  assert.ok(!JSON.stringify(out).includes(TOKEN));
});
