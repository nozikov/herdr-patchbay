import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { PREFS } = await import("../chat/shared.js");
const { HEAD_PR } = await import("../ui/look.js");

const cx = () => ({ timer: { every() {}, after() {} }, spawn() {}, sleep: async () => {}, bind_keys() {}, notify() {}, write_to_clipboard() {} });

function newCopyAsHerdrStartsOne() {
  const c = new Chat();
  c.init({}, cx());
  return c;
}

function pressWrapToggleAtCodeHeadsRightEnd(c) {
  c.width = 900;
  const row = { kind: "codehead", id: "a1:h1", lang: "js", code: "x" };
  c.press = { x: c.edges().right - HEAD_PR - 2, at: Date.now() };
  c.clickRow(row.id, [row], cx());
}

test("PREFS, the remembered choices, is a shared-state key", () => {
  assert.equal(PREFS, "patchbay.chat.prefs");
});

test("codeWrap: nothing remembered, long lines wrap", () => {
  Object.assign(state, { shared: {}, sets: [] });
  assert.equal(newCopyAsHerdrStartsOne().codeWrap, true);
});

test("codeWrap: the toggle on a code head is remembered and a new copy of the chat starts with it", () => {
  Object.assign(state, { shared: { [PREFS]: { other: 1 } }, sets: [] });
  const a = newCopyAsHerdrStartsOne();
  pressWrapToggleAtCodeHeadsRightEnd(a);
  assert.equal(a.codeWrap, false);
  assert.deepEqual(state.shared[PREFS], { other: 1, codeWrap: false }, "the other remembered choices stay");
  assert.equal(newCopyAsHerdrStartsOne().codeWrap, false);
  pressWrapToggleAtCodeHeadsRightEnd(a);
  assert.equal(a.codeWrap, true);
  assert.equal(newCopyAsHerdrStartsOne().codeWrap, true);
});

test("codeWrap: a press elsewhere on the head copies and remembers nothing", () => {
  Object.assign(state, { shared: {}, sets: [] });
  const a = newCopyAsHerdrStartsOne();
  a.width = 900;
  const row = { kind: "codehead", id: "a1:h1", lang: "js", code: "x" };
  a.press = { x: a.edges().right - HEAD_PR - 200, at: Date.now() };
  a.clickRow(row.id, [row], cx());
  assert.equal(a.codeWrap, true);
  assert.equal(state.sets.filter(([k]) => k === PREFS).length, 0);
});
