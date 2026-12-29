import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { t } from "../lib/i18n.js";

const { sidebarView } = await import("../ui/sidebar.js");
const { cardTitle } = await import("../ui/board-kit.js");
const LANG = "ru";
const tr = (k, p) => t(LANG, k, p);
const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: false }, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons", folder: "/x" }] }] }), "/Users/a");
const S = (id, sessionState, over = {}) => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "sh", projectId: "shop",
  cwd: "/x", branch: null, lastAt: 1, state: sessionState, blocking: false, archived: false, children: [], question: null, shown: false,
  tab: `t${id}`, ...over });
const model = (tab, sessions) => {
  const status = buildStatus(sessions, CFG, { t: tr });
  return { tab, waiting: status.count, worlds: buildSidebar(sessions, CFG, null), status: tab === "status" ? status : undefined };
};
const UI = { now: 10, hoveredProject: null, hovered: null, editing: null, project: "shop" };
const THEMES = [tokens(true), tokens(false, "normal", "warm"), tokens(false, "normal", "neutral")];
const draw = (tk, m, ui = {}) => { reset(); sidebarView(m, { ...UI, ...ui }, tk, LANG, new Proxy({}, { get: () => () => {} })); };
const rowCalls = (id) => {
  const from = state.calls.findIndex((x) => x[0] === "id" && x[1] === id);
  assert.ok(from >= 0, id);
  return state.calls.slice(from + 1);
};
const untilNextRow = (calls, prefix) => {
  const end = calls.findIndex((x) => x[0] === "id" && String(x[1]).startsWith(prefix));
  return end === -1 ? calls : calls.slice(0, end);
};
const paintsUnread = (calls, tk) => calls.some((x) => x[0] === "bg" && x[1] === tk.color.unread);

test("Worlds: a done session ends with the unread dot, in every theme", () => {
  for (const tk of THEMES) {
    draw(tk, model("worlds", [S("d", "done")]));
    assert.ok(paintsUnread(untilNextRow(rowCalls("pb-s-d"), "pb-s-"), tk), "the dot is painted unread");
  }
});

test("Worlds: under the pointer the dot gives way to more", () => {
  const tk = THEMES[0];
  draw(tk, model("worlds", [S("d", "done")]), { over: "s:d" });
  assert.ok(!paintsUnread(untilNextRow(rowCalls("pb-s-d"), "pb-s-"), tk));
});

test("Worlds and Status: a waiting or working session has no unread dot", () => {
  const tk = THEMES[1];
  for (const tab of ["worlds", "status"]) {
    draw(tk, model(tab, [S("w", "waiting"), S("r", "working")]));
    assert.ok(!paintsUnread(state.calls, tk), tab);
  }
});

test("Status: the unread dot is unread, not the accent, even in the warm theme", () => {
  const tk = THEMES[1];
  const accents = () => state.calls.filter((x) => x[0] === "bg" && x[1] === tk.color.acc).length;
  draw(tk, model("status", [S("r", "working")]));
  const before = accents();
  draw(tk, model("status", [S("r", "working"), S("d", "done")]));
  assert.ok(paintsUnread(state.calls, tk));
  assert.equal(accents(), before);
});

test("the board card of a done session carries the unread dot by its title", () => {
  const tk = THEMES[1];
  reset();
  cardTitle("Migrate", true, tk);
  assert.ok(paintsUnread(state.calls, tk));
  reset();
  cardTitle("Migrate", false, tk);
  assert.ok(!paintsUnread(state.calls, tk));
});
