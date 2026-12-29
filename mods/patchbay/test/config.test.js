import { test } from "node:test";
import assert from "node:assert/strict";
import { MESSAGES } from "../lib/trackers.js";
import { parseConfig, projectForCwd, DEFAULT_CONFIG } from "../lib/config.js";

const HOME = "/Users/a";
const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "root", name: "Eastley", type: "code-product", folder: "~/IdeaProjects/Eastley" },
    { id: "backend", name: "backend", type: "code-product", folder: "~/IdeaProjects/Eastley/Eastley-backend",
      worktreeRoots: ["~/.herdr-worktrees/Eastley-backend/"] } ] },
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC",
      repos: ["~/IdeaProjects/Ashdown/patrons-SVC"], worktreeRoots: ["~/orca/workspaces/patrons-OPC"] } ] } ] }), HOME);

test("defaults fill missing fields; a project without its own grouping has null, so the sidebar's grouping applies", () => {
  assert.equal(cfg.language, "en"); assert.equal(cfg.theme, "dark"); assert.equal(cfg.defaultAgent, "claude");
  assert.equal(cfg.sidebar.expandOnlyCurrent, true); assert.equal(cfg.sidebar.hidePreviews, false);
  assert.equal(cfg.worlds[0].projects[0].grouping, null); assert.deepEqual(cfg.worlds[0].projects[0].repos, []);
});
test("paths are absolute without trailing slash", () => {
  assert.equal(cfg.worlds[0].projects[1].worktreeRoots[0], "/Users/a/.herdr-worktrees/Eastley-backend");
});
test("longest prefix wins for nested project folders", () => {
  assert.deepEqual(projectForCwd(cfg, "/Users/a/IdeaProjects/Eastley/Eastley-backend/src"), { worldId: "fw", projectId: "backend" });
  assert.deepEqual(projectForCwd(cfg, "/Users/a/IdeaProjects/Eastley/docs"), { worldId: "fw", projectId: "root" });
});
test("second repo and worktree roots belong to the project", () => {
  assert.equal(projectForCwd(cfg, "/Users/a/IdeaProjects/Ashdown/patrons-SVC").projectId, "patrons");
  assert.equal(projectForCwd(cfg, "/Users/a/orca/workspaces/patrons-OPC/ab-2012").projectId, "patrons");
});
test("a project's base branch: kept when git takes it as a ref and cannot read it as an option (no leading - or /, no .., //, @{, no / or . at the end, no .lock ending, only letters, digits and . _ / -), else none", () => {
  const base = (v) => parseConfig(JSON.stringify({ worlds: [{ id: "w", projects: [{ id: "p", folder: "/x", baseBranch: v }] }] }), HOME)
    .worlds[0].projects[0].baseBranch;
  assert.equal(base(" develop "), "develop");
  assert.equal(base("release/2.0"), "release/2.0");
  assert.equal(base("--orphan"), null);
  assert.equal(base(""), null);
  assert.equal(base(7), null);
  for (const bad of ["-x", "/x", "a..b", "a//b", "a@{1}", "a/", "a.", "x.lock", "a b", "a~1", "a:b"]) assert.equal(base(bad), null, bad);
  for (const ok of ["feature/x_1", "v1.2", "a-b"]) assert.equal(base(ok), ok);
});
test("prefix match respects path boundaries", () => {
  assert.equal(projectForCwd(cfg, "/Users/a/IdeaProjects/Ashdown/patrons-OPC-old"), null);
});
test("unknown folder and broken JSON", () => {
  assert.equal(projectForCwd(cfg, "/tmp/x"), null);
  assert.deepEqual(parseConfig("{oops", HOME), DEFAULT_CONFIG);
});

test("config: trackers defaults, bad values fall back, a blank first message stays empty, unknown keys elsewhere survive", () => {
  const d = parseConfig("{}", "/h").trackers;
  assert.deepEqual([d.jira, d.gitlab, d.reviewRepos, d.freshDays, d.refresh], [{ url: null }, { url: null }, [], 14, 15]);
  assert.deepEqual(d.columns.blocked, ["Blocked"]); assert.equal(d.messages.start, MESSAGES.en.start);
  assert.equal(parseConfig('{"language":"ru"}', "/h").trackers.messages.review, "{url}");
  const c = parseConfig(JSON.stringify({ mine: 1, trackers: { jira: { url: "https://j.x.com/" }, gitlab: { url: "http://gl.x.com" }, reviewRepos: ["gitlab:g/p", "g/p", 5, "github:o/*", "gitlab:g/p"],
    freshDays: 3, refresh: 5, columns: { doing: ["A"], todo: [], blocked: "x" }, messages: { start: "S {key}", review: "  " } } }), "/h").trackers;
  assert.deepEqual([c.jira.url, c.gitlab.url, c.freshDays, c.refresh], ["https://j.x.com", null, 14, 5]);
  assert.deepEqual(c.reviewRepos, ["gitlab:g/p", "github:o/*"]);
  assert.deepEqual([c.columns.doing, c.columns.blocked], [["A"], ["Blocked"]]);
  assert.deepEqual(c.columns.todo, d.columns.todo);
  assert.equal(c.messages.start, "S {key}"); assert.equal(c.messages.review, "");
  assert.equal(c.messages.ideaIssue, MESSAGES.en.ideaIssue);
  assert.equal(parseConfig('{"language":"ru"}', "/h").trackers.messages.ideaIssue, MESSAGES.ru.ideaIssue);
  assert.deepEqual(parseConfig('{"trackers": 5}', "/h").trackers, d);
  assert.deepEqual(parseConfig("{oops", "/h").trackers, d);
});


test("a tracker address is https, as the token goes in a header; http only for a server on this machine; never with credentials in it", () => {
  for (const bad of ["ftp://x.com", "http://j.x.com", "https://u:p@j.x.com", "j.x.com", "https://", 5, null]) {
    assert.equal(parseConfig(JSON.stringify({ trackers: { jira: { url: bad } } }), "/h").trackers.jira.url, null, String(bad));
  }
  for (const ok of ["http://localhost:8080", "http://127.0.0.1/jira", "https://j.x.com:8443/jira/"]) {
    assert.equal(parseConfig(JSON.stringify({ trackers: { jira: { url: ok } } }), "/h").trackers.jira.url, ok.replace(/\/$/, ""));
  }
});

test("sidebar.startTab \"agents\" (the removed Agents view) reads as status; a file from before the three-view sidebar keeps working, its sections and queueRows ignored", () => {
  assert.equal(parseConfig(JSON.stringify({ sidebar: { startTab: "agents" } }), "/Users/x").sidebar.startTab, "status");
  const old = parseConfig(JSON.stringify({ language: "ru", sidebar: { queueRows: 1, hidePreviews: true,
    sections: [{ id: "worlds", shown: true }, { id: "queue", shown: false }] } }), "/Users/x");
  assert.equal(old.language, "ru"); assert.equal(old.sidebar.hidePreviews, true); assert.equal(old.sidebar.startTab, "last");
  assert.ok(!("sections" in old.sidebar) && !("queueRows" in old.sidebar));
});

test("a world's hue already in the file is kept as it is, even one off the offered list; one that is not a number is 0", () => {
  const hue = (v) => parseConfig(JSON.stringify({ worlds: [{ id: "w", hue: v }] }), HOME).worlds[0].hue;
  assert.equal(hue(123), 123);
  assert.equal(hue(250), 250);
  assert.equal(hue("250"), 0);
  assert.equal(hue(null), 0);
});

test("trackers.epics keeps valid refs once and drops junk; missing means empty", () => {
  const parse = (epics) => parseConfig(JSON.stringify({ trackers: { epics } }), HOME).trackers.epics;
  assert.deepEqual(parse(["jira:AB-1", "x", 3, "jira:AB-1", "github:o/r#5"]), ["jira:AB-1", "github:o/r#5"]);
  assert.deepEqual(parse("jira:AB-1"), []);
  assert.deepEqual(parseConfig("{}", HOME).trackers.epics, []);
  assert.deepEqual(DEFAULT_CONFIG.trackers.epics, []);
});

test("trackers.epicNames keeps a trimmed, capped name per ref that parses and drops junk; missing means none", () => {
  const parse = (epicNames) => parseConfig(JSON.stringify({ trackers: { epicNames } }), HOME).trackers.epicNames;
  assert.deepEqual(parse({ "jira:AB-1": "  Holds  ", "x": "Junk", "github:o/r#5": "", "jira:AB-2": "   ", "jira:AB-3": 7, "AB-4": "Bare" }),
    { "jira:AB-1": "Holds", "jira:AB-4": "Bare" });
  assert.equal(parse({ "jira:AB-1": "a".repeat(50) })["jira:AB-1"], "a".repeat(40));
  for (const bad of [null, "x", ["jira:AB-1"], 5]) assert.deepEqual(parse(bad), {}, String(bad));
  assert.deepEqual(parseConfig("{}", HOME).trackers.epicNames, {});
  assert.deepEqual(DEFAULT_CONFIG.trackers.epicNames, {});
});

test("a first-message text the owner cleared stays empty; an absent one is the link; startWorktree is not read", () => {
  const m = (messages) => parseConfig(JSON.stringify({ trackers: { messages } }), "/h").trackers.messages;
  assert.equal(m({ review: "" }).review, "");
  assert.equal(m({ review: "   " }).review, "");
  assert.equal(m({}).review, "{url}");
  assert.equal(m({ review: 5 }).review, "{url}");
  assert.equal(m({ start: "S {key}" }).start, "S {key}");
  assert.equal("startWorktree" in m({ startWorktree: "W" }), false);
  assert.equal(m({ ideaIssue: "  " }).ideaIssue, MESSAGES.en.ideaIssue);
});

test("notices: keep is one of 5, 10, 30 seconds or 0 (until closed), merge a boolean; anything else falls back to 10 and true", () => {
  assert.deepEqual(parseConfig(JSON.stringify({ notices: { keep: 0, merge: false } }), "/h").notices, { keep: 0, merge: false });
  assert.deepEqual(parseConfig(JSON.stringify({ notices: { keep: 7, merge: "no" } }), "/h").notices, { keep: 10, merge: true });
  assert.deepEqual(parseConfig("{}", "/h").notices, { keep: 10, merge: true });
});
