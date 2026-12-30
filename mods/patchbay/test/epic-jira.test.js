import { test } from "node:test";
import assert from "node:assert/strict";
import {
  jiraFieldsUrl, epicLinkField, jiraEpicUrls, jiraSubtasksUrl, parseJiraEpic,
  jiraMyselfUrl, jiraMyEpicsUrl, epicKeysOf, jiraEpicTitlesUrl, parseJiraEpics,
} from "../lib/epic-jira.js";

const CFG = { url: "https://jira.example.com/" };
const status = (name, key) => ({ name, statusCategory: { key } });
const issue = (key, f = {}) => ({ key, fields: { summary: `S ${key}`, status: status("Open", "new"), issuetype: { name: "Story" }, updated: "2026-11-02T10:00:00.000+0300", issuelinks: [], ...f } });
const blockedBy = (key, st) => ({ type: { inward: "is blocked by", outward: "blocks" }, inwardIssue: { key, fields: { status: st } } });
const blocks = (key) => ({ type: { inward: "is blocked by", outward: "blocks" }, outwardIssue: { key } });

const stories = { issues: [issue("AB-2"), issue("AB-3", { status: status("Done", "done") })] };
const subtasks = {
  issues: [
    issue("AB-4", { parent: { key: "AB-2" }, issuetype: { name: "Sub-task" }, status: status("Done", "done") }),
    issue("AB-5", { parent: { key: "AB-2" }, issuetype: { name: "Sub-task" }, status: status("Done", "done") }),
    issue("AB-6", { parent: { key: "AB-3" }, issuetype: { name: "Sub-task" }, assignee: { name: "me", displayName: "Me" } }),
    issue("AB-7", { parent: { key: "AB-3" }, issuetype: { name: "Sub-task" }, assignee: { name: "bob" }, issuelinks: [blockedBy("AB-9", status("In Progress", "indeterminate")), blockedBy("AB-8", status("Closed", "done")), blocks("AB-10")] }),
  ],
};

test("epicLinkField: the field of the Epic Link type whatever its name, else the one named Epic Link, null when absent", () => {
  const typed = { id: "customfield_10101", name: "Ссылка на эпик", schema: { custom: "com.pyxis.greenhopper.jira:gh-epic-link" } };
  assert.equal(epicLinkField([{ id: "customfield_9", name: "Epic Link" }, typed]), "customfield_10101");
  assert.equal(epicLinkField([{ id: "summary", name: "Summary" }, { id: "customfield_10014", name: "Epic Link" }]), "customfield_10014");
  assert.equal(epicLinkField([{ id: "summary", name: "Summary" }]), null);
  assert.equal(epicLinkField({}), null);
});

test("url builders: base without a trailing slash, JQL encoded", () => {
  assert.equal(jiraFieldsUrl(CFG), "https://jira.example.com/rest/api/2/field");
  assert.equal(jiraMyselfUrl(CFG), "https://jira.example.com/rest/api/2/myself");
  const { epic, stories: st } = jiraEpicUrls(CFG, "AB-1", "customfield_10014");
  assert.equal(epic, "https://jira.example.com/rest/api/2/issue/AB-1?fields=summary,status");
  assert.equal(st, `https://jira.example.com/rest/api/2/search?jql=${encodeURIComponent("cf[10014]=AB-1")}&fields=summary,status,issuetype,assignee,updated,issuelinks,priority&maxResults=100`);
  for (const none of [null, "epic_link"]) {
    assert.equal(jiraEpicUrls(CFG, "AB-1", none).stories, `https://jira.example.com/rest/api/2/search?jql=${encodeURIComponent('"Epic Link"=AB-1')}&fields=summary,status,issuetype,assignee,updated,issuelinks,priority&maxResults=100`);
  }
  assert.equal(jiraSubtasksUrl(CFG, ["AB-2", "AB-3"]), `https://jira.example.com/rest/api/2/search?jql=${encodeURIComponent("parent in (AB-2,AB-3)")}&fields=summary,status,issuetype,assignee,updated,issuelinks,priority,parent&maxResults=200`);
  assert.equal(jiraSubtasksUrl(CFG, []), null);
  assert.equal(jiraMyEpicsUrl(CFG, "customfield_10014"), `https://jira.example.com/rest/api/2/search?jql=${encodeURIComponent("assignee=currentUser() AND resolution=Unresolved AND cf[10014] is not EMPTY")}&fields=customfield_10014&maxResults=100`);
  assert.equal(jiraEpicTitlesUrl(CFG, ["AB-1", "AB-20"]), `https://jira.example.com/rest/api/2/search?jql=${encodeURIComponent("key in (AB-1,AB-20)")}&fields=summary&maxResults=100`);
  assert.equal(jiraEpicTitlesUrl(CFG, []), null);
});

test("parseJiraEpic: two stories and four subtasks with parents, done, mine and blockers", () => {
  const e = parseJiraEpic({ epic: issue("AB-1", { summary: "The epic" }), stories, subtasks }, { key: "AB-1", baseUrl: "https://jira.example.com/", me: "me" });
  assert.deepEqual([e.ref, e.source, e.key, e.title, e.url], ["jira:AB-1", "jira", "AB-1", "The epic", "https://jira.example.com/browse/AB-1"]);
  assert.equal("at" in e || "error" in e, false);
  assert.deepEqual(e.items.map((i) => [i.key, i.parent, i.done]), [["AB-2", null, false], ["AB-3", null, true], ["AB-4", "AB-2", true], ["AB-5", "AB-2", true], ["AB-6", "AB-3", false], ["AB-7", "AB-3", false]]);
  const [a, , d, , f, g] = e.items;
  assert.deepEqual(a, { key: "AB-2", repo: null, title: "S AB-2", url: "https://jira.example.com/browse/AB-2", done: false, status: "Open", type: "Story", parent: null, assignee: null, deps: [], updatedAt: Date.parse("2026-11-02T10:00:00+03:00") });
  assert.equal(d.type, "Sub-task");
  assert.deepEqual(f.assignee, { name: "Me", me: true });
  assert.deepEqual(g.assignee, { name: "bob", me: false });
  assert.deepEqual(g.deps, [{ key: "AB-9", done: false }, { key: "AB-8", done: true }]);
});

test("parseJiraEpic: empty or broken answers give an epic without items", () => {
  const e = parseJiraEpic({ epic: null, stories: null, subtasks: { issues: [{ nope: 1 }, issue("AB-4")] } }, { key: "AB-1", baseUrl: "https://j", me: "" });
  assert.deepEqual([e.title, e.items], ["", []]);
});

test("epicKeysOf: distinct epic keys from the field, issues without it skipped", () => {
  const json = { issues: [issue("A-1", { customfield_10014: "AB-1" }), issue("A-2", { customfield_10014: "AB-1" }), issue("A-3", { customfield_10014: "AB-5" }), issue("A-4")] };
  assert.deepEqual(epicKeysOf(json, "customfield_10014"), ["AB-1", "AB-5"]);
  assert.deepEqual(epicKeysOf(null, "customfield_10014"), []);
});

test("parseJiraEpics: ref, key, title and browse url", () => {
  assert.deepEqual(parseJiraEpics({ issues: [issue("AB-1", { summary: "One" })] }, "https://jira.example.com/"), [{ ref: "jira:AB-1", key: "AB-1", title: "One", url: "https://jira.example.com/browse/AB-1" }]);
  assert.deepEqual(parseJiraEpics({}, "https://j"), []);
});
