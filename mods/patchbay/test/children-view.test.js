import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { childPeekView } = await import("../ui/children.js");
const tk = tokens(true);
const H = { close() {}, open() {}, stop() {} };
const peek = (over) => {
  reset();
  childPeekView({ name: "reviewer", state: "working", kind: "task", what: null, parent: "S", task: null, steps: [], canClose: false, ...over }, tk, "en", H);
};
const before = (text) => state.calls.slice(0, state.calls.findIndex((c) => c[0] === "child" && c[1] === text));

test("the look's head has a light only for waiting, working and done; any other state leaves no empty slot before the name", () => {
  peek({ state: "working" });
  assert.ok(state.svgs.some((p) => p.endsWith("/arc.svg")), "working: the turning arc");
  for (const st of ["idle", "seen", "lost"]) {
    peek({ state: st });
    assert.ok(!before("reviewer").some((c) => c[0] === "size" && c[1] === tk.size.icon), `${st}: no signal box before the name`);
  }
});

test("the look's body: the task only when it is known; no steps yet: a quiet line; the newest step in fg, a step's time only when said", () => {
  peek({ task: null, steps: [] });
  assert.ok(!state.texts.includes(t("en", "peek.task")) && state.texts.includes(t("en", "peek.none")));
  peek({ task: "review the MR", steps: [{ text: "read a.js", at: "2 m" }, { text: "ran tests", at: "" }] });
  assert.ok(state.texts.includes(t("en", "peek.task")) && state.texts.includes("review the MR"));
  assert.ok(!state.texts.includes(t("en", "peek.none")));
  assert.ok(state.texts.includes("2 m") && !state.texts.includes(""));
  const last = before("ran tests").filter((c) => c[0] === "text_color").at(-1);
  const first = before("read a.js").filter((c) => c[0] === "text_color").at(-1);
  assert.equal(last[1], tk.color.fg);
  assert.equal(first[1], tk.color.fg2);
});

test("the look's buttons: Close terminal only when the child can be closed from here; the main button opens the terminal or the session", () => {
  peek({ kind: "terminal", canClose: true });
  assert.ok(state.ids.includes("pb-peek-stop") && state.texts.includes(t("en", "peek.open.terminal")));
  peek({ kind: "task", canClose: false });
  assert.ok(!state.ids.includes("pb-peek-stop") && state.texts.includes(t("en", "peek.open.session")));
});
