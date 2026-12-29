import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
beforeEach(() => resetHost());

const rows = ["s1", "s2", "s3"].map((id, i) => ({ id, address: `a${i + 1}`, tab: `t${i + 1}`, state: "idle" }));

function keysCopy() {
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: { worlds: [] }, keysStart: 0 });
  H.shared["patchbay.sessions"] = { boot: Date.now(), rows };
  return k;
}
const onTab = (k, tab) => { H.focused = { terminal: null, tab }; k.visitsTick(); };

test("⌘[ goes back to the tab of the session before, ⌘] forward again; Herdr showing it is no new visit", () => {
  const k = keysCopy();
  for (const tab of ["t1", "t2", "t3"]) onTab(k, tab);
  k.keysVisit(-1);
  assert.deepEqual(H.runs.at(-1), ["tab.select", { id: "t2" }]);
  onTab(k, "t2");
  k.keysVisit(-1);
  assert.deepEqual(H.runs.at(-1), ["tab.select", { id: "t1" }]);
  onTab(k, "t1");
  k.keysVisit(1);
  assert.deepEqual(H.runs.at(-1), ["tab.select", { id: "t2" }]);
  onTab(k, "t2");
  k.keysVisit(1);
  assert.deepEqual(H.runs.at(-1), ["tab.select", { id: "t3" }]);
  const n = H.runs.length;
  onTab(k, "t3");
  k.keysVisit(1);
  assert.equal(H.runs.length, n, "nothing after the last one");
});

test("a tab that is no session (a shell) is not a visit", () => {
  const k = keysCopy();
  onTab(k, "t1");
  onTab(k, "shell-tab");
  onTab(k, "t2");
  k.keysVisit(-1);
  assert.deepEqual(H.runs.at(-1), ["tab.select", { id: "t1" }]);
});
