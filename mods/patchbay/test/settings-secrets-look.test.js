import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { make, has, en } from "./secrets-ui-kit.mjs";

const lineOff = () => state.calls.filter((c) => c[0] === "border_b_0").length;

test("look: the last row of an open card has no line of its own, so the card's border is not doubled", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  assert.equal(lineOff(), 1, "readable card");
  await m.click("pb-sec-2");
  assert.equal(lineOff(), 1, "unreadable card");
  await m.click("pb-sec-2");
  assert.equal(lineOff(), 0, "closed cards draw no rows");
});

test("look: while the value is changed its sub-label says it is hidden while typing", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  assert.ok(has(en("settings.secrets.valueSub")));
  await m.click("pb-sec-1-change");
  assert.ok(has(en("settings.secrets.newValueSub")));
  assert.ok(!has(en("settings.secrets.valueSub")));
});
