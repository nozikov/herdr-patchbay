import { test } from "node:test";
import assert from "node:assert/strict";
import { setTask, parseStore, serializeStore, pruneRecords } from "../lib/store.js";
import { taskOf, folderTaskOf } from "../lib/task.js";
import { applySettings, settingsChange, taskTitle } from "../lib/session-settings.js";

const NOW = Date.UTC(2026, 10, 23, 12);
const EMPTY = { version: 1, records: {} };
const BRANCH = "feature/AB-2039-bookmarks";

test("setTask: a key is stored and lifts the no-task mark; an empty key marks the session as having no task", () => {
  const cleared = setTask(EMPTY, "s1", "");
  assert.equal(cleared.records.s1.noTask, true);
  assert.equal(cleared.records.s1.task, null);
  const set = setTask(cleared, "s1", "AB-2047");
  assert.equal(set.records.s1.task, "AB-2047");
  assert.equal(set.records.s1.noTask, false);
});

test("taskOf: the own task wins, then the branch; a cleared task stays empty even with a key in the branch and folder", () => {
  assert.equal(taskOf({ task: "AB-2047" }, BRANCH, "/h/x"), "AB-2047");
  assert.equal(taskOf(undefined, BRANCH, "/h/x"), "AB-2039");
  assert.equal(taskOf({ noTask: true }, BRANCH, "/h/AB-2028"), null);
});

test("folderTaskOf: the folder key, unless the session has its task cleared", () => {
  assert.equal(folderTaskOf({ cwd: "/h/wt/AB-2028" }), "AB-2028");
  assert.equal(folderTaskOf({ cwd: "/h/wt/AB-2028", noTask: true }), null);
});

test("a cleared task survives saving and reading the store, and keeps the record from being pruned", () => {
  const store = parseStore(serializeStore(setTask(EMPTY, "s1", "")));
  assert.equal(store.records.s1.noTask, true);
  const old = { ...store, records: { s1: { ...store.records.s1, firstSeenAt: NOW - 30 * 86400000 } } };
  assert.ok(pruneRecords(old, [], NOW).records.s1);
});

test("applySettings: only the fields sent are changed", () => {
  const base = { version: 1, records: { s1: { name: "Старое", task: "AB-1", projectId: "a" } } };
  const named = applySettings(base, "s1", { name: "  Новое " }, NOW);
  assert.deepEqual([named.records.s1.name, named.records.s1.task, named.records.s1.projectId], ["Новое", "AB-1", "a"]);
  const moved = applySettings(base, "s1", { projectId: "b" }, NOW);
  assert.deepEqual([moved.records.s1.projectId, moved.records.s1.movedAt, moved.records.s1.task], ["b", NOW, "AB-1"]);
  const retasked = applySettings(base, "s1", { task: " AB-2047 " }, NOW);
  assert.equal(retasked.records.s1.task, "AB-2047");
  assert.equal(applySettings(base, "s1", { task: "" }, NOW).records.s1.noTask, true);
  assert.equal(applySettings(base, "s1", {}, NOW), base);
});

test("a coordinator's project is fixed: a project from its settings window is ignored", () => {
  const store = { version: 1, records: { c: { coordinates: "fw" } } };
  assert.equal(Object.hasOwn(applySettings(store, "c", { projectId: "backend" }, 1).records.c, "projectId"), false);
});

test("settingsChange: only what differs from the session is sent; an untouched form sends nothing", () => {
  const orig = { name: "Афиша", task: "AB-2039", projectId: "a" };
  assert.equal(settingsChange(orig, { name: " Афиша ", task: "AB-2039 ", projectId: "a" }), null);
  assert.deepEqual(settingsChange(orig, { name: "Афиша", task: "AB-2047", projectId: "a" }), { task: "AB-2047" });
  assert.deepEqual(settingsChange(orig, { name: "Афиша", task: "  ", projectId: "a" }), { task: "" });
  assert.deepEqual(settingsChange(orig, { name: "", task: "AB-2039", projectId: "b" }), { projectId: "b" });
  assert.deepEqual(settingsChange({ name: "x", task: "", projectId: null }, { name: "x", task: "", projectId: null }), null);
});

test("taskTitle: the tracker title by key in any case; a #N key finds a GitHub issue of any repo", () => {
  const issues = [{ key: "AB-2039", title: "Выставка о путешествиях" }, { key: "acme/app#31", title: "Третий источник" }];
  assert.equal(taskTitle(issues, "ab-2039"), "Выставка о путешествиях");
  assert.equal(taskTitle(issues, "#31"), "Третий источник");
  assert.equal(taskTitle(issues, "AB-1"), null);
  assert.equal(taskTitle(issues, ""), null);
  assert.equal(taskTitle(undefined, "AB-2039"), null);
});
