import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { SENDREQ } = await import("../chat/shared.js");

function started() {
  const bound = [];
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null) });
  c.composerInit({ timer: { every() {}, after() {} }, spawn() {}, notify() {}, bind_keys: (keys) => bound.push(keys) });
  return { c, bound };
}

test("the \"/\" list's Up, Down, Tab and Escape are bound once per run, in every textarea key context, since the textarea keeps them", () => {
  const first = started();
  assert.equal(first.bound.length, 2);
  const keys = first.bound[0];
  for (const ctx of ["Input", "TextArea", "Textarea"]) {
    assert.deepEqual(keys.filter((k) => k.context === `pb_chat_slash > ${ctx}`).map((k) => [k.keystroke, k.action]), [
      ["up", "pb_chat_slash_up"], ["down", "pb_chat_slash_down"], ["tab", "pb_chat_slash_take"], ["escape", "pb_chat_slash_close"]]);
  }
  assert.equal(keys.length, 12);
  assert.deepEqual(started().bound, []);
});

test("a send request posted before this copy started is old news: never sent", () => {
  state.shared = { [SENDREQ]: { addr: "t1", text: "old", at: Date.now() } };
  try {
    const { c } = started();
    const sent = [];
    Object.assign(c, { addr: "t1", send: (m) => { sent.push(m); return "now"; } });
    c.sendReqTick({ notify() {} });
    assert.deepEqual(sent, []);
    assert.equal(state.shared[SENDREQ].taken, undefined);
  } finally { state.shared = null; }
});
