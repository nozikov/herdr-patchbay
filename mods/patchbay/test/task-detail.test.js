import { test } from "node:test";
import assert from "node:assert/strict";
import * as D from "../lib/task-detail.js";

const GH_ISSUE = { source: "github", kind: "issue", key: "o/r#5", repo: "o/r", n: 5 };

test("detailTarget reads an epic row id and an EpicItem key", () => {
  assert.deepEqual(D.detailTarget("o/r#5"), GH_ISSUE);
  assert.deepEqual(D.detailTarget("github:o/r#5"), GH_ISSUE);
  assert.deepEqual(D.detailTarget({ key: "o/r#5", repo: "o/r", title: "x" }), GH_ISSUE);
  assert.deepEqual(D.detailTarget({ key: "AB-12", repo: null }), { source: "jira", kind: "issue", key: "AB-12" });
  assert.deepEqual(D.detailTarget("jira:AB-12"), { source: "jira", kind: "issue", key: "AB-12" });
});

test("detailTarget reads board cards: an issue by taskKey, a task with MRs by its Jira key, an MR by its id", () => {
  assert.deepEqual(D.detailTarget({ kind: "issue", key: "#5", taskKey: "o/r#5" }), GH_ISSUE);
  assert.deepEqual(D.detailTarget({ kind: "issue", key: "AB-1", taskKey: "AB-1" }), { source: "jira", kind: "issue", key: "AB-1" });
  assert.deepEqual(D.detailTarget({ kind: "task-mrs", key: "AB-7", taskKey: "AB-7", mrs: [{ label: "!1 x", url: "u" }] }), { source: "jira", kind: "issue", key: "AB-7" });
  assert.deepEqual(D.detailTarget({ kind: "mr", id: "github:o/r!9", key: "!9 r" }), { source: "github", kind: "mr", key: "o/r!9", repo: "o/r", n: 9 });
  assert.deepEqual(D.detailTarget({ kind: "mr", id: "gitlab:g/sub/p!3" }), { source: "gitlab", kind: "mr", key: "g/sub/p!3", repo: "g/sub/p", n: 3 });
});

test("detailTarget reads an MR row by source, repo and iid", () => {
  assert.deepEqual(D.detailTarget({ source: "gitlab", repo: "g/p", iid: 4, url: "u" }), { source: "gitlab", kind: "mr", key: "g/p!4", repo: "g/p", n: 4 });
  assert.deepEqual(D.detailTarget({ source: "github", repo: "o/r", iid: 4 }), { source: "github", kind: "mr", key: "o/r!4", repo: "o/r", n: 4 });
});

test("detailTarget gives null for anything it cannot place", () => {
  for (const bad of [null, undefined, 5, "", "nonsense", "#5", "o/r#0", "o/r#x", {}, { kind: "mr" }, { kind: "mr", id: "bitbucket:o/r!1" }, { source: "gitlab", repo: "g/p" }, "AB-1; drop", "o r/x#1"]) {
    assert.equal(D.detailTarget(bad), null, JSON.stringify(bad));
  }
});

test("clip cuts a long text so that it ends with an ellipsis and keeps a short one", () => {
  assert.equal(D.clip("abc"), "abc");
  assert.equal(D.clip("a".repeat(20000)), "a".repeat(20000));
  const cut = D.clip("a".repeat(20001));
  assert.equal(cut.length, 20000);
  assert.ok(cut.endsWith("…"));
  assert.equal(D.clip("abcdef", 4), "abc…");
  assert.equal(D.clip(null), "");
  assert.equal(D.clip("ab\u{1F600}cd", 4), "ab…");
});

test("githubDetailRequest asks the issue or the pull request with the last 30 comments", () => {
  const issue = D.githubDetailRequest(GH_ISSUE).args.join(" ");
  assert.match(issue, /issue\(number: 5\)/);
  assert.match(issue, /comments\(last: 30\)/);
  assert.match(issue, /owner: "o", name: "r"/);
  const pr = D.githubDetailRequest({ source: "github", kind: "mr", key: "o/r!9", repo: "o/r", n: 9 }).args.join(" ");
  assert.match(pr, /pullRequest\(number: 9\)/);
  assert.equal(D.githubDetailRequest({ ...GH_ISSUE, repo: 'o/r") { x }' }), null);
});

const ghJson = (node, field = "issue") => ({ data: { repository: { [field]: node } } });

test("parseGithubDetail keeps the words, escapes raw HTML tags and skips malformed comments", () => {
  const out = D.parseGithubDetail(ghJson({
    body: "<script>alert(1)</script> text", state: "OPEN", updatedAt: "2026-11-01T00:00:00Z",
    comments: { nodes: [
      { author: { login: "ann" }, createdAt: "2026-11-02T00:00:00Z", body: "first" },
      null, "x", { author: { login: "bob" }, createdAt: "2026-11-03T00:00:00Z" }, { author: null, createdAt: "bad", body: "ghost" },
    ] },
  }));
  assert.equal(out.body, "&lt;script>alert(1)&lt;/script> text");
  assert.equal(out.status, "open");
  assert.equal(out.updatedAt, Date.parse("2026-11-01T00:00:00Z"));
  assert.deepEqual(out.comments, [
    { author: "", at: 0, body: "ghost" },
    { author: "ann", at: Date.parse("2026-11-02T00:00:00Z"), body: "first" },
  ]);
});

test("parseGithubDetail gives null when there is no such node and survives odd shapes", () => {
  assert.equal(D.parseGithubDetail({ data: { repository: { issue: null } } }), null);
  assert.equal(D.parseGithubDetail(null), null);
  assert.deepEqual(D.parseGithubDetail(ghJson({ body: null, comments: 5 })).comments, []);
});

test("parseGithubDetail finds a pull request node and clips long text", () => {
  const out = D.parseGithubDetail(ghJson({ body: "b".repeat(30000), state: "MERGED", comments: { nodes: [] } }, "pullRequest"));
  assert.equal(out.status, "merged");
  assert.equal(out.body.length, 20000);
});

test("jiraDetailUrl asks the fields of one issue and refuses a key that is not a key", () => {
  assert.equal(D.jiraDetailUrl({ url: "https://j.x/" }, "AB-1"), "https://j.x/rest/api/2/issue/AB-1?fields=description,comment,status,updated");
  assert.equal(D.jiraDetailUrl({ url: "https://j.x" }, "AB-1/../x"), null);
  assert.equal(D.jiraDetailUrl({}, "AB-1"), null);
});

test("parseJiraDetail converts the wiki markup, keeps the last 30 comments oldest first and skips malformed ones", () => {
  const comments = Array.from({ length: 35 }, (_, i) => ({ author: { displayName: `u${i}` }, created: `2026-11-01T00:${String(i).padStart(2, "0")}:00.000+0000`, body: `*c${i}*` }));
  const out = D.parseJiraDetail({ fields: {
    description: "h2. Plan\n* one", status: { name: "In Progress" }, updated: "2026-11-05T10:00:00.000+0000",
    comment: { comments: [...comments.reverse(), null, { author: {}, body: 5 }, { body: "anon", created: "x" }] },
  } });
  assert.equal(out.body, "## Plan\n- one");
  assert.equal(out.status, "In Progress");
  assert.equal(out.updatedAt, Date.parse("2026-11-05T10:00:00.000+0000"));
  assert.equal(out.comments.length, 30);
  assert.deepEqual(out.comments.at(-1), { author: "u34", at: Date.parse("2026-11-01T00:34:00.000+0000"), body: "**c34**" });
  assert.ok(out.comments.every((c, i, all) => i === 0 || all[i - 1].at <= c.at));
});

test("parseJiraDetail gives null without fields and falls back to the user name", () => {
  assert.equal(D.parseJiraDetail({}), null);
  const out = D.parseJiraDetail({ fields: { comment: { comments: [{ author: { name: "ann" }, created: "2026-11-01T00:00:00.000+0000", body: "x" }] } } });
  assert.equal(out.body, "");
  assert.equal(out.comments[0].author, "ann");
});

test("parseGitlabDetail drops system notes, orders oldest first and keeps the last 30", () => {
  const notes = Array.from({ length: 33 }, (_, i) => ({ system: false, author: { name: `n${i}`, username: `u${i}` }, created_at: `2026-11-01T00:${String(i).padStart(2, "0")}:00Z`, body: `b${i}` }));
  const out = D.parseGitlabDetail({
    mr: { description: "desc", state: "opened", updated_at: "2026-11-04T00:00:00Z" },
    notes: [{ system: true, author: { name: "sys" }, created_at: "2026-11-09T00:00:00Z", body: "merged" }, ...notes.reverse(), 7, { system: false }],
  });
  assert.equal(out.body, "desc");
  assert.equal(out.status, "opened");
  assert.equal(out.comments.length, 30);
  assert.equal(out.comments[0].author, "n3");
  assert.equal(out.comments.at(-1).body, "b32");
  assert.ok(out.comments.every((c) => c.author !== "sys"));
});

test("parseGitlabDetail gives null without an MR and takes the username when the name is missing", () => {
  assert.equal(D.parseGitlabDetail({ mr: null, notes: [] }), null);
  const out = D.parseGitlabDetail({ mr: { description: null }, notes: [{ author: { username: "kim" }, created_at: "2026-11-01T00:00:00Z", body: "hi" }] });
  assert.deepEqual([out.body, out.comments[0].author], ["", "kim"]);
});
