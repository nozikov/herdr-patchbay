import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { buildSidebar } from "../lib/tree.js";
import { foldedDot } from "../lib/unread.js";

const { sidebarView } = await import("../ui/sidebar.js");
const LANG = "ru";
const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: false }, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons", folder: "/x" }, { id: "out", name: "prints", folder: "/y" }] }] }), "/Users/a");
const S = (id, sessionState, projectId = "shop") => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "sh", projectId,
  cwd: "/x", branch: null, lastAt: 1, state: sessionState, blocking: false, archived: false, children: [], question: null, shown: false, tab: `t${id}` });
const THEMES = [tokens(true), tokens(false, "normal", "warm"), tokens(false, "normal", "neutral")];
const draw = (tk, sessions, view) => {
  reset();
  sidebarView({ tab: "worlds", waiting: 0, worlds: buildSidebar(sessions, CFG, null, [], view) },
    { now: 10, hoveredProject: null, hovered: null, editing: null, project: "shop" }, tk, LANG, new Proxy({}, { get: () => () => {} }));
};
const headCalls = (id) => {
  const from = state.calls.findIndex((x) => x[0] === "id" && x[1] === id);
  assert.ok(from >= 0, id);
  const rest = state.calls.slice(from + 1);
  const end = rest.findIndex((x) => x[0] === "id" && /^pb-(w|p|s|wrule)-/.test(String(x[1])));
  return end === -1 ? rest : rest.slice(0, end);
};
const paints = (calls, color) => calls.some((x) => x[0] === "bg" && x[1] === color);

test("a waiting session wins over an unread one, and a working one gives no dot", () => {
  assert.equal(foldedDot({ waiting: 1, working: 0, done: 2 }), "wait");
  assert.equal(foldedDot({ waiting: 0, working: 3, done: 1 }), "unread");
  assert.equal(foldedDot({ waiting: 0, working: 3, done: 0 }), null);
  assert.equal(foldedDot(undefined), null);
});

test("a folded world shows the wait dot when any of its projects has a waiting session", () => {
  for (const tk of THEMES) {
    draw(tk, [S("w", "waiting", "out"), S("d", "done")], { collapsedWorlds: ["sh"] });
    const calls = headCalls("pb-w-sh");
    assert.ok(paints(calls, tk.color.wait), "wait");
    assert.ok(!paints(calls, tk.color.unread), "only one dot");
  }
});

test("a folded project shows the unread dot for a finished unread session", () => {
  const tk = THEMES[0];
  draw(tk, [S("d", "done")], { collapsedProjects: ["shop"] });
  assert.ok(paints(headCalls("pb-p-sh-shop"), tk.color.unread));
});

test("an open world or project shows no dot on its head: the rows are in sight", () => {
  const tk = THEMES[0];
  draw(tk, [S("w", "waiting"), S("d", "done")], {});
  for (const id of ["pb-w-sh", "pb-p-sh-shop"]) {
    const calls = headCalls(id);
    assert.ok(!paints(calls, tk.color.wait) && !paints(calls, tk.color.unread), id);
  }
});
