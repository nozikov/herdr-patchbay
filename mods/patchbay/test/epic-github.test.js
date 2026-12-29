import { test } from "node:test";
import assert from "node:assert/strict";
import { githubEpicRequest, githubEpicsRequest, parseGithubEpic, parseGithubEpics, depsFromBody } from "../lib/epic-github.js";
import { parseEpicRef } from "../lib/epic-ref.js";

const REF = parseEpicRef("github:acme/api#10");
const sub = (n, o = {}) => ({ number: n, title: `T${n}`, url: `https://x/${n}`, state: "OPEN", updatedAt: "2026-11-02T10:00:00Z", body: "", repository: { nameWithOwner: "acme/api" }, assignees: { nodes: [] }, blockedBy: { nodes: [] }, ...o });
const epic = (nodes, viewer = "me") => ({ data: { viewer: { login: viewer }, repository: { issue: { title: "Epic", url: "https://x/10", state: "OPEN", subIssues: { nodes } } } } });

test("githubEpicRequest: one gh api graphql call for the issue, its sub-issues and the viewer", () => {
  const { args } = githubEpicRequest(REF);
  assert.deepEqual(args.slice(0, 3), ["api", "graphql", "-f"]);
  for (const part of ['owner: "acme"', 'name: "api"', "issue(number: 10)", "subIssues(first: 100)", "blockedBy(first: 30)", "viewer { login }"]) assert.ok(args[3].includes(part), part);
});

test("githubEpicsRequest: searches open epics that involve me", () => {
  assert.ok(githubEpicsRequest().args[3].includes("is:issue is:open involves:@me label:EPIC archived:false"));
});

test("parseGithubEpic: three sub-issues in two repos, one closed, one blocked, one with dependencies in the body", () => {
  const body = "## Зависит от\n- #555\n- Eastley/eastley-backend#559\n- #555\n\n## Other\n#777";
  const json = epic([
    sub(555, { state: "CLOSED", assignees: { nodes: [{ login: "bob" }] } }),
    sub(556, { repository: { nameWithOwner: "other/web" }, assignees: { nodes: [{ login: "bob" }, { login: "me" }] }, blockedBy: { nodes: [{ number: 555, state: "CLOSED", repository: { nameWithOwner: "acme/api" } }, { number: 9, state: "OPEN" }] } }),
    sub(557, { body }),
  ]);
  const e = parseGithubEpic(json, REF);
  assert.deepEqual([e.ref, e.source, e.key, e.title, e.url], ["github:acme/api#10", "github", "acme/api#10", "Epic", "https://x/10"]);
  assert.equal("at" in e || "error" in e, false);
  const [a, b, c] = e.items;
  assert.deepEqual([a.key, a.done, a.status, a.assignee, a.updatedAt], ["acme/api#555", true, "closed", { name: "bob", me: false }, Date.parse("2026-11-02T10:00:00Z")]);
  assert.deepEqual([b.key, b.repo, b.done, b.status, b.assignee], ["other/web#556", "other/web", false, "open", { name: "me", me: true }]);
  assert.deepEqual(b.deps, [{ key: "acme/api#555", done: true }, { key: "other/web#9", done: false }]);
  assert.deepEqual(c.deps, [{ key: "acme/api#555", done: true }, { key: "Eastley/eastley-backend#559", done: false }]);
  assert.deepEqual([c.type, c.parent, c.assignee], ["", null, null]);
});

test("parseGithubEpic: malformed nodes are skipped and a missing issue gives an empty epic", () => {
  const e = parseGithubEpic(epic([null, 5, { title: "no number" }, sub(1)]), REF);
  assert.deepEqual(e.items.map((i) => i.key), ["acme/api#1"]);
  const none = parseGithubEpic({}, REF);
  assert.deepEqual([none.title, none.url, none.items], ["", "", []]);
});

test("depsFromBody: the section ends at the next heading, #N elsewhere is ignored, duplicates are dropped", () => {
  const body = "See #1\n### depends on:\nneeds #2, a/b#3 and #2\nnot https://x/y#4\n# Next\n#5";
  assert.deepEqual(depsFromBody(body, "o/r"), ["o/r#2", "a/b#3"]);
  assert.deepEqual(depsFromBody("## Зависит от\r\n#8\r\n", "o/r"), ["o/r#8"]);
  assert.deepEqual(depsFromBody("#1 only", "o/r"), []);
  assert.deepEqual(depsFromBody(null, "o/r"), []);
});

test("parseGithubEpics: lists open epics with their refs and skips nodes without a repository", () => {
  const nodes = [{ number: 4, title: "A", url: "u4", repository: { nameWithOwner: "o/r" } }, { number: 5, title: "B", url: "u5" }, null, { title: "x" }];
  assert.deepEqual(parseGithubEpics({ data: { search: { nodes } } }), [{ ref: "github:o/r#4", key: "o/r#4", title: "A", url: "u4" }]);
  assert.deepEqual(parseGithubEpics({}), []);
});
