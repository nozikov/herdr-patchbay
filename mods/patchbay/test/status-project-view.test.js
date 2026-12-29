import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, clickCx } from "./stubs/ui.mjs";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { formatAge } from "../lib/i18n.js";
import { tk, c, LANG, tr, has, CFG, S, SESSIONS, UI, handlers, draw } from "./sidebar-kit.mjs";

const textColorOf = (text) => {
  const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === text);
  return state.calls.slice(Math.max(0, at - 6), at).filter((x) => x[0] === "text_color").map((x) => x[1]);
};

const byProjectModel = (sessions = SESSIONS, unfolded = []) => {
  const status = buildStatus(sessions, CFG, { t: tr, by: "project", unfolded });
  return { tab: "status", by: "project", waiting: status.count, worlds: buildSidebar(sessions, CFG, null), status };
};

test("by project: no state heads, one head per project counting all its sessions, its rows without a project chip", () => {
  const sessions = [...SESSIONS, S("f", "idle", 6, { worldId: "fw", projectId: "be" })];
  draw(byProjectModel(sessions));
  assert.ok(["waiting", "done", "working", "free"].every((g) => !state.ids.includes(`pb-sth-${g}`)));
  assert.ok(state.ids.includes("pb-sth-project-shop") && state.ids.includes("pb-sth-project-be"));
  assert.equal(state.texts.filter((x) => x === "backend").length, 1);
  assert.ok(state.texts.includes("patrons"));
  assert.ok(state.texts.includes("3") && state.texts.includes("2"), "patrons 3, backend 2");
  assert.ok(state.ids.includes("pb-st-w") && state.ids.includes("pb-st-d") && state.ids.includes("pb-st-r"));
});

test("by project: free sessions fold into a «Свободны N» row at the bottom of the project block; a click toggles the fold", () => {
  const log = [];
  draw(byProjectModel(), {}, handlers(log));
  assert.ok(!state.ids.includes("pb-st-i"));
  assert.ok(state.ids.includes("pb-fold-be") && !state.ids.includes("pb-fold-shop"));
  const at = state.calls.findIndex((x) => x[0] === "id" && x[1] === "pb-fold-be");
  const row = state.calls.slice(at);
  assert.deepEqual(row[1], ["h", tk.size.row], "one-line row height");
  assert.ok(row.some((x) => x[0] === "text_color" && x[1] === c.fg3) && row.some((x) => x[0] === "font_weight" && x[1] === 500));
  assert.ok(state.texts.includes(tr("status.free")) && state.texts.includes("1"));
  assert.ok(state.svgs.some((p) => p.endsWith("/chevron-right.svg")));
  const stop = clickCx();
  state.clicks["pb-fold-be"]({}, stop);
  assert.equal(stop.stopped, 1);
  assert.deepEqual(log, [["toggleFold", "be", stop]]);
  draw(byProjectModel(SESSIONS, ["be"]));
  assert.ok(state.ids.includes("pb-st-i") && state.ids.includes("pb-fold-be"));
  assert.ok(state.ids.indexOf("pb-fold-be") < state.ids.indexOf("pb-st-i"), "the unfolded free rows come under the fold row");
  assert.ok(state.svgs.some((p) => p.endsWith("/chevron-down.svg")));
});

test("by project: a waiting row is painted with the wait tint inside its project block; a working one is not", () => {
  draw(byProjectModel([S("w", "waiting", 1), S("r", "working", 2)]));
  assert.ok(has("bg", tk.tint.wait));
  draw(byProjectModel([S("r", "working", 2)]));
  assert.ok(!has("bg", tk.tint.wait));
});

test("by project: a project with a live waiting row says «ждёт …» in the wait colour", () => {
  draw(byProjectModel([S("w", "waiting", 1), S("r", "working", 2)]));
  const said = tr("status.waits", { age: formatAge(LANG, UI.now - 1) });
  assert.ok(state.texts.includes(said), said);
  assert.ok(textColorOf(said).includes(c.wait));
});

