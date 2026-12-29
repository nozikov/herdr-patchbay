import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { secretAskView } = await import("../ui/secret-ask.js");

const M = { name: "Loans", state: "working", program: "claude", where: "This Mac · patrons", command: "tools/export.sh", file: "/w/patrons/tools/export.sh", interpreter: null,
  variables: ["DB_PASSWORD"], changed: false, allowAlways: true, busy: false, failed: false };
const calls = [];
const h = { no: (cx) => calls.push(["no", cx]), always: (cx) => calls.push(["always", cx]), once: (cx) => calls.push(["once", cx]), close: (cx) => calls.push(["close", cx]),
  keys: (e, cx) => calls.push(["keys", e.keystroke, cx]) };
const draw = (m) => { reset(); calls.length = 0; secretAskView(m, tokens(true), "en", h); };

beforeEach(() => reset());

test("Enter is once: the view hands every key to the window, and the primary button answers once", () => {
  draw(M);
  const cx = { stop_propagation() {} };
  state.keyDown[0]({ keystroke: "enter" }, cx);
  assert.deepEqual(calls, [["keys", "enter", cx]]);
  state.clicks["pb-ask-once"]({}, cx);
  assert.deepEqual(calls.at(-1), ["once", cx]);
  state.clicks["pb-ask-no"]({}, cx);
  assert.deepEqual(calls.at(-1), ["no", cx]);
});

test("always is absent when allowAlways is false", () => {
  draw(M);
  assert.ok(state.ids.includes("pb-ask-always"));
  draw({ ...M, allowAlways: false });
  assert.ok(!state.ids.includes("pb-ask-always"));
  assert.ok(state.ids.includes("pb-ask-once"));
});

test("the changed block shows only when changed", () => {
  draw(M);
  assert.ok(!state.texts.includes(t("en", "secret.ask.changed")));
  draw({ ...M, changed: true });
  assert.ok(state.texts.includes(t("en", "secret.ask.changed")));
});

test("an unbroken token longer than the box is split over lines, so it cannot overflow and nothing is hidden", () => {
  draw({ ...M, command: `run ${"x".repeat(150)}` });
  assert.ok(state.texts.includes("run"));
  assert.equal(state.texts.filter((x) => x === "x".repeat(64)).length, 2);
  assert.ok(state.texts.includes("x".repeat(22)));
  assert.ok(!state.texts.some((x) => x.includes("\u2026")));
});

test("the pinned file shows under the command, and the interpreter only when there is one", () => {
  draw(M);
  assert.ok(state.texts.includes(`${t("en", "secret.ask.file")} /w/patrons/tools/export.sh`));
  assert.ok(!state.ids.includes("pb-ask-interpreter"));
  draw({ ...M, interpreter: "/bin/bash" });
  assert.ok(state.texts.includes(`${t("en", "secret.ask.interpreter")} /bin/bash`));
});

test("a command that may not be remembered says it is asked every time; answered elsewhere replaces the hint", () => {
  draw({ ...M, allowAlways: false });
  assert.ok(state.texts.includes(t("en", "secret.ask.hintEveryTime")));
  assert.ok(!state.texts.includes(t("en", "secret.ask.hint")));
  draw({ ...M, answeredElsewhere: true });
  assert.ok(state.texts.includes(t("en", "secret.ask.answeredElsewhere")));
  assert.ok(!state.texts.includes(t("en", "secret.ask.hint")));
});

test("every variable and the command are shown whole; a failure replaces the hint", () => {
  draw({ ...M, variables: ["A_ONE", "B_TWO"] });
  for (const s of ["A_ONE", "B_TWO", "tools/export.sh", t("en", "secret.ask.hint")]) assert.ok(state.texts.includes(s), s);
  draw({ ...M, failed: true });
  assert.ok(state.texts.includes(t("en", "secret.ask.failed")));
  assert.ok(!state.texts.includes(t("en", "secret.ask.hint")));
});
