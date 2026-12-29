import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEpicRef, epicRefs, tabName, withEpics, ownName, withEpicName } from "../lib/epic-ref.js";

const GH = { ref: "github:owner/repo#12", source: "github", key: "owner/repo#12", owner: "owner", repo: "repo", n: 12 };
const JIRA = { ref: "jira:AB-2015", source: "jira", key: "AB-2015" };

test("parseEpicRef accepts the prefixed, bare and url forms", () => {
  assert.deepEqual(parseEpicRef("github:owner/repo#12"), GH);
  assert.deepEqual(parseEpicRef("jira:AB-2015"), JIRA);
  assert.deepEqual(parseEpicRef("owner/repo#12"), GH);
  assert.deepEqual(parseEpicRef("AB-2015"), JIRA);
  assert.deepEqual(parseEpicRef("  https://github.com/owner/repo/issues/12  "), GH);
  assert.deepEqual(parseEpicRef("https://jira.example.com/browse/AB-2015"), JIRA);
});

test("parseEpicRef takes a typed lower-case Jira key, bare or in a browse link, as the upper-case key", () => {
  assert.deepEqual(parseEpicRef("ab-2015"), JIRA);
  assert.deepEqual(parseEpicRef("https://jira.example.com/browse/ab-2015"), JIRA);
  assert.deepEqual(parseEpicRef("Ab-2015"), JIRA);
});

test("parseEpicRef rejects everything else", () => {
  for (const bad of ["", "abc", 42, null, "github:owner#1", "https://example.com/x", "owner/repo#0", "jira:ab-1"]) {
    assert.equal(parseEpicRef(bad), null, String(bad));
  }
});

test("epicRefs keeps valid refs, once, in order", () => {
  assert.deepEqual(epicRefs(["jira:AB-1", 7, "jira:AB-1", "x", "github:o/r#2"]), ["jira:AB-1", "github:o/r#2"]);
  assert.deepEqual(epicRefs("jira:AB-1"), []);
});

test("tabName drops tags and prefixes and cuts at ( or :", () => {
  assert.equal(tabName("[DEV] Эпик: самозапись читателей (self-serve вход в каталог)"), "Самозапись читателей");
  assert.equal(tabName("epic: Overdue: phase two"), "Overdue");
  assert.equal(tabName("Plain"), "Plain");
});

test("tabName handles an English epic word and a title that starts with a bracket", () => {
  assert.equal(tabName("[DEV] Epic: self-service holds (v1)"), "Self-service holds");
  assert.equal(tabName("(v1) rollout"), "(v1) rollout");
  assert.equal(tabName("(a title that is far too long to fit)").length, 24);
});

test("tabName caps at 24 characters with an ellipsis", () => {
  const out = tabName("abcdefghijklmnopqrstuvwxyz0123456789");
  assert.equal(out.length, 24);
  assert.ok(out.endsWith("…"));
});

test("withEpics writes trackers.epics and leaves the rest of the file alone", () => {
  const raw = '{\n  "language": "ru",\n  "trackers": {\n    "freshDays": 7\n  }\n}\n';
  const out = withEpics(raw, ["jira:AB-1"]);
  assert.deepEqual(JSON.parse(out), { language: "ru", trackers: { freshDays: 7, epics: ["jira:AB-1"] } });
  assert.ok(out.startsWith('{\n  "language": "ru",'));
  assert.equal(withEpics(out, ["jira:AB-1"]), out);
});

test("withEpics drops the key for an empty list and creates trackers when missing", () => {
  assert.deepEqual(JSON.parse(withEpics('{"a": 1}\n', ["jira:AB-1"])), { a: 1, trackers: { epics: ["jira:AB-1"] } });
  assert.deepEqual(JSON.parse(withEpics('{"trackers": {"epics": ["jira:AB-1"]}}', [])), { trackers: {} });
});

test("the add list shows a GitHub epic without its owner and a title without the tag and the epic word", async () => {
  const { listKey, epicTitle } = await import("../lib/epic-ref.js");
  assert.equal(listKey("github:Eastley/eastley-backend#567"), "eastley-backend#567");
  assert.equal(listKey("jira:AB-2015"), "AB-2015");
  assert.equal(listKey("junk"), "junk");
  assert.equal(epicTitle("[DEV] Эпик: история выдач"), "История выдач");
  assert.equal(epicTitle("Каталог: рубрики"), "Каталог: рубрики");
});

test("ownName trims and caps at 40; empty, blank or the automatic name means no own name", () => {
  assert.equal(ownName("  Holds  ", "Loans"), "Holds");
  assert.equal(ownName("b".repeat(45), "Loans"), "b".repeat(40));
  for (const none of ["", "   ", " Loans ", null]) assert.equal(ownName(none, "Loans"), null, String(none));
});

test("withEpicName writes one name under trackers.epicNames, keeps the others and removes it with null", () => {
  const raw = '{\n  "trackers": {\n    "epics": ["jira:AB-1", "github:o/r#5"]\n  }\n}\n';
  const one = withEpicName(raw, "jira:AB-1", "Holds");
  assert.deepEqual(JSON.parse(one).trackers, { epics: ["jira:AB-1", "github:o/r#5"], epicNames: { "jira:AB-1": "Holds" } });
  const two = withEpicName(one, "github:o/r#5", "Overdue");
  assert.deepEqual(JSON.parse(two).trackers.epicNames, { "jira:AB-1": "Holds", "github:o/r#5": "Overdue" });
  assert.deepEqual(JSON.parse(withEpicName(two, "jira:AB-1", null)).trackers.epicNames, { "github:o/r#5": "Overdue" });
  assert.equal(withEpicName(raw, "jira:AB-1", null), raw);
  assert.deepEqual(JSON.parse(withEpicName('{"a": 1}', "jira:AB-1", "X")), { a: 1, trackers: { epicNames: { "jira:AB-1": "X" } } });
});
