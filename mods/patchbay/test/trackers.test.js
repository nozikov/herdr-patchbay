import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
const T = { ...(await import("../lib/trackers.js")), ...(await import("../lib/trackers-gitlab.js")), ...(await import("../lib/trackers-github.js")) };
import { parseConfig } from "../lib/config.js";

const io = await import("../io.js");
const DAY = 86400000;
const NOW = Date.parse("2026-11-11T10:00:00Z");
const iso = (ms) => new Date(ms).toISOString();

test("parseJira maps fields and builds the browse url", () => {
  const json = { issues: [
    { key: "AB-12", fields: { summary: "Fix it", status: { name: "В работе" }, issuetype: { name: "Task" }, parent: { key: "AB-1" },
      updated: "2026-11-10T12:00:00.000+0300", created: "2026-11-01T09:00:00.000+0300" } },
    { key: "AB-13", fields: { summary: "No parent", status: { name: "Backlog" }, issuetype: { name: "Epic" } } },
    { fields: {} }, null ] };
  const [a, b, ...rest] = T.parseJira(json, "https://jira.x.com/");
  assert.equal(rest.length, 0);
  assert.deepEqual(a, { source: "jira", key: "AB-12", title: "Fix it", url: "https://jira.x.com/browse/AB-12", status: "В работе",
    type: "Task", parent: "AB-1", repo: null, updatedAt: Date.parse("2026-11-10T09:00:00Z"), createdAt: Date.parse("2026-11-01T06:00:00Z") });
  assert.equal(b.parent, null); assert.equal(b.type, "Epic");
  assert.deepEqual(T.parseJira({}, "x"), []);
  const req = T.jiraRequest({ url: "https://jira.x.com/" });
  assert.equal(req.url, "https://jira.x.com/rest/api/2/search?jql=assignee%3DcurrentUser()%20AND%20resolution%3DUnresolved&fields=summary,status,issuetype,parent,updated,created,priority&maxResults=100");
  assert.equal(req.headers("tok").Authorization, "Bearer tok");
});

const ME = { id: 7, username: "me" };
const glMr = (iid, o = {}) => ({ iid, title: `AB-5 t${iid}`, web_url: `https://gl.x.com/grp/opc/-/merge_requests/${iid}`, references: { full: `grp/opc!${iid}` },
  author: { id: 2, username: "bob" }, draft: false, source_branch: "ab-5-b", updated_at: iso(NOW - DAY), user_notes_count: 3, sha: `h${iid}`, ...o });

test("gitlab marks: an approval stands until unapproved; replies are others' notes after my last own note, system notes aside", () => {
  const note = (author, days, body, system = false) => ({ author, system, created_at: iso(NOW - days * DAY), body });
  const BOB = { id: 2 };
  const notes = [note(ME, 5, "approved this merge request", true), note(BOB, 4.5, "first"), note(ME, 4, "fix this"), note(BOB, 3, "done"), note(BOB, 2, "added 1 commit", true)];
  assert.deepEqual(T.gitlabMarks(notes, ME), { approvedByMe: true, commentedByMe: true, replies: 1 });
  assert.deepEqual(T.gitlabMarks([...notes, note(ME, 1, "unapproved this merge request", true)], ME).approvedByMe, false);
  assert.deepEqual(T.gitlabMarks([note(ME, 3, "approved this merge request", true), note(BOB, 2, "thanks")], ME), { approvedByMe: true, commentedByMe: false, replies: 0 },
    "replies count only after a comment of mine, not after an approval");
  assert.deepEqual(T.gitlabMarks(null, ME), { approvedByMe: false, commentedByMe: false, replies: 0 });
  assert.equal(T.enrichGitlabMr(T.parseGitlabMrs([glMr(1)], ME)[0], ME, notes, []).replies, 1);
});

test("parseGitlabMrs: mine, draft, notes by others, reviewed head; the review fields stay null until enrichGitlabMr; a fork is a source project other than the target", () => {
  const [a, b, c] = T.parseGitlabMrs([glMr(1), glMr(2, { author: ME, draft: true }), glMr(3, { draft: undefined, work_in_progress: true })], ME);
  assert.deepEqual(a, { source: "gitlab", id: "gitlab:grp/opc!1", iid: 1, repo: "grp/opc", title: "AB-5 t1", url: "https://gl.x.com/grp/opc/-/merge_requests/1",
    author: "bob", mine: false, draft: false, fork: false, branch: "ab-5-b", updatedAt: NOW - DAY, notes: 3, head: "h1", headAt: null, reviewedAt: null, reviewedHead: null, checks: [], approval: null });
  assert.equal(b.mine, true); assert.equal(b.draft, true); assert.equal(c.draft, true);
  assert.equal(T.parseGitlabMrs([glMr(4, { references: undefined })], ME)[0].repo, "grp/opc");
  const [fk, same, unknown] = T.parseGitlabMrs([glMr(5, { source_project_id: 9, target_project_id: 4 }), glMr(6, { source_project_id: 4, target_project_id: 4 }),
    glMr(7, { source_project_id: 9 })], ME);
  assert.deepEqual([fk.fork, same.fork, unknown.fork], [true, false, false], "a fork: the source project is not the target one; one id missing: not known to be a fork");
  assert.equal(fk.branch, "ab-5-b", "the branch stays on the Mr (its task key may come from it)");

  const notes = [
    { author: { id: 2 }, system: false, created_at: iso(NOW - DAY) },
    { author: ME, system: false, created_at: iso(NOW - 3 * DAY), body: "looks odd" },
    { author: ME, system: true, created_at: iso(NOW - 2 * DAY), body: "added 1 commit" },
    { author: ME, system: true, created_at: iso(NOW - 4 * DAY), body: "approved this merge request" },
  ];
  assert.equal(T.gitlabReviewedAt(notes, ME), NOW - 3 * DAY);
  assert.equal(T.gitlabReviewedAt(notes.slice(2, 3), ME), null);
  assert.equal(T.gitlabReviewedAt([{ author: ME, system: true, created_at: iso(NOW), body: "approved this merge request" }], ME), NOW);
  const versions = [{ head_commit_sha: "v3", created_at: iso(NOW - DAY) }, { head_commit_sha: "v2", created_at: iso(NOW - 2.5 * DAY) }, { head_commit_sha: "v1", created_at: iso(NOW - 5 * DAY) }];
  assert.equal(T.reviewedHeadOf(versions, NOW - 3 * DAY, "v3", NOW - DAY), "v1", "reviewed before v2 existed");
  assert.equal(T.reviewedHeadOf(versions, NOW - 2 * DAY, "v3", NOW - DAY), "v2");
  assert.equal(T.reviewedHeadOf(versions, NOW - 6 * DAY, "v3", NOW - DAY), null);
  assert.equal(T.reviewedHeadOf(versions, null, "v3", NOW), null);
  assert.equal(T.reviewedHeadOf(null, NOW, "h", NOW - DAY), "h", "no versions: reviewed after the head's time, the head itself");
  assert.equal(T.reviewedHeadOf(null, NOW - 2 * DAY, "h", NOW - DAY), null, "no versions: reviewed before the head's time, no head");
  assert.equal(T.reviewedHeadOf(null, NOW, "h", null), null);
  const e = T.enrichGitlabMr(a, ME, notes, versions);
  assert.deepEqual([e.reviewedAt, e.reviewedHead, e.headAt], [NOW - 3 * DAY, "v1", NOW - DAY]);
  const picked = T.toEnrich([a, { ...a, id: "x", mine: true }, { ...a, id: "d", draft: true }, { ...a, id: "old", updatedAt: NOW - 40 * DAY }, { ...a, id: "new", updatedAt: NOW }], { now: NOW, freshDays: 14, max: 1 });
  assert.deepEqual(picked.map((m) => m.id), ["new"]);
});

test("gitlab requests: my own MRs, then every review repo (open, updated in the last 30 days), encoded", () => {
  const cfg = { url: "https://gl.x.com/", reviewRepos: ["gitlab:grp/opc", "github:o/n", "gitlab:bad", "gitlab:a/b/c"] };
  const r = T.gitlabRequests(cfg, ME, NOW);
  assert.deepEqual(r.map((x) => x.url), [
    "https://gl.x.com/api/v4/merge_requests?scope=created_by_me&state=opened&per_page=100",
    `https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests?state=opened&updated_after=${encodeURIComponent(iso(NOW - 30 * DAY))}&per_page=100`,
    `https://gl.x.com/api/v4/projects/a%2Fb%2Fc/merge_requests?state=opened&updated_after=${encodeURIComponent(iso(NOW - 30 * DAY))}&per_page=100`]);
  assert.equal(T.gitlabUserUrl(cfg), "https://gl.x.com/api/v4/user");
  assert.equal(T.gitlabNotesUrl(cfg, "grp/opc", 4), "https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/4/notes?per_page=100");
  assert.equal(T.gitlabHeaders("tok")["PRIVATE-TOKEN"], "tok");
  assert.deepEqual(r.map((x) => [x.name, x.repo]), [["mine", null], ["repo", "grp/opc"], ["repo", "a/b/c"]]);
});

const ghPr = (n, o = {}) => ({ number: n, title: `pr${n}`, url: `https://github.com/o/n/pull/${n}`, isDraft: false, headRefName: "feat", headRefOid: `c${n}`,
  updatedAt: iso(NOW - DAY), author: { login: "bob" }, repository: { nameWithOwner: "o/n" }, comments: { totalCount: 2 },
  commits: { nodes: [{ commit: { committedDate: iso(NOW - 2 * DAY) } }] }, reviews: { totalCount: 1, nodes: [] }, ...o });
const ghSearch = (nodes) => ({ data: { viewer: { login: "me" }, search: { nodes } } });

test("parseGithubPrs and issues", () => {
  const json = ghSearch([ghPr(1), ghPr(2, { author: { login: "me" }, isDraft: true }),
    ghPr(3, { reviews: { totalCount: 3, nodes: [
      { author: { login: "me" }, submittedAt: iso(NOW - 3 * DAY), state: "COMMENTED", commit: { oid: "old" } },
      { author: { login: "me" }, submittedAt: iso(NOW - 2 * DAY), state: "APPROVED", commit: { oid: "mid" } },
      { author: { login: "me" }, submittedAt: iso(NOW), state: "PENDING", commit: { oid: "pend" } },
      { author: { login: "bob" }, submittedAt: iso(NOW), state: "APPROVED", commit: { oid: "bobs" } }] } }), {}]);
  const [a, b, c] = T.parseGithubPrs(json);
  assert.deepEqual(a, { source: "github", id: "github:o/n!1", iid: 1, repo: "o/n", title: "pr1", url: "https://github.com/o/n/pull/1", author: "bob",
    mine: false, draft: false, fork: false, branch: "feat", updatedAt: NOW - DAY, notes: 3, head: "c1", headAt: NOW - 2 * DAY, reviewedAt: null, reviewedHead: null, checks: [], approval: { state: "none", have: null, need: null },
    approvedByMe: false, commentedByMe: false, replies: 0 });
  assert.equal(T.parseGithubPrs(ghSearch([ghPr(4, { isCrossRepository: true })]))[0].fork, true);
  assert.equal(b.mine, true); assert.equal(b.draft, true);
  assert.deepEqual([c.reviewedAt, c.reviewedHead], [NOW - 2 * DAY, "mid"]);
  const issues = T.parseGithubIssues(ghSearch([{ number: 7, title: "bug", url: "https://github.com/o/n/issues/7", updatedAt: iso(NOW), createdAt: iso(NOW - DAY), repository: { nameWithOwner: "o/n" } }, {}]));
  assert.deepEqual(issues, [{ source: "github", key: "o/n#7", title: "bug", url: "https://github.com/o/n/issues/7", status: "", type: "", parent: null, repo: "o/n", updatedAt: NOW, createdAt: NOW - DAY }]);
  assert.deepEqual(T.parseGithubPrs({}), []);
  const reqs = T.githubRequests({ reviewRepos: ["github:o/n", "github:o2/*", "gitlab:g/p"] }, NOW);
  assert.deepEqual(reqs.map((r) => r.name), ["issues", "mine", "repo", "repo"]);
  assert.ok(reqs.every((r) => r.args[0] === "api" && r.args[1] === "graphql"));
  assert.ok(reqs[2].args[3].includes("repo:o/n") && reqs[3].args[3].includes("user:o2"));
  assert.ok(reqs.slice(1).every((r) => r.args[3].includes("isCrossRepository")), "the PR queries ask whether it is a fork");
});

test("remoteKey reads https, ssh and scp-like remotes", () => {
  assert.equal(T.remoteKey("https://gitlab.ashdown.dev/library-core/patrons.git"), "gitlab.ashdown.dev/library-core/patrons");
  assert.equal(T.remoteKey("https://user:pw@GitHub.com/Me/App/"), "github.com/me/app");
  assert.equal(T.remoteKey("git@github.com:Eastley/web.git"), "github.com/eastley/web");
  assert.equal(T.remoteKey("ssh://git@git.x.com:2222/grp/opc.git"), "git.x.com/grp/opc");
  assert.equal(T.remoteKey("gitlab.com:a/b"), "gitlab.com/a/b");
  assert.equal(T.remoteKey(""), null); assert.equal(T.remoteKey("/local/path"), null); assert.equal(T.remoteKey(null), null);
});

test("trackerError never contains the token or headers; an HTML error page adds nothing to the line", () => {
  const body = JSON.stringify({ message: "bad Bearer sekret-token-1 and glpat-abcDEF123 PRIVATE-TOKEN: xyz" });
  for (const s of [401, 403, 404, 429, 500, 418]) {
    const e = T.trackerError(s, body);
    assert.ok(!/sekret|glpat|xyz/.test(e), e); assert.ok(e.includes(String(s)));
    assert.ok(e.length < 160);
  }
  assert.equal(T.trackerError(401, ""), "token rejected (401)");
  assert.equal(T.trackerError(502, "<html><body>Bad gateway</body></html>"), "server error (502)");
  assert.equal(T.trackerError(400, JSON.stringify({ errorMessages: ["Field x is bad"] })), "bad request (400): Field x is bad");
  assert.ok(!T.networkError(new Error("fail ghp_abcdef123456")).includes("ghp_"));
  assert.deepEqual(T.ghError(127, ""), { error: "gh not found", connected: false });
  assert.equal(T.ghError(4, "To get started with GitHub CLI, please run: gh auth login").connected, false);
});

test("first messages: start, review and estimate are only the link in both languages; the idea text keeps its words", () => {
  for (const lang of ["en", "ru"]) {
    for (const k of T.FIRST_MESSAGE_KEYS) assert.equal(T.MESSAGES[lang][k], "{url}", `${lang}.${k}`);
    assert.ok(T.MESSAGES[lang].ideaIssue.includes("{title}"));
    assert.equal("startWorktree" in T.MESSAGES[lang], false);
  }
  assert.deepEqual(T.MESSAGES.en.ideaIssue.match(/\{\w+\}/g), T.MESSAGES.ru.ideaIssue.match(/\{\w+\}/g));
  assert.equal(T.fillMessage("{key}: {title} {url} {branch} {x}", { key: "AB-1", title: "t", url: "u", branch: "b" }), "AB-1: t u b {x}");
  assert.equal(T.fillMessage("{title}\n{body}", { title: "t", body: "b" }), "t\nb");
});

const sleepThatNeverEnds = () => new Promise(() => {});
const dir = mkdtempSync(join(tmpdir(), "pb-trackers-"));
after(() => rmSync(dir, { recursive: true }));
const realFetch = globalThis.fetch;
let calls, answers, tokens;
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), json: async () => body });

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  calls = []; answers = new Map(); tokens = {};
  resetHost({ appHome: dir, home: "/Users/me" });
  globalThis.fetch = async (url, init) => {
    calls.push([url, init]);
    for (const [prefix, f] of answers) if (url.startsWith(prefix)) return typeof f === "function" ? f(url) : f;
    return reply(404, { message: "nope" });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

function stubKeychainAndGh({ gh } = {}) {
  H.exec = (cmd, args) => {
    if (cmd === "security" && args[0] === "find-generic-password") {
      const t = tokens[args[args.indexOf("-a") + 1]];
      return t == null ? { code: 44, stdout: "", stderr: "not found" } : { code: 0, stdout: `${t}\n`, stderr: "" };
    }
    if (cmd === "sh" && /umask 077/.test(args[1])) { writeFileSync0(args[3]); return { code: 0, stdout: "", stderr: "" }; }
    if (cmd === "sh" && /security -i/.test(args[1])) {
      const line = readFileSync(args[3], "utf8");
      const m = /-a (\w+) -w "((?:[^"\\]|\\.)*)"/.exec(line);
      if (m) tokens[m[1]] = m[2].replace(/\\(.)/g, "$1");
      rmSync(args[3], { force: true });
      return { code: 0, stdout: "", stderr: "" };
    }
    if (cmd === "rm") { rmSync(args[1], { force: true }); return { code: 0, stdout: "", stderr: "" }; }
    if (cmd === "gh") return gh ? gh(args) : { code: 127, stdout: "", stderr: "gh: command not found" };
    return { code: 1, stdout: "", stderr: "" };
  };
}
const writeFileSync0 = (p) => writeFileSync(p, "", { mode: 0o600 });
const files = () => (existsSync(join(dir, "data", "patchbay")) ? readdirSync(join(dir, "data", "patchbay")) : []);

test("writeToken never puts the token in argv, since exec has no stdin and argv shows in ps: a command file made 0600 under umask 077 for security -i, removed after", async () => {
  stubKeychainAndGh();
  const secret = 'abC.d~ef-123+/=';
  let during = null;
  const inner = H.exec;
  H.exec = (cmd, args, o) => {
    if (cmd === "sh" && /security -i/.test(args[1])) during = { files: files(), mode: statSync(args[3]).mode & 0o777, path: args[3] };
    return inner(cmd, args, o);
  };
  assert.deepEqual(await io.writeToken("jira", secret), { ok: true });
  assert.equal(tokens.jira, secret);
  assert.ok(H.execs.length >= 3);
  assert.ok(!JSON.stringify(H.execs).includes("abC"), "the token is in no argv");
  assert.equal(during.mode, 0o600); assert.equal(during.files.length, 1);
  assert.ok(during.path.startsWith(join(dir, "data", "patchbay")));
  assert.deepEqual(files(), []);
  assert.equal(await io.readToken("jira"), secret);
  assert.equal(await io.readToken("gitlab"), null);
  assert.equal(await io.readToken("other"), null);
  assert.deepEqual(H.execs.find(([c, a]) => c === "security" && a[0] === "find-generic-password")[1], ["find-generic-password", "-s", "patchbay", "-a", "jira", "-w"]);
});

test("writeToken: the command file is gone in every outcome, and no error carries the token", async () => {
  stubKeychainAndGh();
  const inner = H.exec;
  H.exec = (cmd, args, o) => { if (cmd === "sh" && /security -i/.test(args[1])) throw new Error("boom sekret99"); return inner(cmd, args, o); };
  const r = await io.writeToken("gitlab", "sekret99");
  assert.equal(r.ok, false); assert.ok(!JSON.stringify(r).includes("sekret99"));
  assert.deepEqual(files(), []);
  assert.equal((await io.writeToken("jira", "a\nbcdefghi")).ok, false);
  assert.equal((await io.writeToken("jira", "  ")).ok, false);
  assert.equal((await io.writeToken("nope", "x")).ok, false);
  assert.deepEqual(files(), []);
});

test("writeToken asks the keychain whether the token stuck: security -i reports a failed command only on its output", async () => {
  stubKeychainAndGh();
  H.exec = ((f) => (cmd, args, o) => (cmd === "sh" && /security -i/.test(args[1]) ? (rmSync(args[3], { force: true }), { code: 0, stdout: "", stderr: "" }) : f(cmd, args, o)))(H.exec);
  const r2 = await io.writeToken("gitlab", "sekret99");
  assert.equal(r2.ok, false); assert.ok(!JSON.stringify(r2).includes("sekret99")); assert.deepEqual(files(), []);
});

const CFG = parseConfig(JSON.stringify({ trackers: { jira: { url: "https://jira.x.com" }, gitlab: { url: "https://gl.x.com" }, reviewRepos: ["gitlab:grp/opc", "github:o/n"] } }), "/h");
const jiraBody = { issues: [{ key: "AB-1", fields: { summary: "s", status: { name: "Backlog" }, issuetype: { name: "Task" }, updated: iso(NOW), created: iso(NOW) } }] };

test("fetchTrackers: one source failing leaves the others; a source with no token is not connected; a token goes only into a request header; a refusal, a missing gh and a network failure are each said, with no items from that source", async () => {
  stubKeychainAndGh({ gh: (args) => (args[3].includes("assignee") ? { code: 0, stdout: JSON.stringify(ghSearch([{ number: 3, title: "i", url: "u", updatedAt: iso(NOW), createdAt: iso(NOW), repository: { nameWithOwner: "o/n" } }])), stderr: "" }
    : { code: 0, stdout: JSON.stringify(ghSearch([ghPr(9)])), stderr: "" }) });
  tokens.jira = "jt-secret";
  answers.set("https://jira.x.com/rest/api/2/search", reply(200, jiraBody));
  let r = await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds });
  assert.deepEqual(r.sources.jira, { at: NOW, error: null, connected: true });
  assert.deepEqual(r.sources.gitlab, { at: NOW, error: null, connected: false }, "no gitlab token: not connected");
  assert.deepEqual(r.sources.github, { at: NOW, error: null, connected: true });
  assert.deepEqual([r.issues.map((i) => i.key), r.mrs.map((m) => m.id)], [["AB-1", "o/n#3"], ["github:o/n!9"]]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].headers.Authorization, "Bearer jt-secret");
  assert.ok(!calls[0][0].includes("jt-secret"));

  tokens.gitlab = "gt-secret"; calls.length = 0; stubKeychainAndGh();
  answers.clear();
  answers.set("https://jira.x.com/", reply(401, { message: "Bearer jt-secret is no good" }));
  answers.set("https://gl.x.com/api/v4/user", reply(200, ME));
  answers.set("https://gl.x.com/api/v4/merge_requests?scope", reply(200, [glMr(1, { author: ME, title: "AB-9 mine" })]));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests?state", reply(200, [glMr(1, { author: ME, title: "AB-9 mine" }), glMr(2)]));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/2/notes", reply(200, [{ author: ME, system: false, created_at: iso(NOW - 2 * DAY) }]));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/2/versions", reply(200, [{ head_commit_sha: "n2", created_at: iso(NOW - DAY) }, { head_commit_sha: "o2", created_at: iso(NOW - 3 * DAY) }]));
  r = await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds });
  assert.deepEqual(r.sources.jira, { at: NOW, error: "token rejected (401): Bearer *** is no good", connected: true }, "jira refuses: said, the token masked");
  assert.deepEqual(r.sources.gitlab, { at: NOW, error: null, connected: true }, "gitlab answers: connected, no error");
  assert.deepEqual(r.sources.github, { at: NOW, error: "gh not found", connected: false }, "gh is missing");
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.mrs.map((m) => [m.id, m.mine, m.reviewedAt, m.reviewedHead]), [["gitlab:grp/opc!1", true, null, null], ["gitlab:grp/opc!2", false, NOW - 2 * DAY, "o2"]],
    "a fresh MR of someone else is read with its notes and versions");
  assert.ok(calls.every(([, init]) => init.method === "GET"));
  assert.ok(calls.filter(([u]) => u.startsWith("https://gl.x.com")).every(([, init]) => init.headers["PRIVATE-TOKEN"] === "gt-secret"));
  assert.ok(!JSON.stringify(r).includes("secret"), "no token in what is returned");
  assert.ok(!JSON.stringify(H.execs).includes("secret"));

  answers.clear();
  globalThis.fetch = async () => { throw new Error("connect ECONNREFUSED"); };
  r = await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds });
  assert.equal(r.sources.jira.error, "no response: connect ECONNREFUSED", "a network failure is said"); assert.equal(r.sources.jira.connected, true);
  assert.deepEqual(r.mrs, [], "no items from a source the network failed");
});

test("fetchTrackers needs a sleep: the host has no setTimeout, so nothing else bounds a stuck request", async () => {
  await assert.rejects(io.fetchTrackers(CFG, { now: NOW }), /sleep/);
  await assert.rejects(io.fetchTrackers(CFG), /sleep/);
});

test("fetchTrackers: a stuck request is cut at 30 s, since the host's fetch has no timeout and cannot be aborted; its late answer is dropped, the others still return", async () => {
  stubKeychainAndGh(); tokens.jira = "jt-secret-1"; tokens.gitlab = "gt-secret-1";
  let late;
  globalThis.fetch = (url) => (url.startsWith("https://jira.x.com") ? new Promise((r) => { late = () => r(reply(200, jiraBody)); }) : Promise.resolve(reply(500, "oops")));
  const slept = [];
  const onlyTheFirstSourcesWatchdogFires = (ms) => { slept.push(ms); return slept.length === 1 ? Promise.resolve() : sleepThatNeverEnds(); };
  const r = await io.fetchTrackers(CFG, { now: NOW, sleep: onlyTheFirstSourcesWatchdogFires });
  assert.ok(slept.includes(30000));
  assert.deepEqual(r.sources.jira, { at: NOW, error: "timed out", connected: true }, "jira starts first, so its watchdog is the one that fires");
  assert.equal(r.sources.gitlab.error, "server error (500): oops");
  late(); await new Promise((r2) => setImmediate(r2));
  assert.deepEqual(r.issues, []); assert.equal(r.sources.jira.error, "timed out");
});

test("fetchTrackers: the token's own value never survives in an error, plain or as JSON, though a server may echo it back", async () => {
  stubKeychainAndGh(); tokens.jira = "jt-secret-1"; tokens.gitlab = "gt/secret+2==";
  answers.set("https://jira.x.com/", reply(403, "forbidden for token jt-secret-1, sorry"));
  answers.set("https://gl.x.com/", reply(401, JSON.stringify({ message: 'bad "PRIVATE-TOKEN":"gt/secret+2==" given' })));
  let r = await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds });
  assert.ok(r.sources.jira.error.startsWith("access denied (403)"), r.sources.jira.error);
  assert.ok(r.sources.gitlab.error.startsWith("token rejected (401)"), r.sources.gitlab.error);
  assert.ok(!/jt-secret-1|gt\/secret/.test(JSON.stringify(r)), JSON.stringify(r.sources));
  globalThis.fetch = async (url) => { throw new Error(`tls failure for ${url.includes("jira") ? "jt-secret-1" : "gt/secret+2=="}`); };
  r = await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds });
  assert.ok(!/jt-secret-1|gt\/secret/.test(JSON.stringify(r)), JSON.stringify(r.sources));
  assert.equal(T.scrub('a "x y-z-12" b', "x y-z-12"), "a \"***\" b");
});

test("gitlab notes count comments by others only; my own MRs get their notes fetched", async () => {
  stubKeychainAndGh(); tokens.gitlab = "gt-secret-1";
  const mineMr = glMr(1, { author: ME, title: "AB-9 mine", user_notes_count: 5 });
  answers.set("https://gl.x.com/api/v4/user", reply(200, ME));
  answers.set("https://gl.x.com/api/v4/merge_requests?scope", reply(200, [mineMr]));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests?state", reply(200, [mineMr]));
  const notes = [
    { author: { id: 2 }, system: false, created_at: iso(NOW - DAY) }, { author: { id: 3 }, system: false, created_at: iso(NOW - DAY) },
    { author: ME, system: false, created_at: iso(NOW - DAY) }, { author: { id: 2 }, system: true, created_at: iso(NOW - DAY), body: "added 1 commit" }];
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/1/notes", reply(200, notes));
  let r = await io.fetchTrackers({ trackers: { ...CFG.trackers, jira: { url: null } } }, { now: NOW, sleep: sleepThatNeverEnds });
  assert.equal(r.mrs.find((m) => m.id === "gitlab:grp/opc!1").notes, 2);
  assert.ok(calls.every(([u]) => !u.includes("/versions")), "own MRs need no versions");
  notes.push({ author: ME, system: false, created_at: iso(NOW) });
  r = await io.fetchTrackers({ trackers: { ...CFG.trackers, jira: { url: null } } }, { now: NOW, sleep: sleepThatNeverEnds });
  assert.equal(r.mrs.find((m) => m.id === "gitlab:grp/opc!1").notes, 2, "my reply adds nothing");
  assert.equal(T.gitlabNotesByOthers(notes, ME), 2);
  assert.deepEqual(T.toEnrichOwn([T.parseGitlabMrs([mineMr], ME)[0], { mine: true, updatedAt: NOW - 40 * DAY, id: "o" }, { mine: false, updatedAt: NOW }], { now: NOW }).map((m) => m.id), ["gitlab:grp/opc!1"]);
});

test("gitlab: any list failing fails the whole source, a mistyped review repo said by its name instead of silently left out", async () => {
  stubKeychainAndGh(); tokens.gitlab = "gt-secret-1";
  answers.set("https://gl.x.com/api/v4/user", reply(200, ME));
  answers.set("https://gl.x.com/api/v4/merge_requests?scope", reply(200, [glMr(1, { author: ME, title: "AB-9 mine" })]));
  const r = await io.fetchTrackers({ trackers: { ...CFG.trackers, jira: { url: null } } }, { now: NOW, sleep: sleepThatNeverEnds });
  assert.match(r.sources.gitlab.error, /^grp\/opc: /);
  assert.equal(r.sources.gitlab.connected, true);
  assert.deepEqual(r.mrs.filter((m) => m.id.startsWith("gitlab:")), []);
});

test("gitlab: a failed notes request leaves that MR as it came", async () => {
  stubKeychainAndGh(); tokens.gitlab = "gt-secret-1";
  answers.set("https://gl.x.com/api/v4/user", reply(200, ME));
  answers.set("https://gl.x.com/api/v4/merge_requests?scope", reply(200, []));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests?state", reply(200, [glMr(2)]));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/2/notes", reply(500, "down"));
  const r = await io.fetchTrackers({ trackers: { ...CFG.trackers, jira: { url: null } } }, { now: NOW, sleep: sleepThatNeverEnds });
  assert.ok(calls.some(([u]) => u.includes("/merge_requests/2/notes")), "the notes were asked");
  assert.equal(r.sources.gitlab.error, null);
  assert.deepEqual(r.mrs.filter((m) => m.id.startsWith("gitlab:")), T.parseGitlabMrs([glMr(2)], ME));
});

test("toEnrichOwn keeps the 20 most recently updated own MRs", () => {
  const own = Array.from({ length: 25 }, (_, i) => ({ id: `m${i}`, mine: true, updatedAt: NOW - i * 1000 }));
  const got = T.toEnrichOwn([...own].reverse(), { now: NOW });
  assert.equal(got.length, 20);
  assert.deepEqual(got.map((m) => m.id), own.slice(0, 20).map((m) => m.id));
  assert.equal(T.toEnrichOwn(own, { now: NOW, max: 3 }).length, 3);
});

test("github: my own comments and reviews do not count as notes; my comment sets reviewedAt, the head stays from reviews", () => {
  const by = (login, at) => ({ author: { login }, createdAt: iso(at), submittedAt: iso(at), state: "COMMENTED", commit: { oid: "r" } });
  const n = ghPr(1, { comments: { totalCount: 4, nodes: [by("bob", NOW - 3 * DAY), by("me", NOW - DAY), by("me", NOW - 2 * DAY), by("cy", NOW - DAY)] },
    reviews: { totalCount: 2, nodes: [by("me", NOW - 5 * DAY), by("dan", NOW - DAY)] } });
  const [p] = T.parseGithubPrs(ghSearch([n]));
  assert.equal(p.notes, (4 - 2) + (2 - 1), "4 comments - 2 mine, 2 reviews - 1 mine");
  assert.equal(p.reviewedAt, NOW - DAY); assert.equal(p.reviewedHead, "r");
  const withMine = ghPr(1, { comments: { totalCount: 5, nodes: [...n.comments.nodes, by("me", NOW)] }, reviews: n.reviews });
  assert.equal(T.parseGithubPrs(ghSearch([withMine]))[0].notes, p.notes);
  const only = T.parseGithubPrs(ghSearch([ghPr(2, { comments: { totalCount: 1, nodes: [by("me", NOW - DAY)] }, reviews: { totalCount: 0, nodes: [] } })]))[0];
  assert.deepEqual([only.reviewedAt, only.reviewedHead], [NOW - DAY, null]);
});

test("github: a failing review repo is named and does not hide the rest; gh missing hides all", async () => {
  stubKeychainAndGh({ gh: (args) => (args[3].includes("repo:o/n") ? { code: 1, stdout: "", stderr: "HTTP 502: bad gateway" }
    : { code: 0, stdout: JSON.stringify(ghSearch(args[3].includes("assignee") ? [] : [ghPr(4, { author: { login: "me" } })])), stderr: "" }) });
  const r = await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds });
  assert.equal(r.sources.github.error, "o/n: gh failed (1): HTTP 502: bad gateway");
  assert.equal(r.sources.github.connected, true);
  assert.deepEqual(r.mrs.map((m) => m.id), ["github:o/n!4"]);
  stubKeychainAndGh();
  assert.deepEqual((await io.fetchTrackers(CFG, { now: NOW, sleep: sleepThatNeverEnds })).sources.github, { at: NOW, error: "gh not found", connected: false });
});

test("writeToken takes only token-shaped text (bad-token), so the command line in its file cannot be bent; command files a dead run left are cleared first", async () => {
  stubKeychainAndGh();
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(join(dir, "data", "patchbay", ".kc-stale"), "add-generic-password ... -w left");
  writeFileSync(join(dir, "data", "patchbay", "config.json"), "{}");
  for (const bad of ["short", 'abc"defghij', "abc defghij", "abc;rm -rf", "abcdefgh$(x)", "a".repeat(513), "", null, 5]) {
    assert.deepEqual(await io.writeToken("jira", bad), { ok: false, error: "bad-token" }, String(bad));
  }
  assert.deepEqual(files(), ["config.json"]);
  assert.equal(Object.keys(tokens).length, 0);
  assert.deepEqual(await io.writeToken("jira", "glpat-Abc_def.12"), { ok: true });
  assert.equal(tokens.jira, "glpat-Abc_def.12");
  assert.deepEqual(files(), ["config.json"]);
});

test("repoRemotes: only folders whose origin can be read; openUrl: http(s) only, by `open` in the default browser, as Herdr has no command for a page", async () => {
  H.exec = (cmd, args) => {
    if (cmd === "git" && args[1] === "/a") return { code: 0, stdout: "git@github.com:Me/App.git\n", stderr: "" };
    return cmd === "open" ? { code: 0, stdout: "", stderr: "" } : { code: 128, stdout: "", stderr: "" };
  };
  assert.deepEqual(await io.repoRemotes(["/a", "/b", "/a"]), { "/a": "github.com/me/app" });
  assert.equal(await io.openUrl("https://x.com/a"), true);
  assert.equal(await io.openUrl("file:///etc/passwd"), false);
  assert.deepEqual(H.execs.filter(([c]) => c === "open"), [["open", ["https://x.com/a"]]]);
});

test("review repo entries: gitlab:<group>/<project> (two or more segments, no *), github:<owner>/<name> or github:<owner>/*; one strict validator; reviewTargets and parseConfig drop the rest", async () => {
  const { validRepoEntry, reviewTargets } = await import("../lib/tracker-base.js");
  const good = ["gitlab:g/p", "gitlab:g/sub/p.x-y_z", "github:o/n", "github:o/*", "github:o/name.js"];
  const bad = ["gitlab:g", "gitlab:g/*", "gitlab:g/p q", 'gitlab:g/"p"', "gitlab:g/{p}", "gitlab:g/p?x", "gitlab:g/p#x", "github:o", "github:*/n",
    "github:o/n/m", "github:o/n'", "gitlab:/g/p", "gitlab:g//p", "bitbucket:a/b", "a/b", ""];
  for (const g of good) assert.ok(validRepoEntry(g), g);
  for (const b of bad) assert.ok(!validRepoEntry(b), b);
  const r = reviewTargets([...good, ...bad]);
  assert.equal(r.gitlab.length, 2);
  assert.equal(r.github.length, 3);
  assert.deepEqual(reviewTargets(["gitlab:g/p", "github:o/n", "github:o/*"]), { gitlab: ["g/p"], github: [{ owner: "o", name: "n" }, { owner: "o", name: null }] });
  assert.deepEqual(parseConfig(JSON.stringify({ trackers: { reviewRepos: [...bad, ...good] } }), "/h").trackers.reviewRepos, good);
});

test("an error message is clipped by code points: an emoji at the limit is kept whole", () => {
  const msg = `${"a".repeat(98)}😀😀😀`;
  assert.deepEqual([[...msg].length, msg.length], [101, 104], "101 code points, 104 UTF-16 units");
  assert.equal(T.trackerError(500, JSON.stringify({ message: msg })), `server error (500): ${"a".repeat(98)}😀…`);
  assert.equal(T.networkError({ message: `${"a".repeat(98)}😀😀` }), `no response: ${"a".repeat(98)}😀😀`, "100 code points fit");
});

test("time rewrites Jira's +0300 to +03:00: ECMAScript's date format has only the colon form, so an engine may refuse +0300", async (t) => {
  const { time } = await import("../lib/tracker-base.js");
  const parse = Date.parse;
  t.mock.method(Date, "parse", (s) => (/[+-]\d{4}$/.test(s) ? NaN : parse(s)));
  assert.equal(time("2026-11-10T12:00:00.000+0300"), Date.UTC(2026, 10, 10, 9));
  assert.equal(time("2026-11-10T12:00:00Z"), Date.UTC(2026, 10, 10, 12));
  assert.equal(time(5), 5);
  assert.deepEqual([time("soon"), time(NaN), time(null)], [null, null, null]);
});

test("gitlabReviewedAt: GitLab's approvals API has no timestamps, so an approval's time is its system note; other system notes are not a look", () => {
  const note = (o) => ({ author: ME, system: false, created_at: iso(NOW - DAY), body: "", ...o });
  assert.equal(T.gitlabReviewedAt([note({ system: true, body: "Approved this merge request", created_at: iso(NOW) })], ME), NOW);
  assert.equal(T.gitlabReviewedAt([note({ system: true, body: "changed the description", created_at: iso(NOW) })], ME), null);
  assert.equal(T.gitlabReviewedAt([note({}), note({ author: { id: 2 }, created_at: iso(NOW) })], ME), NOW - DAY);
  assert.equal(T.gitlabReviewedAt([note({})], { username: "no id" }), null);
});

test("gitlabHeadAt: GitLab lists versions newest first, so the head's time is the first one's", () => {
  assert.equal(T.gitlabHeadAt([{ created_at: iso(NOW - DAY) }, { created_at: iso(NOW) }]), NOW - DAY);
  assert.deepEqual([T.gitlabHeadAt([]), T.gitlabHeadAt(null)], [null, null]);
});

test("reviewedHeadOf without versions (their request failed): the current head when it is not newer than the review, else none", () => {
  assert.equal(T.reviewedHeadOf([], NOW, "h", NOW), "h");
  assert.equal(T.reviewedHeadOf(undefined, NOW, "h", NOW + 1), null);
  assert.equal(T.reviewedHeadOf([{ created_at: iso(NOW) }], NOW, "h", NOW - 1), "h", "a version with no head sha is no version");
  assert.equal(T.reviewedHeadOf(null, NOW, null, NOW - 1), null);
});

test("enrichGitlabMr without versions: notes and reviewedAt from the notes, headAt unknown", () => {
  const mr = T.parseGitlabMrs([glMr(1)], ME)[0];
  const e = T.enrichGitlabMr(mr, ME, [{ author: ME, system: false, created_at: iso(NOW - DAY) }, { author: { id: 2 }, system: false, created_at: iso(NOW) }], null);
  assert.deepEqual([e.notes, e.reviewedAt, e.headAt, e.reviewedHead], [1, NOW - DAY, null, null]);
});

test("enrichGitlabMr without notes (io never calls it so): no comments by others and no review; the head's time still from the versions", () => {
  const mr = T.parseGitlabMrs([glMr(1)], ME)[0];
  const e = T.enrichGitlabMr(mr, ME, null, [{ head_commit_sha: "v1", created_at: iso(NOW - DAY) }]);
  assert.deepEqual([e.notes, e.reviewedAt, e.headAt, e.reviewedHead], [0, null, NOW - DAY, null]);
});

test("toEnrich: others' MRs that are not drafts and are fresh, newest first, at most 20", () => {
  const mrs = Array.from({ length: 24 }, (_, i) => ({ id: `m${i}`, mine: false, draft: false, updatedAt: NOW - i * 1000 }));
  const got = T.toEnrich([...mrs].reverse(), { now: NOW, freshDays: 14 });
  assert.deepEqual(got.map((m) => m.id), mrs.slice(0, 20).map((m) => m.id));
});

test("dedupe: the same id twice (my MR in mine and in a review repo) keeps the first, and mine when either says so", () => {
  const list = [{ id: "a", mine: false, n: 1 }, { id: "b", mine: true }, { id: "a", mine: true, n: 2 }, { id: "b", mine: false }];
  assert.deepEqual(T.dedupe(list, (m) => m.id), [{ id: "a", mine: true, n: 1 }, { id: "b", mine: true }]);
});

test("scrub cuts the token as it is, as it sits in JSON and URL-encoded; a text under 4 characters is never taken for a token", () => {
  const tok = "a/b+c\"d";
  assert.equal(T.scrub(`x ${tok} ${JSON.stringify(tok).slice(1, -1)} ${encodeURIComponent(tok)} y`, tok), "x *** *** *** y");
  assert.equal(T.scrub("abc abc", "abc", null, 5), "abc abc");
});

const PIPE = [["success", "ok"], ["running", "run"], ["pending", "run"], ["created", "run"], ["preparing", "run"], ["waiting_for_resource", "run"],
  ["scheduled", "run"], ["failed", "fail"], ["canceled", "fail"]];

test("gitlabChecks: the head pipeline is one check named pipeline; none, skipped and manual give no check", () => {
  for (const [status, outcome] of PIPE) assert.deepEqual(T.gitlabChecks({ head_pipeline: { status } }), [{ name: "pipeline", outcome }], status);
  for (const mr of [{}, null, { head_pipeline: null }, { head_pipeline: { status: "skipped" } }, { head_pipeline: { status: "manual" } }]) assert.deepEqual(T.gitlabChecks(mr), []);
});

test("gitlabApproval: have counts approved_by, need is approvals_required; approved by flag or by enough approvers", () => {
  assert.deepEqual(T.gitlabApproval({ approved: true, approved_by: [{}], approvals_required: 2 }), { state: "approved", have: 1, need: 2 });
  assert.deepEqual(T.gitlabApproval({ approved_by: [{}, {}], approvals_required: 2 }), { state: "approved", have: 2, need: 2 });
  assert.deepEqual(T.gitlabApproval({ approved_by: [{}], approvals_required: 2 }), { state: "none", have: 1, need: 2 });
  assert.deepEqual(T.gitlabApproval({ approved_by: [], approvals_required: 0 }), { state: "none", have: 0, need: 0 });
  assert.deepEqual(T.gitlabApproval({}), { state: "none", have: 0, need: 0 });
});

test("gitlab urls for one MR and its approvals", () => {
  const cfg = { url: "https://gl.x.com/" };
  assert.equal(T.gitlabMrUrl(cfg, "grp/opc", 4), "https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/4");
  assert.equal(T.gitlabApprovalsUrl(cfg, "grp/opc", 4), "https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/4/approvals");
});

const ownMrSetup = (detail, approvals) => {
  stubKeychainAndGh(); tokens.gitlab = "gt-secret-1";
  const mine = glMr(1, { author: ME, title: "AB-9 mine" });
  const base = "https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests/1";
  answers.set("https://gl.x.com/api/v4/user", reply(200, ME));
  answers.set("https://gl.x.com/api/v4/merge_requests?scope", reply(200, [mine]));
  answers.set("https://gl.x.com/api/v4/projects/grp%2Fopc/merge_requests?state", reply(200, [mine, glMr(2, { author: ME, draft: true, updated_at: iso(NOW - 40 * DAY) })]));
  answers.set(`${base}/notes`, reply(200, []));
  answers.set(`${base}/approvals`, approvals);
  answers.set(base, detail);
  return io.fetchTrackers({ trackers: { ...CFG.trackers, jira: { url: null } } }, { now: NOW, sleep: sleepThatNeverEnds });
};

test("gitlab: my own MRs get the pipeline and approvals, a failed extra request leaves checks [] and approval null, other rows carry the empty fields", async () => {
  let r = await ownMrSetup(reply(200, { head_pipeline: { status: "failed" } }), reply(200, { approved_by: [{}], approvals_required: 2 }));
  const row = (id) => r.mrs.find((m) => m.id === id);
  assert.deepEqual(row("gitlab:grp/opc!1").checks, [{ name: "pipeline", outcome: "fail" }]);
  assert.deepEqual(row("gitlab:grp/opc!1").approval, { state: "none", have: 1, need: 2 });
  assert.deepEqual([row("gitlab:grp/opc!2").checks, row("gitlab:grp/opc!2").approval], [[], null]);
  assert.ok(calls.every(([, init]) => init.method === "GET"));
  r = await ownMrSetup(reply(500, "down"), reply(404, "no"));
  assert.deepEqual([row("gitlab:grp/opc!1").checks, row("gitlab:grp/opc!1").approval], [[], null]);
});
