import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, allRows, itemsOf, nextTab, TABS, WIDE_TABS } from "../lib/find.js";

const row = (kind, title, extra = {}) => ({ id: `${kind}-${title}`, kind, title, where: "", ...extra });

test("matches hides outside rows unless wide", () => {
  const rows = [row("files", "a.js"), row("files", "ab.js", { outside: true })];
  assert.deepEqual(matches(rows, "a", false).map((r) => r.title), ["a.js"]);
  assert.deepEqual(matches(rows, "a", true).map((r) => r.title), ["a.js", "ab.js"]);
});

test("non-file rows match words as substrings of title, sub, meta and key", () => {
  const rows = [row("history", "x", { sub: "Плотность" }), row("tasks", "y")];
  assert.deepEqual(matches(rows, "плот").map((r) => r.title), ["x"]);
});

test("the All tab with an empty query is sessions then history", () => {
  const byKind = { sessions: [row("sessions", "s")], history: [row("history", "h")], tasks: [row("tasks", "t")], files: [], ideas: [], settings: [] };
  assert.deepEqual(allRows(byKind, "", true).map((r) => r.title), ["s", "h"]);
});

test("ranking: title hit first, then title containing, then other fields", () => {
  const byKind = {
    sessions: [],
    settings: [row("settings", "Плотность")],
    files: [],
    tasks: [row("tasks", "Чат: Плотность чата")],
    ideas: [],
    history: [row("history", "Разговор", { sub: "про плотность" })],
  };
  assert.deepEqual(allRows(byKind, "плотность", false).map((r) => r.kind), ["settings", "tasks", "history"]);
});

test("ties keep the kind order, then the input order", () => {
  const byKind = { sessions: [row("sessions", "ab")], settings: [row("settings", "ab")], files: [], tasks: [row("tasks", "ab 1"), row("tasks", "ab 2")], ideas: [], history: [] };
  assert.deepEqual(allRows(byKind, "ab", false).map((r) => r.id), ["sessions-ab", "settings-ab", "tasks-ab 1", "tasks-ab 2"]);
});

test("files come last in All: the owner seldom looks for files and many of them push the rest down", () => {
  const byKind = {
    sessions: [], settings: [], tasks: [], ideas: [],
    files: [row("files", "secrets.js", { lower: "secrets.js" }), row("files", "secret-asks.js", { lower: "secret-asks.js" })],
    history: [row("history", "Разговор", { sub: "про secrets" })],
  };
  assert.deepEqual(allRows(byKind, "secrets", false).map((r) => r.kind), ["history", "files", "files"]);
});

test("itemsOf picks the tab's rows", () => {
  const byKind = { tasks: [row("tasks", "t")] };
  assert.equal(itemsOf(byKind, "tasks", "", false).length, 1);
  assert.deepEqual(itemsOf(byKind, "ideas", "", false), []);
});

test("nextTab wraps both ways", () => {
  assert.equal(nextTab("all", -1), "settings");
  assert.equal(nextTab("settings", 1), "all");
  assert.equal(nextTab("all", 1), TABS[1]);
});

test("wide tabs are all and files", () => {
  assert.deepEqual([...WIDE_TABS], ["all", "files"]);
});
