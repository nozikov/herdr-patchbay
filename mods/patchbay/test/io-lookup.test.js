import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { emptySnapshot, serializeTasks } from "../lib/tasks-store.js";
import { PROCESS_START_ARGS } from "../lib/binding.js";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-io-lookup-"));
after(() => rmSync(dir, { recursive: true }));
const realFetch = globalThis.fetch;
const never = () => new Promise(() => {});
const instant = async () => {};
const ok = (body) => ({ status: 200, ok: true, text: async () => JSON.stringify(body), json: async () => body });
let fetched, token, ghAnswer;

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  resetHost({ appHome: dir, home: "/Users/me" });
  fetched = []; token = "tok-1"; ghAnswer = { code: 0, stdout: "{}", stderr: "" };
  globalThis.fetch = async (url, init) => { fetched.push([url, init]); return ok({}); };
  H.exec = (cmd, args) => {
    if (cmd === "security") return token === null ? { code: 44, stdout: "", stderr: "" } : { code: 0, stdout: `${token}\n`, stderr: "" };
    if (cmd === "gh") return typeof ghAnswer === "function" ? ghAnswer(args) : ghAnswer;
    return { code: 1, stdout: "", stderr: "" };
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const BASE = "https://jira.x.com";
const CONFIG = { trackers: { jira: { url: `${BASE}/` } }, worlds: [{ id: "w", projects: [{ id: "p", folder: "/r/app", repos: [] }] }] };
const snapshot = (o = {}) => writeFileSync(join(dir, "data", "patchbay", "tasks.json"), serializeTasks({ ...emptySnapshot(), ...o }));
const gh = (look = { kind: "github", n: 5 }, o = {}) => io.lookupTask(look, { config: CONFIG, projectId: "p", sleep: never, ...o });
const jira = (key = "AB-7", o = {}) => io.lookupTask({ kind: "jira", key }, { config: CONFIG, sleep: never, ...o });
const remotes = () => snapshot({ remotes: { at: 1, map: { "/r/app": "github.com/o/n" }, key: "" } });
const calls = (cmd) => H.execs.filter(([c]) => c === cmd);

test("lookupTask: no sleep or no look: null", async () => {
  assert.equal(await io.lookupTask({ kind: "jira", key: "AB-7" }, { config: CONFIG }), null);
  assert.equal(await io.lookupTask({ kind: "jira", key: "AB-7" }, { config: CONFIG, sleep: "no" }), null);
  assert.equal(await io.lookupTask(null, { config: CONFIG, sleep: never }), null);
  assert.equal(await io.lookupTask({ kind: "jira", key: "AB-7" }), null);
  assert.deepEqual([fetched.length, H.execs.length], [0, 0]);
});

test("lookupTask: a hit in tasks.json comes back without a request", async () => {
  snapshot({ issues: [{ source: "jira", key: "AB-7", title: "From file", url: "https://jira.x.com/browse/AB-7" }] });
  assert.deepEqual(await jira(), { title: "From file", url: "https://jira.x.com/browse/AB-7" });
  assert.deepEqual([fetched.length, H.execs.length], [0, 0]);
  snapshot({ remotes: { at: 1, map: { "/r/app": "github.com/o/n" }, key: "" }, issues: [{ source: "github", key: "o/n#5", title: "Gh", url: "https://github.com/o/n/issues/5" }] });
  assert.deepEqual(await gh(), { title: "Gh", url: "https://github.com/o/n/issues/5" });
  assert.deepEqual([fetched.length, H.execs.length], [0, 0]);
});

test("lookupTask: a Jira key asks the issue with the stored token", async () => {
  globalThis.fetch = async (url, init) => { fetched.push([url, init]); return ok({ fields: { summary: "Fix the thing" } }); };
  assert.deepEqual(await jira(), { title: "Fix the thing", url: `${BASE}/browse/AB-7` });
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0][0], `${BASE}/rest/api/2/issue/AB-7?fields=summary,priority`);
  assert.equal(fetched[0][1].method, "GET");
  assert.equal(fetched[0][1].headers.Authorization, "Bearer tok-1");
  assert.deepEqual(calls("security").map(([, a]) => a), [["find-generic-password", "-s", "patchbay", "-a", "jira", "-w"]]);
});

test("lookupTask: a bad key shape, no Jira url, no token, an empty summary: null", async () => {
  for (const key of ["A-7", "ab-7", "AB-", "AB-1234567890", "TOOLONGKEYX-1"]) assert.equal(await jira(key), null, key);
  assert.equal(fetched.length, 0, "no request for a bad shape");
  assert.equal(await io.lookupTask({ kind: "jira", key: "AB-7" }, { config: { trackers: { jira: { url: null } } }, sleep: never }), null);
  assert.equal(await io.lookupTask({ kind: "jira", key: "AB-7" }, { config: {}, sleep: never }), null);
  assert.equal(fetched.length, 0);
  token = null;
  assert.equal(await jira(), null);
  assert.equal(fetched.length, 0, "no token, no request");
  token = "tok-1";
  for (const body of [{ fields: { summary: "" } }, { fields: { summary: 5 } }, { fields: {} }, null]) {
    globalThis.fetch = async () => ok(body);
    assert.equal(await jira(), null, JSON.stringify(body));
  }
});

test("lookupTask: #N in a GitHub project asks gh api for its repo", async () => {
  remotes();
  ghAnswer = { code: 0, stdout: JSON.stringify({ title: "A bug", html_url: "https://github.com/o/n/issues/5" }), stderr: "" };
  assert.deepEqual(await gh(), { title: "A bug", url: "https://github.com/o/n/issues/5" });
  assert.deepEqual(calls("gh").map(([, a]) => a), [["api", "repos/o/n/issues/5"]]);
  assert.equal(fetched.length, 0);
  ghAnswer = { code: 0, stdout: JSON.stringify({ title: "A bug", html_url: 7 }), stderr: "" };
  assert.deepEqual(await gh(), { title: "A bug", url: "" });
  ghAnswer = { code: 1, stdout: JSON.stringify({ title: "A bug" }), stderr: "nope" };
  assert.equal(await gh(), null);
  ghAnswer = { code: 0, stdout: JSON.stringify({ title: "" }), stderr: "" };
  assert.equal(await gh(), null);
  ghAnswer = { code: 0, stdout: JSON.stringify({ title: 5 }), stderr: "" };
  assert.equal(await gh(), null);
});

test("lookupTask: no repo for a GitHub project: null", async () => {
  snapshot();
  assert.equal(await gh(), null);
  remotes();
  assert.equal(await io.lookupTask({ kind: "github", n: 5 }, { config: CONFIG, projectId: "unknown", sleep: never }), null);
  assert.equal(await io.lookupTask({ kind: "github", n: 5 }, { config: CONFIG, sleep: never }), null);
  assert.equal(calls("gh").length, 0);
});

test("lookupTask: no answer within 10 s, a third of the refresh's cut since the owner goes on typing: null", async () => {
  const slept = [];
  const timed = async (ms) => { slept.push(ms); };
  globalThis.fetch = (url, init) => { fetched.push([url, init]); return never(); };
  assert.equal(await jira("AB-7", { sleep: timed }), null);
  assert.equal(fetched.length, 1, "the request was made");
  remotes();
  H.exec = (cmd) => (cmd === "gh" ? never() : { code: 0, stdout: "", stderr: "" });
  assert.equal(await gh(undefined, { sleep: instant }), null);
  assert.deepEqual(slept, [10000]);
});

test("lookupTask: an error is null, never thrown and never logged", async () => {
  const log = console.log, said = [];
  console.log = (...a) => said.push(a.join(" "));
  try { await lookupErrors(); } finally { console.log = log; }
  assert.deepEqual(said, []);
});

async function lookupErrors() {
  globalThis.fetch = async () => { throw new Error("connect ECONNREFUSED"); };
  assert.equal(await jira(), null);
  globalThis.fetch = async () => ({ status: 500, ok: false, text: async () => "boom", json: async () => ({}) });
  assert.equal(await jira(), null);
  globalThis.fetch = async () => ({ status: 200, ok: true, text: async () => "x", json: async () => { throw new Error("bad json"); } });
  assert.equal(await jira(), null);
  remotes();
  ghAnswer = { code: 0, stdout: "not json", stderr: "" };
  assert.equal(await gh(), null);
  ghAnswer = () => { throw new Error("spawn failed"); };
  assert.equal(await gh(), null);
}

const term = (address, pid, o = {}) => ({ address, state: "live", foreground: { pid, argv: ["/usr/local/bin/claude"] }, ...o });
const sessionFile = (pid) => `/Users/me/.claude/sessions/${pid}.json`;

test("pidSessions: a child, a terminal with no agent, a revive label or no pid is skipped", async () => {
  const read = async () => { throw new Error("must not read"); };
  const terms = [term("a", 1, { parent: "p" }), term("b", 2, { foreground: { pid: 2, argv: ["/bin/zsh"] } }), term("c", 3, { labels: { "revive.session": "x" } }),
    term("d", 0), term("e", undefined), term("f", 4, { state: "dead" }), { address: "g" }];
  assert.deepEqual(await io.pidSessions({ terms, bindings: {}, read }), {});
});

test("pidSessions: Claude by ~/.claude/sessions/<pid>.json; a bad file or empty id is left out", async () => {
  const files = { [sessionFile(11)]: '{"sessionId": "s-11"}', [sessionFile(12)]: "not json", [sessionFile(13)]: '{"sessionId": ""}',
    [sessionFile(14)]: '{"sessionId": 5}', [sessionFile(16)]: '{"sessionId": "s-16"}' };
  const paths = [];
  const read = async (p) => { paths.push(p); return files[p] ?? null; };
  const terms = [11, 12, 13, 14, 15, 16].map((pid) => term(`t${pid}`, pid));
  assert.deepEqual(await io.pidSessions({ terms, bindings: {}, read }), { 11: "s-11", 16: "s-16" });
  assert.deepEqual(paths, [11, 12, 13, 14, 15, 16].map(sessionFile));
});

test("pidSessions: Codex without a binding is skipped; a failing ps leaves it out", async () => {
  const codex = (address, pid) => term(address, pid, { foreground: { pid, argv: ["/opt/codex"] } });
  const runs = [];
  const bound = { boot: Date.UTC(2026, 10, 15), pid: 31, id: "c-31", path: "/p/c-31.jsonl" };
  const run = async (cmd, args, o) => { runs.push([cmd, args, o]); return { code: 0, stdout: "Mon Nov  9 10:00:00 2026\n", stderr: "" }; };
  assert.deepEqual(await io.pidSessions({ terms: [codex("x", 30)], bindings: { other: bound }, run }), {});
  assert.deepEqual(runs, [], "no binding: ps is not run");
  assert.deepEqual(await io.pidSessions({ terms: [codex("host/2", 31)], bindings: { "host/2": bound }, run }), { 31: "c-31" });
  assert.deepEqual(runs, [["env", PROCESS_START_ARGS(31), { on: "host" }]]);
  const boom = async () => { throw new Error("ps failed"); };
  assert.deepEqual(await io.pidSessions({ terms: [codex("host/2", 31)], bindings: { "host/2": bound }, run: boom }), {});
  const late = async () => ({ code: 0, stdout: "Wed Dec 30 10:00:00 2026\n", stderr: "" });
  assert.deepEqual(await io.pidSessions({ terms: [codex("host/2", 31)], bindings: { "host/2": bound }, run: late }), {}, "started after the binding");
});

test("pidSessions: the terminals are read in their own order; the keys, integer pids, list ascending whatever that order", async () => {
  const seen = [];
  const read = async (p) => { seen.push(p); return JSON.stringify({ sessionId: `s${p.match(/(\d+)\.json/)[1]}` }); };
  const terms = [30, 10, 20].map((pid) => term(`t${pid}`, pid));
  const out = await io.pidSessions({ terms, bindings: {}, read });
  assert.deepEqual(seen, [30, 10, 20].map(sessionFile));
  assert.deepEqual(Object.keys(out), ["10", "20", "30"]);
});
