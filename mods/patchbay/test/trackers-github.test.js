import { test } from "node:test";
import assert from "node:assert/strict";
import { githubReviewed, githubCommentedAt, githubMarks, parseGithubPrs, githubRequests } from "../lib/trackers-github.js";

const T1 = Date.parse("2026-11-01T10:00:00Z");
const T2 = Date.parse("2026-11-02T10:00:00Z");
const T3 = Date.parse("2026-11-03T10:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const review = (login, at, state = "COMMENTED", oid = "o") => ({ author: { login }, submittedAt: iso(at), state, commit: { oid } });
const json = (nodes, login = "me") => ({ data: { viewer: { login }, search: { nodes } } });

test("githubReviewed: a pending review or another login is not mine; the latest submitted wins", () => {
  const reviews = [review("me", T1, "APPROVED", "first"), review("bob", T3, "APPROVED", "bobs"), review("me", T3, "PENDING", "pending"),
    review("me", T2, "CHANGES_REQUESTED", "second"), { author: { login: "me" }, submittedAt: "junk", commit: { oid: "bad" } }, null, 5];
  assert.deepEqual(githubReviewed(reviews, "me"), { reviewedAt: T2, reviewedHead: "second" });
  assert.deepEqual(githubReviewed(reviews, "bob"), { reviewedAt: T3, reviewedHead: "bobs" });
  assert.deepEqual(githubReviewed(reviews, "nobody"), { reviewedAt: null, reviewedHead: null });
  assert.deepEqual(githubReviewed(reviews, null), { reviewedAt: null, reviewedHead: null });
  assert.deepEqual(githubReviewed(reviews, ""), { reviewedAt: null, reviewedHead: null });
  assert.deepEqual(githubReviewed(undefined, "me"), { reviewedAt: null, reviewedHead: null });
  assert.deepEqual(githubReviewed([{ author: { login: "me" }, submittedAt: iso(T1), state: "APPROVED" }], "me"), { reviewedAt: T1, reviewedHead: null });
});

test("parseGithubPrs: a node with only a number gives every field at its empty value", () => {
  assert.deepEqual(parseGithubPrs(json([{ number: 5 }])), [{ source: "github", id: "github:!5", iid: 5, repo: "", title: "", url: "", author: "", mine: false,
    draft: false, fork: false, branch: null, updatedAt: 0, notes: 0, head: null, headAt: null, reviewedAt: null, reviewedHead: null, checks: [], approval: { state: "none", have: null, need: null },
    approvedByMe: false, commentedByMe: false, replies: 0 }]);
  assert.deepEqual(parseGithubPrs(json([{ title: "no number" }, null, 7])), []);
  assert.deepEqual(parseGithubPrs({}), []);
});

test("parseGithubPrs: reviewedAt is the later of my review and my comment; notes are others' totals minus mine", () => {
  const node = (o) => ({ number: 9, author: { login: "bob" }, repository: { nameWithOwner: "o/n" }, headRefOid: "h1", ...o });
  const mine = (at) => ({ author: { login: "me" }, createdAt: iso(at) });
  const both = parseGithubPrs(json([
    node({ reviews: { totalCount: 4, nodes: [review("me", T1, "APPROVED", "r1"), review("bob", T3)] }, comments: { totalCount: 3, nodes: [mine(T2), { author: { login: "bob" }, createdAt: iso(T3) }] } }),
    node({ number: 10, reviews: { totalCount: 1, nodes: [review("me", T3, "APPROVED", "r3")] }, comments: { totalCount: 1, nodes: [mine(T1)] } }),
    node({ number: 11, reviews: { totalCount: 0, nodes: [] }, comments: { totalCount: 1, nodes: [mine(T2)] } }),
    node({ number: 12, reviews: { totalCount: 2, nodes: [review("me", T1), review("me", T2)] }, comments: { nodes: [mine(T3), mine(T3)] } }),
  ]));
  const expected = [
    ["my comment is later than my review; the head is the review's", [9, T2, "r1", 2 + 3]],
    ["my review is later; nothing of others'", [10, T3, "r3", 0]],
    ["a comment only: no head", [11, T2, null, 0]],
    ["no totalCount: 0 notes, never below zero", [12, T3, "o", 0]],
  ];
  assert.equal(both.length, expected.length);
  expected.forEach(([what, row], i) => assert.deepEqual([both[i].iid, both[i].reviewedAt, both[i].reviewedHead, both[i].notes], row, what));
  assert.equal(both[0].id, "github:o/n!9");
  assert.equal(githubCommentedAt([mine(T1), mine(T3), { author: { login: "bob" }, createdAt: iso(T3 + 1) }, null], "me"), T3);
  assert.equal(githubCommentedAt([mine(T1)], null), null);
});

test("parseGithubPrs: me \"\" is no one", () => {
  const node = { number: 3, author: { login: "" }, reviews: { totalCount: 1, nodes: [review("", T1)] }, comments: { totalCount: 1, nodes: [{ author: { login: "" }, createdAt: iso(T1) }] } };
  const [p] = parseGithubPrs(json([node], ""), "");
  assert.equal(p.mine, false);
  assert.deepEqual([p.reviewedAt, p.reviewedHead], [null, null]);
  const [viewerless] = parseGithubPrs(json([node], ""));
  assert.equal(viewerless.mine, false, "no viewer login is no one either");
  const [named] = parseGithubPrs(json([{ ...node, author: { login: "me" } }]));
  assert.equal(named.mine, true, "the viewer is me by default");
});

test("github notes: totalCount counts every comment and review, but mine are known only among the last 50 nodes the query asks for", () => {
  const [, mine] = githubRequests({}, T1);
  assert.match(mine.args[3], /comments\(last: 50\)/);
  assert.match(mine.args[3], /reviews\(last: 50\)/);
  const nodes = [{ author: { login: "me" }, createdAt: iso(T1) }, { author: { login: "bob" }, createdAt: iso(T1) }];
  const [p] = parseGithubPrs(json([{ number: 1, comments: { totalCount: 60, nodes }, reviews: { totalCount: 0, nodes: [] } }]));
  assert.equal(p.notes, 59);
});

test("githubRequests: gh api graphql argument arrays, each named, a review repo's labelled owner/name or owner/*", () => {
  const reqs = githubRequests({ reviewRepos: ["github:o/n", "github:o2/*"] }, T1);
  assert.deepEqual(reqs.map((r) => [r.name, r.label]), [["issues", null], ["mine", null], ["repo", "o/n"], ["repo", "o2/*"]]);
  assert.ok(reqs.every((r) => r.args.length === 4 && r.args[2] === "-f" && r.args[3].startsWith("query=")));
});

test("parseGithubPrs: check runs and a status context give ok, run and fail; approval comes from reviewDecision", () => {
  const rollup = (nodes) => ({ commits: { nodes: [{ commit: { committedDate: iso(T1), statusCheckRollup: { contexts: { nodes } } } }] } });
  const [pr] = parseGithubPrs(json([{ number: 3, reviewDecision: "CHANGES_REQUESTED", ...rollup([
    { __typename: "CheckRun", name: "build", status: "COMPLETED", conclusion: "SUCCESS" },
    { __typename: "CheckRun", name: "lint", status: "IN_PROGRESS", conclusion: null },
    { __typename: "CheckRun", name: "skip", status: "COMPLETED", conclusion: "SKIPPED" },
    { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE" },
    { __typename: "StatusContext", context: "ci/old", state: "PENDING" },
    { __typename: "StatusContext", context: "ci/ok", state: "SUCCESS" },
    { __typename: "StatusContext", context: "ci/bad", state: "ERROR" },
    { __typename: "Other" }, null,
  ]) }]));
  assert.deepEqual(pr.checks, [
    { name: "build", outcome: "ok" }, { name: "lint", outcome: "run" }, { name: "skip", outcome: "ok" }, { name: "test", outcome: "fail" },
    { name: "ci/old", outcome: "run" }, { name: "ci/ok", outcome: "ok" }, { name: "ci/bad", outcome: "fail" }]);
  assert.deepEqual(pr.approval, { state: "changes", have: null, need: null });
  const approved = parseGithubPrs(json([{ number: 4, reviewDecision: "APPROVED", commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }]))[0];
  assert.deepEqual(approved.checks, []);
  assert.equal(approved.approval.state, "approved");
});

test("githubRequests: the pull request query asks for reviewDecision and the check rollup", () => {
  const q = githubRequests({}, 0)[1].args[3];
  assert.match(q, /reviewDecision/);
  assert.match(q, /statusCheckRollup \{ contexts\(first: 40\)/);
});

test("github marks: an approval is not a comment; replies are others' comments and reviews after my last comment; a later change request takes the approval back", () => {
  const T4 = Date.parse("2026-11-04T10:00:00Z"), T5 = Date.parse("2026-11-05T10:00:00Z");
  const comment = (login, at) => ({ author: { login }, createdAt: iso(at) });
  const approved = [review("me", T1, "APPROVED")];
  assert.deepEqual(githubMarks(approved, [comment("bob", T2)], "me"), { approvedByMe: true, commentedByMe: false, replies: 0 });
  const talk = [...approved, review("me", T3, "COMMENTED"), review("bob", T4, "COMMENTED"), review("bob", T4, "PENDING")];
  assert.deepEqual(githubMarks(talk, [comment("bob", T2), comment("bob", T5)], "me"), { approvedByMe: true, commentedByMe: true, replies: 2 });
  assert.equal(githubMarks([...talk, review("me", T5, "CHANGES_REQUESTED")], [], "me").approvedByMe, false);
  assert.deepEqual(githubMarks(undefined, undefined, null), { approvedByMe: false, commentedByMe: false, replies: 0 });
});
