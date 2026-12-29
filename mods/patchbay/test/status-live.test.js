import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { buildStatus } from "../lib/tree.js";
import { tokens } from "../lib/tokens.js";
import { tr, CFG, S, UI, handlers, LANG } from "./sidebar-kit.mjs";

const { sidebarView } = await import("../ui/sidebar.js");
const READ = { key: "read", params: { name: "api.ts" } };
const rowOf = (sessions, id) => buildStatus(sessions, CFG, { t: tr }).groups.flatMap((g) => g.rows ?? []).find((r) => r.sessionId === id);
const heightOf = (id) => {
  const i = state.calls.findIndex((x) => x[0] === "id" && x[1] === id);
  return state.calls[i + 1]?.[0] === "h" ? state.calls[i + 1][1] : null;
};
const drawStatus = (sessions, tk) => sidebarView({ tab: "status", waiting: 0, worlds: [], status: buildStatus(sessions, CFG, { t: tr }) }, UI, tk, LANG, handlers());

test("a working row carries its activity as live, and its second line is not the activity", () => {
  const r = rowOf([S("w", "working", 1, { activity: READ })], "w");
  assert.equal(r.live, tr("chat.doing.read", READ.params));
  assert.notEqual(r.lineKind, "activity");
});

test("a working row without an activity has no live; a done row never has one", () => {
  assert.equal(rowOf([S("w", "working", 1)], "w").live, null);
  assert.equal(rowOf([S("d", "done", 1, { activity: READ })], "d").live ?? null, null);
});

test("a working row with live is row2 + live + LIVE_GAP high and draws its capsule; without live it stays row2, in both densities", () => {
  for (const density of ["normal", "compact"]) {
    const tk = tokens(true, density);
    reset();
    drawStatus([S("w", "working", 1, { activity: READ }), S("x", "working", 2)], tk);
    assert.equal(heightOf("pb-st-w"), tk.size.row2 + tk.size.live + 4, density);
    assert.ok(state.texts.includes(tr("chat.doing.read", READ.params)), density);
    assert.ok(state.ids.includes("pb-st3-w") && !state.ids.includes("pb-st3-x"), density);
    assert.equal(heightOf("pb-st-x"), tk.size.row2, density);
  }
});
