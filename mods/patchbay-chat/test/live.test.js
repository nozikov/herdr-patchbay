import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { terminals, agents, inRender } = await import("../live.js");

test("inside a render each list is copied once and shared by the whole render; outside, every call reads the live list", () => {
  state.terminals = [{ address: "t1" }];
  const first = state.terminals;
  inRender(() => {
    const a = terminals();
    state.terminals = [{ address: "t2" }];
    assert.equal(terminals(), a);
    assert.equal(a, first);
  });
  assert.deepEqual(terminals(), [{ address: "t2" }]);
  assert.equal(terminals(), state.terminals);
});

test("a render inside another uses the outer render's copies", () => {
  state.agents = [{ address: "a1" }];
  inRender(() => {
    const outer = agents();
    state.agents = [{ address: "a2" }];
    inRender(() => assert.equal(agents(), outer));
    assert.equal(agents(), outer);
  });
  assert.deepEqual(agents(), [{ address: "a2" }]);
});

test("a copy older than 250 ms is never used (a render Herdr stops never runs its finally, so its copies can be left behind)", (t) => {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  state.terminals = [{ address: "old" }];
  inRender(() => {
    const copy = terminals();
    state.terminals = [{ address: "new" }];
    now += 249;
    assert.equal(terminals(), copy);
    now += 1;
    assert.deepEqual(terminals(), [{ address: "new" }]);
  });
});

test("the chat's render reads each live list once, as Herdr stops a render that takes past about 50 ms", async () => {
  const { default: Chat } = await import("../main.js");
  let reads = 0;
  const list = [{ address: "t1" }];
  Object.defineProperty(state, "terminals", { get: () => { reads++; return list; }, set() {}, configurable: true });
  try {
    const c = Object.create(Chat.prototype);
    c.draw = () => [terminals(), terminals(), terminals()];
    assert.deepEqual(c.render({}), [list, list, list]);
    assert.equal(reads, 1);
  } finally { delete state.terminals; }
});
