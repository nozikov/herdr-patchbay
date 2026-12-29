import test from "node:test";
import assert from "node:assert/strict";
import { busyOf, withActivity } from "../agents/busy.js";

const bg = { turn: "ended", tasks: [{ background: true, status: "running" }] };

test("blocked and not working come straight from Herdr's word", () => {
  assert.equal(busyOf("blocked", bg), "blocked");
  assert.equal(busyOf("idle", bg), "free");
  assert.equal(busyOf("done", null), "free");
});

test("working with the turn over and a background task running is background", () => {
  assert.equal(busyOf("working", bg), "background");
});

test("working stays working without a state, with an unknown or running turn, or without a running background task", () => {
  assert.equal(busyOf("working", null), "working");
  assert.equal(busyOf("working", undefined), "working");
  assert.equal(busyOf("working", { ...bg, turn: "unknown" }), "working");
  assert.equal(busyOf("working", { ...bg, turn: "running" }), "working");
  assert.equal(busyOf("working", { turn: "ended", tasks: [] }), "working");
  assert.equal(busyOf("working", { turn: "ended", tasks: [{ background: true, status: "done" }] }), "working");
  assert.equal(busyOf("working", { turn: "ended", tasks: [{ background: false, status: "running" }] }), "working");
});

test("withActivity: only running tasks get their line, the others (and tasks without one) keep null", () => {
  const acts = new Map([["a", { key: "doing.read", params: { name: "x.js" } }], ["c", { key: "doing.thinking" }]]);
  const out = withActivity([{ id: "a", status: "running" }, { id: "b", status: "running" }, { id: "c", status: "done" }], acts);
  assert.deepEqual(out.map((t) => t.activity), [{ key: "doing.read", params: { name: "x.js" } }, null, null]);
  assert.deepEqual(withActivity(undefined, acts), []);
  assert.equal(withActivity([{ id: "a", status: "running" }], undefined)[0].activity, null);
});
